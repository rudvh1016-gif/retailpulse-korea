#!/usr/bin/env bash
set -euo pipefail
adb install -r native/worker/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n com.koretaildata.worker.candidate/com.koretaildata.worker.BriefingActivity
mkdir -p device-screens
opened=0
for attempt in {1..16}; do
  sleep 3
  adb shell uiautomator dump /sdcard/koretail-ui.xml >/dev/null || continue
  adb pull /sdcard/koretail-ui.xml "$RUNNER_TEMP/koretail-ui.xml" >/dev/null
  if [[ "$opened" == 0 ]]; then
    if ! grep -q '페이지로 이동' "$RUNNER_TEMP/koretail-ui.xml"; then continue; fi
    adb exec-out screencap -p > device-screens/android-intro.png
    coords=$(python3 - "$RUNNER_TEMP/koretail-ui.xml" <<'PYTHON'
import re, sys
import xml.etree.ElementTree as ET
for node in ET.parse(sys.argv[1]).iter("node"):
    if any("페이지로 이동" in node.get(key, "") for key in ("text", "content-desc")):
        bounds = re.findall(r"-?[0-9]+", node.get("bounds", ""))
        if len(bounds) != 4: continue
        left, top, right, bottom = map(int, bounds)
        if right > left >= 0 and bottom > top >= 0:
            print((left + right) // 2, (top + bottom) // 2)
            break
else:
    raise SystemExit("Cannot locate the introduction's home link")
PYTHON
)
    read -r x y <<< "$coords"
    adb shell input tap "$x" "$y"
    opened=1
    continue
  fi
  if grep -q '인천공항 한눈에' "$RUNNER_TEMP/koretail-ui.xml"; then
    adb exec-out screencap -p > device-screens/android.png
    coordinates=$(python3 - "$RUNNER_TEMP/koretail-ui.xml" <<'PY'
import re, sys
import xml.etree.ElementTree as ET
for node in ET.parse(sys.argv[1]).iter("node"):
    if any("브리핑·준비" in node.get(key, "") for key in ("text", "content-desc")):
        left, top, right, bottom = map(int, re.findall(r"\d+", node.get("bounds", "")))
        if right > left and bottom > top:
            print((left + right) // 2, (top + bottom) // 2)
            break
else:
    raise SystemExit("Cannot locate briefing tab")
PY
)
    read -r x y <<< "$coordinates"
    adb shell input tap "$x" "$y"
    for check in {1..8}; do
      adb shell uiautomator dump /sdcard/koretail-guide.xml >/dev/null || continue
      adb pull /sdcard/koretail-guide.xml "$RUNNER_TEMP/koretail-guide.xml" >/dev/null
      if grep -q '도착국 반입 한도' "$RUNNER_TEMP/koretail-guide.xml"; then
        adb exec-out screencap -p > device-screens/android-guide.png
        exit 0
      fi
      sleep 1
    done
    exit 1
  fi
done
adb shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity' || true
exit 1
