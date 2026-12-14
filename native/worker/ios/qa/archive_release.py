"""Build a signed local archive for Organizer using the owner's existing Apple account.
No account registration, signing changes to source, uploads or review submissions.
"""
import argparse
from pathlib import Path
import plistlib
import re
import subprocess
import sys

import store_readiness as qa


def archive_command(team, identifier, version, build, archive):
    qa.require(re.fullmatch(r"[A-Z0-9]{10}", team), "Check Apple team ID")
    qa.require(re.fullmatch(r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+", identifier)
               and not identifier.lower().endswith(".candidate"), "Use the permanent app Bundle ID")
    qa.require(re.fullmatch(r"[1-9]\d{0,3}(?:\.\d{1,2}){0,2}", build), "Check build number")
    qa.require(re.fullmatch(r"\d+(?:\.\d+){1,2}", version), "Check marketing version")
    qa.require(archive.suffix == ".xcarchive" and not archive.exists(), "Choose a new .xcarchive path")
    return ["xcodebuild", "-project", str(qa.IOS / "Koretail.xcodeproj"), "-scheme", "Koretail",
            "-configuration", "Release", "-destination", "generic/platform=iOS",
            "-archivePath", str(archive), "CODE_SIGN_STYLE=Automatic",
            "DEVELOPMENT_TEAM=" + team, "PRODUCT_BUNDLE_IDENTIFIER=" + identifier,
            "CURRENT_PROJECT_VERSION=" + build, "MARKETING_VERSION=" + version, "archive"]


def verify_signature(app, identifier, team, build, version):
    info = plistlib.loads((app / "Info.plist").read_bytes())
    qa.require(info["CFBundleVersion"] == build and info["CFBundleShortVersionString"] == version,
               "Check the built version and build number")
    qa.check_archive(app, identifier)
    subprocess.run(["codesign", "--verify", "--strict", str(app)], check=True)
    signature = subprocess.run(["codesign", "-d", "--verbose=4", str(app)],
                               check=True, capture_output=True, text=True)
    qa.require("TeamIdentifier=" + team in signature.stderr.splitlines(), "Unexpected signing team")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("team", "identifier", "version", "build"):
        parser.add_argument("--" + flag, required=True)
    parser.add_argument("--archive", type=Path, required=True)
    args = parser.parse_args()
    path = args.archive.expanduser().resolve()
    command = archive_command(args.team, args.identifier, args.version, args.build, path)
    qa.require(sys.platform == "darwin", "A Mac with Xcode is required")
    qa.check_sources()
    subprocess.run(command, check=True, cwd=qa.ROOT)
    verify_signature(path / "Products/Applications/Koretail.app", args.identifier,
                     args.team, args.build, args.version)
    print("Signed archive verified locally. Validate in Xcode Organizer before distributing.")
