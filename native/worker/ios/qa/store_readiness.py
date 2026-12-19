"""Check the unsigned iPhone candidate. Does not sign, contact Apple or determine privacy labels."""
import argparse
import json
import plistlib
import re
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

QA = Path(__file__).resolve().parent
IOS = QA.parent
ROOT = IOS.parents[2]
PUBLIC = ROOT / "public/worker-iphone"


def require(ok, detail):
    if not ok:
        raise ValueError(detail)


def listing():
    return json.loads((ROOT / "docs/app-store/iphone-ko.json").read_text(encoding="utf-8"))


def check_listing(item):
    require(item["platform"] == "IOS" and item["locale"] == "ko", "Expected a Korean iOS listing")
    require(item["status"] == "draft", "Final metadata requires owner review")
    for key, limit in (("name", 30), ("subtitle", 30), ("description", 4000), ("promotionalText", 170)):
        require(0 < len(item[key].strip()) <= limit, f"Check {key} (max {limit} characters)")
    require(0 < len(item["keywords"].encode("utf-8")) <= 100, "Check keywords (max 100 bytes)")
    require(0 < len(item["review"]["notes"].strip()) <= 4000, "Check review notes")
    require(item["review"]["demoAccountRequired"] is False, "Review login flow")
    for slug, field in (("support", "supportUrl"), ("privacy", "privacyPolicyUrl")):
        require(item[field] == "https://koretaildata.com/" + slug, f"Check {field}")
        page = (PUBLIC / (slug + ".html")).read_text(encoding="utf-8")
        require('lang="ko"' in page and 'href="mailto:' in page and "기기 데이터 초기화" in page,
                f"Missing local help or contact details in {slug}")
        require(f'href="../worker-iphone/{slug}.html"' in (IOS / "live.html").read_text(),
                f"Missing in-app {slug} link")


def check_manifest(path):
    manifest = plistlib.loads(path.read_bytes())
    require(manifest.get("NSPrivacyTracking") is False and manifest.get("NSPrivacyTrackingDomains") == [],
            f"Reconcile tracking declarations in {path}")
    require(manifest.get("NSPrivacyAccessedAPITypes") == [], f"Review required reason APIs in {path}")
    return manifest


CANDIDATE = "com.koretaildata.worker.candidate"


def check_info(info, identifier=CANDIDATE):
    require(info["CFBundleIdentifier"] == identifier, "Unexpected Bundle ID")
    require(info["CFBundleDisplayName"] == listing()["name"], "Display name differs from listing")
    require(info["UIDeviceFamily"] == [1], "Expected iPhone only")
    sdk = re.fullmatch(r"iphoneos(\d+)(?:\.\d+)*", info["DTSDKName"])
    require(sdk and int(sdk[1]) >= 26, "Expected an iOS 26+ device SDK")
    primary = info.get("CFBundleIcons", {}).get("CFBundlePrimaryIcon", {})
    require(primary.get("CFBundleIconName") == "AppIcon", "Primary icon is missing")
    permissions = [key for key in info if key.endswith("UsageDescription")]
    require(not permissions, f"Review new permissions before distributing: {permissions}")
    require(not info.get("NSAppTransportSecurity"), "Review transport security exceptions")


def check_archive(app, identifier=CANDIDATE):
    check_info(plistlib.loads((app / "Info.plist").read_bytes()), identifier)
    require((app / "Assets.car").is_file(), "Missing compiled assets")
    require(check_manifest(app / "PrivacyInfo.xcprivacy") == check_manifest(IOS / "PrivacyInfo.xcprivacy"),
            "Archive privacy manifest differs from the source")
    web = app / "Web"
    with tempfile.TemporaryDirectory() as folder:
        expected = Path(folder)
        subprocess.run([sys.executable, str(IOS / "bundle_iphone.py"), str(expected)], check=True)
        files = {p.relative_to(expected) for p in expected.rglob("*") if p.is_file()}
        archived = {p.relative_to(web) for p in web.rglob("*") if p.is_file()}
        require(files == archived, f"Unexpected or missing web content: {files ^ archived}")
        for relative in files:
            require((expected / relative).read_bytes() == (web / relative).read_bytes(),
                    f"Web content differs in archive: {relative}")
    for relative in ("worker-iphone/licenses.html", "worker-iphone/privacy.html", "worker-iphone/support.html"):
        require((web / relative).is_file(), f"Missing {relative}")
    print("Device archive matches current app resources and draft declarations.")


def check_sources():
    check_listing(listing())
    check_manifest(IOS / "PrivacyInfo.xcprivacy")
    project = (IOS / "Koretail.xcodeproj/project.pbxproj").read_text()
    for resource in ("PrivacyInfo.xcprivacy", "BridgePolicy.swift"):
        require(resource in project, f"Missing Xcode resource {resource}")
    icon = IOS / "AppIcon.xcassets/AppIcon.appiconset"
    entry = json.loads((icon / "Contents.json").read_text())["images"][0]
    png = (icon / entry["filename"]).read_bytes()
    require(png.startswith(b"\x89PNG\r\n\x1a\n") and struct.unpack(">IIBB", png[16:26]) == (1024, 1024, 8, 2)
            and b"tRNS" not in png, "Expected a 1024px opaque RGB icon")
    require(png == (ROOT / "assets-src/kori/icon-1024.png").read_bytes(),
            "iPhone icon differs from the approved home screen artwork")
    # This is a source tripwire. Review the Xcode privacy report for the final signed build as well.
    swift = "\n".join(file.read_text() for file in IOS.glob("*.swift"))
    for api in ("UserDefaults", "systemUptime", "mach_absolute_time", "contentModificationDate",
                "volumeAvailableCapacity", "activeInputModes", "ATTrackingManager", "ASIdentifierManager"):
        require(api not in swift, f"Revisit disclosure for {api}")
    compiler = shutil.which("swiftc")
    if compiler:
        with tempfile.TemporaryDirectory() as folder:
            binary = str(Path(folder) / "bridge-policy")
            subprocess.run([compiler, "-swift-version", "5", str(IOS / "BridgePolicy.swift"),
                            str(QA / "main.swift"), "-o", binary], check=True)
            subprocess.run([binary], check=True)
    else:
        print("SKIPPED native policy tests (swiftc unavailable). Run on macOS.")
    print("iPhone candidate source checks passed. Privacy labels, public URLs and signing remain unverified.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app", type=Path, help="Koretail.app in the unsigned device archive")
    args = parser.parse_args()
    if args.app:
        check_archive(args.app)
    else:
        check_sources()
