#!/usr/bin/env bash
set -euo pipefail
out="$PWD/evidence"
mkdir -p "$out/screens" "$out/qa"
xcrun simctl list devices available -j > "$RUNNER_TEMP/devices.json"
read -r udid < <(python3 - "$RUNNER_TEMP/devices.json" "$out/device.txt" <<'PY'
import json,sys,re
from pathlib import Path
devices=json.load(open(sys.argv[1]))['devices']
rows=[(tuple(map(int,re.findall(r'\d+',k.split('iOS-')[-1]))),d['name'],d['udid'],k) for k,group in devices.items() if 'iOS-' in k for d in group if 'Pro Max' in d['name']]
runtime,name,udid,key=max(rows)
Path(sys.argv[2]).write_text(name+'\n'+key+'\n'+udid+'\n')
print(udid)
PY
)
xcrun simctl boot "$udid" || xcrun simctl list devices booted | grep -F "$udid"
xcrun simctl bootstatus "$udid" -b
xcodebuild -quiet -project native/worker/ios/Koretail.xcodeproj -scheme Koretail -configuration Release -destination "id=$udid" -derivedDataPath "$RUNNER_TEMP/iphone-sim" CODE_SIGNING_ALLOWED=NO build
bundle=com.koretaildata.worker.candidate
xcrun simctl install "$udid" "$RUNNER_TEMP/iphone-sim/Build/Products/Release-iphonesimulator/Koretail.app"
xcrun simctl status_bar "$udid" override --time '9:41'
xcrun simctl ui "$udid" appearance light
xcrun simctl launch "$udid" "$bundle" -AppleLanguages '(ko)'
curl -fsSL --retry 3 https://github.com/mobile-dev-inc/Maestro/releases/download/cli-2.13.0/maestro.zip -o "$RUNNER_TEMP/maestro.zip"
(cd "$RUNNER_TEMP" && echo 'ccc536679ed35e3a84b7e9e5c364f2371204c291fb331fec8c00e3e496dda5ff  maestro.zip' | shasum -a 256 -c -)
unzip -q "$RUNNER_TEMP/maestro.zip" -d "$RUNNER_TEMP/iphone-maestro"
maestro=$(find "$RUNNER_TEMP/iphone-maestro" -type f -path '*/bin/maestro' | head -1)
export MAESTRO_CLI_NO_ANALYTICS=1
qa=native/worker/ios/qa
printf 'file,device,runtime,width,height\n' > "$out/screens.csv"
for flow in 01-home 02-terminal 03-countries 04-briefing; do
  "$maestro" --device "$udid" test "$qa/$flow.yaml"
  xcrun simctl io "$udid" screenshot "$RUNNER_TEMP/$flow.png"
  sips -s format jpeg -s formatOptions 96 "$RUNNER_TEMP/$flow.png" --out "$out/screens/$flow.jpg" >/dev/null
  swift native/worker/qa/screen-text.swift "$RUNNER_TEMP/$flow.png" > "$out/qa/$flow-ocr.txt" || [[ "$flow" != 01-home ]]
  read -r width height < <(sips -g pixelWidth -g pixelHeight "$out/screens/$flow.jpg" | awk '/pixel/{print $2}' | paste -sd ' ' -)
  printf '%s,%s,%s,%s,%s\n' "$flow.jpg" "$(sed -n '1p' "$out/device.txt")" "$(sed -n '2p' "$out/device.txt")" "$width" "$height" >> "$out/screens.csv"
  case "${width}x${height}" in 1320x2868|1290x2796|1260x2736|1284x2778|1242x2688) ;; *) echo "Unexpected Apple screenshot size $width x $height"; exit 1;; esac
done
fail=0
report() {
  local label="$1"
  shift
  if "$@"; then
    echo "$label,passed" >> "$out/qa/interactions.csv"
  else
    echo "$label,failed" >> "$out/qa/interactions.csv"
    xcrun simctl io "$udid" screenshot "$out/qa/$label-failed.png" || true
    fail=1
  fi
}
printf 'scenario,result\n' > "$out/qa/interactions.csv"
report external-return "$maestro" --device "$udid" test "$qa/external.yaml"
xcrun simctl launch "$udid" "$bundle"
report home "$maestro" --device "$udid" test "$qa/01-home.yaml"
for pair in '공항 전체:T1 본관:제1터미널:T1' 'T1 본관:탑승동:탑승동:concourse' '탑승동:T2:제2터미널:T2'; do
  IFS=: read -r previous next label key <<< "$pair"
  report "$key" "$maestro" --device "$udid" test -e PREVIOUS="$previous" -e NEXT="$next" -e LABEL="$label" "$qa/choose-zone.yaml"
done
report shift "$maestro" --device "$udid" test "$qa/shift.yaml"
xcrun simctl ui "$udid" appearance dark
xcrun simctl ui "$udid" content_size accessibility-extra-large
report dark-large "$maestro" --device "$udid" test "$qa/01-home.yaml"
xcrun simctl io "$udid" screenshot "$out/qa/dark-large.png"
exit "$fail"
