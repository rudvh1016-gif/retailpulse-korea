"""Exercise the archive gate without pretending this fixture is a device build."""
import plistlib
import tempfile
import unittest
from pathlib import Path

import store_readiness as qa


class CandidateChecks(unittest.TestCase):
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
