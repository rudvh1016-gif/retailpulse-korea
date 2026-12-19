#!/usr/bin/env bash
set -euo pipefail
udid=$(xcrun simctl list devices available -j | python3 -c 'import json,sys; d=json.load(sys.stdin)["devices"]; print(next(x["udid"] for k in reversed(list(d)) if "iOS" in k for x in d[k] if x["name"].startswith("iPhone") and "Pro" in x["name"]))')
xcrun simctl boot "$udid" || xcrun simctl list devices booted | grep -F "$udid"
xcrun simctl bootstatus "$udid" -b
xcodebuild -quiet -project native/worker/ios/Koretail.xcodeproj -scheme Koretail -configuration Debug -destination "id=$udid" -derivedDataPath "$RUNNER_TEMP/koretail" CODE_SIGNING_ALLOWED=NO build
xcrun simctl install "$udid" "$RUNNER_TEMP/koretail/Build/Products/Debug-iphonesimulator/Koretail.app"
xcrun simctl status_bar "$udid" override --time 9:41
xcrun simctl launch "$udid" com.koretaildata.worker.candidate -AppleLanguages '(ko)'
mkdir -p device-screens
for attempt in {1..8}; do
  sleep 3
  xcrun simctl io "$udid" screenshot device-screens/iphone.png
  if swift native/worker/qa/screen-text.swift device-screens/iphone.png; then
    sips -s format jpeg -s formatOptions 95 device-screens/iphone.png --out device-screens/iphone-store.jpg
    sips -g pixelWidth -g pixelHeight device-screens/iphone-store.jpg
    exit 0
  fi
done
exit 1
