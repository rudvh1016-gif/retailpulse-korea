"""Offline regression checks for the store prerequisites."""
from datetime import datetime
import hashlib
from pathlib import Path
import plistlib
import shutil
import tempfile
import unittest
from unittest.mock import patch
import zipfile

if __package__:
    from . import check_submission as check
else:
    import check_submission as check


PACKAGE = "com.koretaildata.worker"
CERT = b"fixture"
PIN = hashlib.sha256(CERT).hexdigest()
PUBLIC = b'<body data-policy="published" data-scope="web-iphone-android" data-contact="available"><a href="mailto:help@example.org">'


class SubmissionTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def test_identifiers(self):
        for platform in ("iOS", "Android"):
            for ids in ([], [PACKAGE, PACKAGE+"2"], ["worker"], ["com..worker"], ["com.한글"],
                        [PACKAGE+".candidate"], [PACKAGE+".Candidate2"], ["com.example.app"], ["com.worker-debug"]):
                with self.subTest(platform=platform, ids=ids), self.assertRaises(ValueError):
                    check.check_id(platform, ids)
        check.check_id("iOS", ["com.koretail-2", "com.koretail-2"])
        check.check_id("Android", ["com.koretail_2"])
        for platform, name in (("iOS", "com.a_b"), ("Android", "com.a-b"), ("Android", "com.1b")):
            with self.assertRaises(ValueError):
                check.check_id(platform, [name])

    def test_documents(self):
        with patch.object(check, "run", return_value=PUBLIC):
            self.assertEqual(check.public_errors(), [])
        for response in (PUBLIC.replace(b"published", b"information"), PUBLIC.replace(b"-android", b""),
                         PUBLIC.replace(b"available", b"unavailable"), PUBLIC.replace(b"help@", b"other@"),
                         ValueError("offline")):
            with patch.object(check, "run", side_effect=[PUBLIC, response]):
                self.assertTrue(check.public_errors())

    def test_missing_builds(self):
        with self.assertRaises(ValueError):
            check.check_aab(self.root/"missing.aab", self.root/"tool.jar", PIN, {})
        with self.assertRaises(ValueError):
            check.check_archive(self.root/"missing.xcarchive", PIN, {})

    def test_android_debug_certificate(self):
        with patch.object(check, "run", side_effect=[b"-----BEGIN CERTIFICATE-----", CERT, b"CN=Android Debug"]):
            with self.assertRaisesRegex(ValueError, "개발용"):
                check.verify_upload(self.root/"debug.aab", PIN)

    def test_aab_metadata(self):
        path, tool = self.root/"release.aab", self.root/"local.jar"
        with zipfile.ZipFile(path, "w") as bundle:
            bundle.writestr("base/dex/classes.dex", b"fixture")
        tool.write_bytes(CERT)
        settings = dict(koretailApplicationId=PACKAGE, koretailVersionCode="1", koretailVersionName="1.0")
        manifest = f'''<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="{PACKAGE}"
           android:versionCode="1" android:versionName="1.0">
           <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="36"/>
           <uses-permission android:name="android.permission.INTERNET"/>
           <application android:label="@string/app_name" android:debuggable="false"
            android:usesCleartextTraffic="false" android:allowBackup="false">
             <activity android:name="com.koretaildata.worker.BriefingActivity" android:exported="true"/>
           </application></manifest>'''
        labels = ('\t(default) - [STR] "코리테일"\n' + ''.join(
            f'\tlocale: "{lang}" - [STR] "KORETAIL"\n' for lang in ("en", "ja", "zh"))).encode()

        def verify(xml=manifest, names=labels):
            with patch.object(check, "run", side_effect=[b"", xml, names]):
                check.check_aab(path, tool, PIN, settings)

        with patch.object(check, "verify_upload"), patch.object(check, "BUNDLETOOL_SHA256", PIN):
            verify()
            for value in ("false", PACKAGE, "1.0", "app_name"):
                with self.assertRaises(ValueError):
                    verify(manifest.replace(value, "other"))
            with self.assertRaises(ValueError):
                verify(names=labels.replace(b"KORETAIL", b"Demo"))
            for before, after in (('Version="36"', 'Version="35"'),
                                  ('uses-permission ', 'uses-permission-sdk-23 '),
                                  ('INTERNET', 'READ_CONTACTS'),
                                  ('allowBackup="false"', 'allowBackup="true"'),
                                  ('android:usesCleartextTraffic="false"', ''),
                                  ('exported="true"', 'exported="false"')):
                xml = manifest.replace(before, after)
                if 'sdk-23' in after:
                    xml = xml.replace('INTERNET', 'ACCESS_FINE_LOCATION')
                with self.subTest(before=before), self.assertRaises(ValueError):
                    verify(xml)
            with zipfile.ZipFile(path, "a") as bundle:
                bundle.writestr("base/lib/arm64-v8a/libnative.so", b"fixture")
            with self.assertRaisesRegex(ValueError, "16 KB"):
                verify()
            tool.write_bytes(b"untrusted")
            with self.assertRaises(ValueError):
                verify()

    def test_archive(self):
        archive = self.root/"release.xcarchive"
        app = archive/"Products/Applications/Koretail.app"
        app.mkdir(parents=True)
        info = dict(CFBundleIdentifier=PACKAGE, CFBundleShortVersionString="1.0", CFBundleVersion="3",
                    CFBundleDisplayName="코리테일", DTSDKName="iphoneos26.0", DTXcode="2600",
                    MinimumOSVersion="16.0", NSCameraUsageDescription="기록에 직접 촬영한 사진을 넣습니다.")
        for language in ("ko", "en", "ja", "zh-Hans"):
            folder = app / (language+".lproj")
            folder.mkdir()
            (folder / "InfoPlist.strings").write_bytes(plistlib.dumps(
                {"NSCameraUsageDescription": language+" camera usage"}, fmt=plistlib.FMT_BINARY))
        privacy = app / "PrivacyInfo.xcprivacy"
        privacy.write_bytes((check.ROOT / "iphone/PrivacyInfo.xcprivacy").read_bytes())
        (app/"Info.plist").write_bytes(plistlib.dumps(info))
        project = dict(PRODUCT_BUNDLE_IDENTIFIER=PACKAGE, MARKETING_VERSION="1.0", CURRENT_PROJECT_VERSION="3",
                       IPHONEOS_DEPLOYMENT_TARGET="16.0")
        profile = dict(DeveloperCertificates=[CERT], ExpirationDate=datetime(2099, 1, 1),
                       Entitlements={"application-identifier": "TEAM."+PACKAGE, "get-task-allow": False})

        def tools(command, *args, cwd=None, data=None):
            if command == "openssl":
                return b"CN=Apple Distribution: Fixture"
            if command == "/usr/bin/security":
                return plistlib.dumps(profile)
            if "--extract-certificates" in args:
                (Path(cwd)/"codesign0").write_bytes(CERT)
            return b""

        with patch.object(check, "run", side_effect=tools):
            check.check_archive(archive, PIN, project)
            for key, value in (("DTXcode", "1640"), ("DTSDKName", "iphoneos18.1"),
                               ("MinimumOSVersion", "12.0"), ("NSCameraUsageDescription", " "),
                               ("NSMicrophoneUsageDescription", "unexpected")):
                (app/"Info.plist").write_bytes(plistlib.dumps({**info, key: value}))
                with self.subTest(key=key), self.assertRaises(ValueError):
                    check.check_archive(archive, PIN, project)
            (app/"Info.plist").write_bytes(plistlib.dumps(info))
            japanese = app / "ja.lproj/InfoPlist.strings"
            original = japanese.read_bytes()
            japanese.write_bytes(plistlib.dumps({}))
            with self.assertRaisesRegex(ValueError, "ja"):
                check.check_archive(archive, PIN, project)
            japanese.write_bytes(original)
            original = privacy.read_bytes()
            privacy.write_bytes(plistlib.dumps({"NSPrivacyTracking": True}))
            with self.assertRaisesRegex(ValueError, "개인정보"):
                check.check_archive(archive, PIN, project)
            privacy.write_bytes(original)
            with patch.object(check, "certificate", return_value="CN=Apple Development: Fixture"):
                with self.assertRaisesRegex(ValueError, "Apple Distribution"):
                    check.check_archive(archive, PIN, project)
            with self.assertRaises(ValueError):
                check.check_archive(archive, "0"*64, project)
            with self.assertRaises(ValueError):
                check.check_archive(archive, PIN, dict(project, CURRENT_PROJECT_VERSION="4"))
            for key, value in (("ProvisionedDevices", ["device"]), ("ProvisionsAllDevices", True),
                               ("ExpirationDate", datetime(2000, 1, 1))):
                with patch.dict(profile, {key: value}), self.assertRaises(ValueError):
                    check.check_archive(archive, PIN, project)
            profile["Entitlements"]["get-task-allow"] = True
            with self.assertRaises(ValueError):
                check.check_archive(archive, PIN, project)

    @unittest.skipUnless(all(shutil.which(t) for t in ("jarsigner", "keytool", "openssl")), "Requires JDK and OpenSSL")
    def test_local_jar_signer(self):
        bundle = self.root/"fixture.aab"
        with zipfile.ZipFile(bundle, "w") as z:
            z.writestr("base/dex/classes.dex", b"fixture")
        with self.assertRaises(ValueError):
            check.verify_upload(bundle, PIN)
        store = ("-keystore", self.root/"throwaway.p12", "-storepass", "fixture-only")
        check.run("keytool", "-genkeypair", "-keyalg", "RSA", "-dname", "CN=Fixture", "-alias", "fixture", *store)
        check.run("jarsigner", *store, bundle, "fixture")
        pin = hashlib.sha256(check.run("keytool", "-exportcert", "-alias", "fixture", *store)).hexdigest()
        check.verify_upload(bundle, pin)
        with self.assertRaises(ValueError):
            check.verify_upload(bundle, PIN)
        with zipfile.ZipFile(bundle, "a") as z:
            z.writestr("base/extra", b"unsigned")
        with self.assertRaises(ValueError):
            check.verify_upload(bundle, pin)


if __name__ == "__main__":
    unittest.main()
