#!/bin/bash
set -euxo pipefail
project=native/iphone/Koretail.xcodeproj
device=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
phones=[d for runtime,rows in json.load(sys.stdin)["devices"].items() if "iOS-" in runtime for d in rows if d["name"].startswith("iPhone")]
print(max(phones,key=lambda d:("Pro Max" in d["name"],d["name"]))["udid"])')
xcrun simctl boot "$device"
trap 'xcrun simctl shutdown "$device"' EXIT
xcodebuild -quiet -project "$project" -scheme Koretail -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath "$RUNNER_TEMP/Derived" CODE_SIGNING_ALLOWED=NO build
xcrun simctl bootstatus "$device" -b
app="$RUNNER_TEMP/Derived/Build/Products/Debug-iphonesimulator/Koretail.app"
id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")
test -s "$app/Web/labels.json"
test -s "$app/Web/offline.html"
plutil -lint "$app/PrivacyInfo.xcprivacy"
xcrun simctl install "$device" "$app"
for screen in ColdOffline MobileLayout ShiftBoard OfflineCopy; do
  launch=$(xcrun simctl launch --terminate-running-process "$device" "$id" -AppleLanguages '(ko)' -AppleLocale ko_KR "-Check$screen")
  pid=$(echo "$launch" | awk 'END {print $NF}')
  sleep 18
  ps -p "$pid" -o comm= | grep -F Koretail
  xcrun simctl io "$device" screenshot "iphone-$screen.png"
  if [[ "$screen" == ColdOffline ]]; then
    data=$(xcrun simctl get_app_container "$device" "$id" data)
    test -s "$data/tmp/offline-ready"
  fi
done
