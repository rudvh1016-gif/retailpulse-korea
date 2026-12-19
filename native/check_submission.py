"""Read-only store prerequisites. Checks local artifacts only when explicitly supplied."""
import argparse
from datetime import datetime, timezone
import hashlib
from pathlib import Path
import plistlib
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parent
# Same local tool as staff-app-check.yml. Never run a JAR from the supplied bundle.
BUNDLETOOL_SHA256 = "a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29"
TEMP_IDS = {"test", "candidate", "example", "privatecheck", "debug", "demo", "dev", "staging", "preview"}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def check_id(platform, ids):
    segment = r"[A-Za-z][A-Za-z0-9_]*" if platform == "Android" else r"[A-Za-z0-9][A-Za-z0-9-]*"
    require(len(set(ids)) == 1 and re.fullmatch(segment + r"(?:\." + segment + r")+", ids[0])
            and not TEMP_IDS.intersection(part.rstrip("0123456789") for part in re.split(r"[._-]", ids[0].lower())),
            "정식 식별자와 콘솔 등록 확인 필요")
    return ids[0]


def run(*args, cwd=None, data=None):
    try:
        return subprocess.run(args, cwd=cwd, input=data, capture_output=True, check=True, timeout=90).stdout
    except (OSError, subprocess.SubprocessError) as error:
        raise ValueError(f"{Path(args[0]).name} 도구 또는 검증 결과 확인 필요") from error


def public_errors():
    errors = []
    mailboxes = set()
    for path in ("privacy", "support"):
        try:
            html = run("curl", "-q", "--max-time", "15", "-fsS", "https://koretaildata.com/" + path).decode()
        except ValueError:
            errors.append(path + " · 공개 문서 조회 실패")
            continue
        if 'data-policy="published"' not in html or 'data-scope="web-iphone-android"' not in html:
            errors.append(path + " · 두 앱을 포함하는 승인된 개인정보처리방침 게시 필요")
        mail = re.search(r'href="mailto:([^"?\s]+@[^"?\s]+)"', html)
        if not mail or 'data-contact="available"' not in html:
            errors.append(path + " · 공개 문의처 확인 필요")
        else:
            mailboxes.add(mail[1])
    if len(mailboxes) > 1:
        errors.append("두 문서에 서로 다른 문의처가 표시됨")
    return errors


def certificate(der, pin):
    require(hashlib.sha256(der).hexdigest() == pin.replace(":", "").lower(),
            "등록한 인증서 SHA-256과 일치하지 않음")
    return run("openssl", "x509", "-inform", "DER", "-noout", "-checkend", "0", "-subject", data=der).decode()


def verify_upload(aab, pin):
    # A Play upload key is often self-signed. Trust only the pinned public certificate
    # in a temporary store so -strict can reject unsigned entries or another signer.
    pem = run("keytool", "-printcert", "-jarfile", aab, "-rfc")
    require(pem.count(b"-----BEGIN CERTIFICATE-----") == 1, "단일 업로드 인증서로 서명한 AAB 필요")
    der = run("openssl", "x509", "-outform", "DER", data=pem)
    subject = certificate(der, pin)
    require(not re.search(r"\b(debug|test|development)\b", subject, re.I), "개발용 서명 사용 불가")
    with tempfile.TemporaryDirectory() as folder:
        trust = ("-keystore", Path(folder) / "public.p12", "-storepass", "public-only")
        run("keytool", "-importcert", "-noprompt", *trust, "-alias", "upload", data=der)
        run("jarsigner", "-verify", "-strict", *trust, aab, "upload")


def check_aab(aab, tool, pin, settings):
    require(aab.is_file() and aab.suffix == ".aab", "서명된 .aab 파일 필요")
    verify_upload(aab.resolve(), pin)
    require(tool.is_file() and hashlib.sha256(tool.read_bytes()).hexdigest() == BUNDLETOOL_SHA256,
            "CI와 같은 공식 bundletool 1.18.3 필요")
    java = ("java", "-jar", tool.resolve())
    bundle = "--bundle=" + str(aab.resolve())
    run(*java, "validate", bundle)
    manifest = ET.fromstring(run(*java, "dump", "manifest", bundle))
    ns = "{http://schemas.android.com/apk/res/android}"
    package = settings["koretailApplicationId"]
    require(manifest.get("package") == package and
            manifest.get(ns+"versionName") == settings["koretailVersionName"] and
            manifest.get(ns+"versionCode") == settings["koretailVersionCode"], "패키지 또는 버전 불일치")
    app = manifest.find("application")
    require(app is not None and app.get(ns+"label") == "@string/app_name"
            and all(app.get(ns+flag, "false") == "false" for flag in ("debuggable", "testOnly")),
            "배포용 앱 이름과 빌드 설정 확인 필요")
    # Recheck the actual signed file. The unsigned CI candidate may have a different manifest.
    sdk = manifest.find("uses-sdk")
    require(sdk is not None and sdk.get(ns+"minSdkVersion") == "26"
            and int(sdk.get(ns+"targetSdkVersion", "0")) >= 36, "Android 최소 버전·대상 API 36 이상 확인 필요")
    permissions = {e.get(ns+"name") for e in manifest if e.tag.startswith("uses-permission")}
    allowed = {package + ".DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION",
               "android.permission.INTERNET", "android.permission.ACCESS_NETWORK_STATE"}
    require(permissions <= allowed, "Android 권한 추가 시 개인정보 검토 필요")
    require(all(app.get(ns+flag) == "false" for flag in ("allowBackup", "usesCleartextTraffic")),
            "Android 백업과 평문 통신 비활성화 확인 필요")
    exported = [(e.tag, e.get(ns+"name")) for e in app if e.get(ns+"exported") == "true"
                and not e.get(ns+"permission")]
    require(exported == [("activity", "com.koretaildata.worker.BriefingActivity")],
            "Android 외부 공개 구성요소 확인 필요")
    with zipfile.ZipFile(aab) as bundle_file:
        require(not any(name.lower().endswith(".so") for name in bundle_file.namelist()),
                "네이티브 라이브러리 추가 시 16 KB 정렬 확인 필요")
    names = run(*java, "dump", "resources", bundle, "--resource=string/app_name", "--values")
    labels = dict(re.findall(r'([^\n\t]+) - \[STR\] "([^"]*)"', names.decode()))
    expected = {f'locale: "{lang}"': "KORETAIL" for lang in ("en", "ja", "zh")}
    require(labels == {"(default)": "코리테일", **expected}, "앱 표시 이름 불일치")


def check_ios_privacy(app, info):
    require("NSMicrophoneUsageDescription" not in info, "마이크 사용 여부 재검토 필요")
    purpose = "NSCameraUsageDescription"
    require(isinstance(info.get(purpose), str) and info[purpose].strip(), "카메라 사용 목적 필요")
    for language in ("ko", "en", "zh-Hans", "ja"):
        path = app / (language + ".lproj") / "InfoPlist.strings"
        require(path.is_file(), f"{language} 카메라 사용 목적 번역 파일 필요")
        # Xcode can emit a binary plist or a text .strings resource.
        try:
            strings = plistlib.loads(path.read_bytes())
        except plistlib.InvalidFileException:
            strings = plistlib.loads(run("/usr/bin/plutil", "-convert", "xml1", "-o", "-", path))
        require(isinstance(strings, dict) and isinstance(strings.get(purpose), str)
                and strings[purpose].strip(), f"{language} 카메라 사용 목적 번역 필요")
    path = app / "PrivacyInfo.xcprivacy"
    require(path.is_file(), "iPhone 개인정보 매니페스트 누락")
    privacy = plistlib.loads(path.read_bytes())
    require(isinstance(privacy, dict) and privacy.get("NSPrivacyTracking") is False
            and not privacy.get("NSPrivacyTrackingDomains")
            and any(isinstance(item, dict)
                    and item.get("NSPrivacyAccessedAPIType") == "NSPrivacyAccessedAPICategoryUserDefaults"
                    and "CA92.1" in item.get("NSPrivacyAccessedAPITypeReasons", [])
                    for item in privacy.get("NSPrivacyAccessedAPITypes", [])),
            "iPhone 개인정보 매니페스트와 설정 저장 목적 재검토 필요")


def check_archive(archive, pin, project):
    apps = list((archive / "Products/Applications").glob("*.app"))
    require(archive.suffix == ".xcarchive" and len(apps) == 1, "단일 앱이 포함된 .xcarchive 필요")
    app = apps[0].resolve()
    info = plistlib.loads((app / "Info.plist").read_bytes())
    expected = {"CFBundleIdentifier": "PRODUCT_BUNDLE_IDENTIFIER",
                "CFBundleShortVersionString": "MARKETING_VERSION", "CFBundleVersion": "CURRENT_PROJECT_VERSION"}
    require(all(info.get(key) == project[field] for key, field in expected.items())
            and info.get("CFBundleDisplayName") == "코리테일", "앱 이름, 식별자 또는 버전 불일치")
    sdk = re.match(r"iphoneos([0-9]+)", info.get("DTSDKName", ""))
    require(sdk and int(sdk[1]) >= 26, "iOS 26 이상 실기기 SDK 필요")
    xcode = info.get("DTXcode", "")
    require(re.fullmatch(r"[0-9]{4}", xcode) and int(xcode) >= 2600, "Xcode 26 이상 필요")
    minimum = info.get("MinimumOSVersion", "")
    require(minimum == project["IPHONEOS_DEPLOYMENT_TARGET"] and int(minimum.split(".")[0]) >= 13,
            "iOS 최소 지원 버전 확인 필요")
    check_ios_privacy(app, info)
    codesign = "/usr/bin/codesign"
    run(codesign, "--verify", "--strict", "--deep", "--test-requirement=anchor apple generic", app)
    with tempfile.TemporaryDirectory() as folder:
        run(codesign, "--display", "--extract-certificates", app, cwd=folder)
        leaf = (Path(folder) / "codesign0").read_bytes()
    require("Apple Distribution:" in certificate(leaf, pin), "Apple Distribution 서명 필요")
    profile = plistlib.loads(run("/usr/bin/security", "cms", "-D", "-i", app / "embedded.mobileprovision"))
    require(isinstance(profile["ExpirationDate"], datetime)
            and profile["ExpirationDate"] > datetime.now(timezone.utc).replace(tzinfo=None)
            and leaf in profile["DeveloperCertificates"] and not profile.get("ProvisionsAllDevices")
            and "ProvisionedDevices" not in profile and profile["Entitlements"].get("get-task-allow") is False
            and profile["Entitlements"]["application-identifier"].endswith("." + info["CFBundleIdentifier"]),
            "App Store 배포 프로파일 확인 필요")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--aab", type=Path)
    parser.add_argument("--bundletool", type=Path, help="bundletool-all-1.18.3.jar")
    parser.add_argument("--upload-sha256", help="Play Console upload certificate SHA-256")
    parser.add_argument("--archive", type=Path, help="Distribution-signed .xcarchive on macOS")
    parser.add_argument("--distribution-sha256", help="Apple Distribution certificate SHA-256")
    args = parser.parse_args(argv)
    if bool(args.aab) != bool(args.bundletool) or bool(args.aab) != bool(args.upload_sha256):
        parser.error("--aab, --bundletool, --upload-sha256 옵션을 함께 지정하세요")
    if bool(args.archive) != bool(args.distribution_sha256):
        parser.error("--archive, --distribution-sha256 옵션을 함께 지정하세요")

    errors = public_errors()
    for platform in ("iOS", "Android"):
        try:
            if platform == "iOS":
                source = (ROOT / "iphone/Koretail.xcodeproj/project.pbxproj").read_text()
                fields = re.findall(r'\b(\w+)\s*=\s*"?([^";{}]+?)"?\s*;', source)
                ids = [v for k, v in fields if k == "PRODUCT_BUNDLE_IDENTIFIER"]
                require(len(ids) == 2, "Debug·Release 식별자 확인 필요")
                check_id(platform, ids)
                if args.archive:
                    check_archive(args.archive, args.distribution_sha256, dict(fields))
            else:
                source = (ROOT / "worker/android/gradle.properties").read_text()
                fields = re.findall(r'^(koretail\w+)=(.*)$', source, re.M)
                ids = [v for k, v in fields if k == "koretailApplicationId"]
                require(len(ids) == 1, "Android 앱 식별자 확인 필요")
                check_id(platform, ids)
                if args.aab:
                    check_aab(args.aab, args.bundletool, args.upload_sha256, dict(fields))
        except (OSError, ValueError, KeyError, TypeError, ET.ParseError, plistlib.InvalidFileException, zipfile.BadZipFile) as error:
            errors.append(platform+" · "+(str(error) if type(error) is ValueError else "빌드 또는 설정 파일 확인 필요"))
    if errors:
        print("\n".join("BLOCKED · "+s for s in errors))
        return 1
    print("공개 문서 및 식별자 확인 완료. 콘솔 등록, 정책 검토와 실기기 검증은 별도입니다.")
    for name, path in (("iOS", args.archive), ("Android", args.aab)):
        print(name + (" · 지정 빌드와 서명 확인 완료" if path else " · 빌드 미지정, 서명 미검증"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
