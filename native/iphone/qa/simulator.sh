#!/bin/bash
set -euxo pipefail
project=native/iphone/Koretail.xcodeproj
xcodebuild -quiet -project "$project" -scheme Koretail -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath "$RUNNER_TEMP/Derived" CODE_SIGNING_ALLOWED=NO build
# Boot after the compiler finishes. A stalled CoreSimulator must not consume
# the entire job before the app is even installed.
boot_phone() { python3 native/iphone/qa/boot_phone.py "$1"; }
device=$(boot_phone large)
trap 'if [[ -n "$device" ]]; then xcrun simctl shutdown "$device"; fi' EXIT
app="$RUNNER_TEMP/Derived/Build/Products/Debug-iphonesimulator/Koretail.app"
id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")
test -s "$app/Web/labels.json"
test -s "$app/Web/offline.html"
plutil -lint "$app/PrivacyInfo.xcprivacy"
test -n "$(/usr/libexec/PlistBuddy -c 'Print :NSCameraUsageDescription' "$app/Info.plist")"
for locale in ko en zh-Hans ja; do
  strings="$app/$locale.lproj/InfoPlist.strings"
  plutil -lint "$strings"
  test -n "$(plutil -extract NSCameraUsageDescription raw -o - "$strings")"
done
test "$(wc -c < "$app/Web/offline.html")" -lt 4500000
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

# Isolated test state, separate from the four review screenshots above.
xcrun simctl terminate "$device" "$id"
data=$(xcrun simctl get_app_container "$device" "$id" data)
node --input-type=module --import tsx <<'NODE' > "$data/tmp/qa-summary.json"
import { SUMMARY_FIXTURE } from './e2e/summary-fixture.ts';
const todayKst=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
const json=JSON.stringify({...SUMMARY_FIXTURE, generatedAt:new Date().toISOString(), readStatus:{status:'COMPLETE'}})
  .replaceAll('2026-08-31',todayKst);
console.log(json.replace(/[^ -~]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')));
NODE
xcrun simctl launch "$device" "$id" -AppleLanguages '(ko)' -AppleLocale ko_KR -CheckSavedOffline
for attempt in $(seq 1 24); do
  if [[ -s "$data/tmp/saved-ready" ]]; then break; fi
  sleep 1
done
test -s "$data/tmp/saved-ready"

# Verify a separate medium Dynamic Island iPhone, without simulator fixture data.
xcrun simctl shutdown "$device"
device=$(boot_phone medium)
if [[ -z "$device" ]]; then
  echo '::warning::No separate medium Dynamic Island simulator available. Medium screenshot still required.'
else
  xcrun simctl install "$device" "$app"
  launch=$(xcrun simctl launch "$device" "$id" -AppleLanguages '(ko)' -AppleLocale ko_KR -CheckShiftBoard)
  sleep 12
  ps -p "$(echo "$launch" | awk 'END {print $NF}')" -o comm= | grep -F Koretail
  xcrun simctl io "$device" screenshot iphone-MediumShiftBoard.png
  sips -g pixelWidth -g pixelHeight iphone-MediumShiftBoard.png
fi
