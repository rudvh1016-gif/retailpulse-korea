#!/bin/bash
set -euo pipefail
project=native/iphone/Koretail.xcodeproj
device=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
phones=[d for runtime,rows in json.load(sys.stdin)["devices"].items() if "iOS-" in runtime for d in rows if d["name"].startswith("iPhone")]
print(max(phones,key=lambda d:("Pro Max" in d["name"],d["name"]))["udid"])')
xcrun simctl boot "$device"
trap 'xcrun simctl shutdown "$device"' EXIT
xcodebuild -quiet -project "$project" -scheme Koretail -configuration Debug -destination "id=$device" -derivedDataPath "$RUNNER_TEMP/Derived" CODE_SIGNING_ALLOWED=NO build
xcrun simctl bootstatus "$device" -b
app="$RUNNER_TEMP/Derived/Build/Products/Debug-iphonesimulator/Koretail.app"
id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")
test -s "$app/Web/labels.json"
test -s "$app/Web/offline.html"
plutil -lint "$app/PrivacyInfo.xcprivacy"
xcrun simctl install "$device" "$app"
for screen in MobileLayout ShiftBoard OfflineCopy; do
  xcrun simctl launch --terminate-running-process "$device" "$id" -AppleLanguages '(ko)' -AppleLocale ko_KR "-Check$screen"
  sleep 12
  xcrun simctl spawn "$device" launchctl list | grep -F "$id"
  xcrun simctl io "$device" screenshot "iphone-$screen.png"
done
