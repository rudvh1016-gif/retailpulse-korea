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
                        [PACKAGE+".candidate"], ["com.example.app"], ["com.worker-debug"]):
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
        path.touch()
        tool.write_bytes(CERT)
        settings = dict(koretailApplicationId=PACKAGE, koretailVersionCode="1", koretailVersionName="1.0")
        manifest = f'''<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="{PACKAGE}"
           android:versionCode="1" android:versionName="1.0"><application android:label="@string/app_name"
           android:debuggable="false"/></manifest>'''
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
            tool.write_bytes(b"untrusted")
            with self.assertRaises(ValueError):
                verify()

    def test_archive(self):
        archive = self.root/"release.xcarchive"
        app = archive/"Products/Applications/Koretail.app"
        app.mkdir(parents=True)
        info = dict(CFBundleIdentifier=PACKAGE, CFBundleShortVersionString="1.0", CFBundleVersion="3",
                    CFBundleDisplayName="코리테일", DTSDKName="iphoneos26.0")
        (app/"Info.plist").write_bytes(plistlib.dumps(info))
        project = dict(PRODUCT_BUNDLE_IDENTIFIER=PACKAGE, MARKETING_VERSION="1.0", CURRENT_PROJECT_VERSION="3")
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
