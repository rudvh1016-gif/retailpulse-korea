"""Exercise the archive gate without pretending this fixture is a device build."""
import plistlib
import tempfile
import unittest
from pathlib import Path

import store_readiness as qa
from archive_release import archive_command


class CandidateChecks(unittest.TestCase):
    def test_web_process_recovery_stays_wired(self):
        source = (qa.IOS / "Koretail.swift").read_text()
        self.assertIn("web.navigationDelegate = context.coordinator", source)
        callback = source.split("func webViewWebContentProcessDidTerminate(", 1)[1].split("func webView(", 1)[0]
        self.assertIn("webView.reload()", callback)
        self.assertIn("webView.loadFileURL(entry, allowingReadAccessTo: root)", callback)

    def test_metadata_byte_limit(self):
        listing = qa.listing()
        listing["keywords"] = "가" * 34  # 34 characters but 102 UTF-8 bytes.
        with self.assertRaisesRegex(ValueError, "keywords"):
            qa.check_listing(listing)

    def test_plist(self):
        info = {
            "CFBundleIdentifier": "com.koretaildata.worker.candidate",
            "CFBundleDisplayName": "코리테일",
            "UIDeviceFamily": [1],
            "DTSDKName": "iphoneos26.0",
            "CFBundleIcons": {"CFBundlePrimaryIcon": {"CFBundleIconName": "AppIcon"}},
        }
        qa.check_info(info)
        for key, value in [
            ("UIDeviceFamily", [1, 2]),
            ("NSLocationWhenInUseUsageDescription", "location"),
            ("NSAppTransportSecurity", {"NSAllowsArbitraryLoads": True}),
            ("DTSDKName", "iphonesimulator26.1"),
            ("DTSDKName", "iphoneos18.4"),
            ("CFBundleIcons", {}),
        ]:
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                qa.check_info({**info, key: value})

    def test_release_settings(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "Koretail.xcarchive"
            args = ["A123456789", "com.example.koretail", "1.0", "2", path]
            cmd = archive_command(*args)
            self.assertEqual(cmd[-1], "archive")
            self.assertIn("PRODUCT_BUNDLE_IDENTIFIER=com.example.koretail", cmd)
            self.assertNotIn("-allowProvisioningUpdates", cmd)
            for index, invalid in [(0, ""), (1, qa.CANDIDATE), (1, "invalid id"),
                                   (2, "1.a"), (3, "0"), (3, "1/2")]:
                candidate = list(args)
                candidate[index] = invalid
                with self.subTest(value=invalid), self.assertRaises(ValueError):
                    archive_command(*candidate)
            path.mkdir()
            with self.assertRaisesRegex(ValueError, "new .xcarchive"):
                archive_command(*args)

    def test_manifest(self):
        with tempfile.TemporaryDirectory(dir=qa.QA) as temp:
            path = Path(temp) / "PrivacyInfo.xcprivacy"
            manifest = qa.check_manifest(qa.IOS / path.name)
            path.write_bytes(plistlib.dumps(manifest, fmt=plistlib.FMT_BINARY))
            self.assertEqual(qa.check_manifest(path), manifest)
            for key, value in [("NSPrivacyTracking", True), ("NSPrivacyAccessedAPITypes", [{}])]:
                path.write_bytes(plistlib.dumps({**manifest, key: value}))
                with self.subTest(key=key), self.assertRaises(ValueError):
                    qa.check_manifest(path)


if __name__ == "__main__":
    unittest.main()
