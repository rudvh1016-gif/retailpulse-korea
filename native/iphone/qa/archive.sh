#!/bin/bash
# Run from the repository root after building the offline resources.
set -euo pipefail
work=${RUNNER_TEMP:-"$PWD/outputs/iphone"}
out=outputs/iphone
mkdir -p "$work" "$out"
xcodebuild -version
sdk=$(xcrun --sdk iphoneos --show-sdk-version)
test "${sdk%%.*}" -ge 26
xcrun swiftc native/iphone/BridgePolicy.swift native/iphone/qa/main.swift -o "$work/check-policy"
"$work/check-policy"
archive="$work/Koretail.xcarchive"
xcodebuild -quiet -project native/iphone/Koretail.xcodeproj -scheme Koretail \
    -configuration Release -destination 'generic/platform=iOS' -archivePath "$archive" \
    CODE_SIGNING_ALLOWED=NO archive
app="$archive/Products/Applications/Koretail.app"
plist="$app/Info.plist"
read_key() { /usr/libexec/PlistBuddy -c "Print :$1" "$plist"; }
test "$(read_key CFBundleIdentifier)" = com.koretaildata.koretail
test "$(read_key CFBundleShortVersionString)" = 1.0
test "$(read_key CFBundleVersion)" = 4
test "$(read_key UIDeviceFamily:0)" = 1
test -n "$(read_key NSCameraUsageDescription)"
test "$(read_key DTPlatformName)" = iphoneos
test -n "$(read_key CFBundleIcons:CFBundlePrimaryIcon:CFBundleIconName)"
plutil -lint "$app/PrivacyInfo.xcprivacy"
test "$(plutil -extract NSPrivacyTracking raw -o - "$app/PrivacyInfo.xcprivacy")" = false
for resource in Assets.car Web/device.js Web/offline.html Web/privacy.txt Web/react-LICENSE.txt Web/ionicons-MIT.txt; do
  test -s "$app/$resource"
done
if grep -aE -- '-CheckTab|-CheckOfflineCopy|-CheckDecline|-CheckReconnect|tab-ready' "$app/Koretail" >/dev/null; then
  echo 'Simulator controls found in release binary' >&2
  exit 1
fi
{
  git rev-parse HEAD
  xcodebuild -version
  for key in CFBundleIdentifier CFBundleShortVersionString CFBundleVersion DTSDKName MinimumOSVersion; do
    echo "$key = $(read_key "$key")"
  done
  echo 'Unsigned device archive. No upload or distribution signature.'
  (cd "$app" && shasum -a 256 Koretail Assets.car Web/device.js Web/offline.html PrivacyInfo.xcprivacy)
} | tee "$out/archive.txt"
