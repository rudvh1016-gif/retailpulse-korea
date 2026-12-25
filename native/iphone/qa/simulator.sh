#!/bin/bash
set -euo pipefail
work=${RUNNER_TEMP:-"$PWD/outputs/iphone"}
out=outputs/iphone
mkdir -p "$work" "$out"
xcodebuild -quiet -project native/iphone/Koretail.xcodeproj -scheme Koretail \
    -configuration Debug -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$work/Derived" CODE_SIGNING_ALLOWED=NO build
device=$(python3 - <<'PY'
import json, re, subprocess, sys
devices = json.loads(subprocess.check_output(["xcrun","simctl","list","devices","available","-j"]))["devices"]
choices = sorted((tuple(map(int, re.findall(r"\d+", runtime.split("iOS-")[-1]))), phone["name"], phone["udid"])
                 for runtime, rows in devices.items() if "iOS-" in runtime for phone in rows
                 if re.fullmatch(r"iPhone (16|17|18) Pro Max", phone["name"]))
if not choices:
    sys.exit("Missing large iPhone runtime")
# Exercise a supported previous OS on the same 6.9-inch display size. If
# unavailable or the cold boot fails, try the newest installed runtime.
previous = [entry for entry in choices if entry[0][0] == 18]
attempts = [previous[-1], choices[-1]] if previous and previous[-1] != choices[-1] else (choices[::-1]*2)[:2]
for version, name, device in attempts:
    print(name, version, file=sys.stderr)
    try:
        subprocess.run(["xcrun","simctl","bootstatus",device,"-b"],stdout=sys.stderr,timeout=480,check=True)
        print(device)
        break
    except (subprocess.TimeoutExpired,subprocess.CalledProcessError):
        # A stuck first-boot migration can also hang shutdown. Still try the next device.
        try:
            subprocess.run(["xcrun","simctl","shutdown",device],stdout=sys.stderr,timeout=30)
        except subprocess.TimeoutExpired:
            print("Shutdown timed out, advancing to next boot attempt",file=sys.stderr)
else:
    sys.exit("Could not boot a simulator")
PY
)
trap 'xcrun simctl shutdown "$device"' EXIT
app="$work/Derived/Build/Products/Debug-iphonesimulator/Koretail.app"
id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")
xcrun simctl install "$device" "$app"
data=$(xcrun simctl get_app_container "$device" "$id" data)
for tab in decline 0 1 2 3 4 offline; do
  args=("-CheckTab$tab")
  if [[ "$tab" = decline ]]; then args=(-CheckTab0 -CheckDecline); fi
  if [[ "$tab" = 0 ]]; then args=(-CheckTab0 -CheckReconnect); fi
  if [[ "$tab" = offline ]]; then args=(-CheckTab0 -CheckOfflineCopy); fi
  rm -f "$data/tmp/tab-ready"
  xcrun simctl launch --terminate-running-process "$device" "$id" -AppleLanguages '(ko)' -AppleLocale ko_KR "${args[@]}"
  for ((i=0; i<100; i++)); do
    if [[ -s "$data/tmp/tab-ready" ]]; then break; fi
    sleep 1
  done
  sleep 4
  if [[ ! -s "$data/tmp/tab-ready" ]]; then
    xcrun simctl io "$device" screenshot "$out/failed-$tab.png"
    echo "App did not reach tab $tab" >&2
    exit 1
  fi
  if [[ "$tab" = decline ]]; then
    echo 'First launch declined via native button. Offline screen is usable.'
    continue
  fi
  xcrun simctl io "$device" screenshot "$out/iphone-$tab.png"
  sips -g pixelWidth -g pixelHeight "$out/iphone-$tab.png"
done
