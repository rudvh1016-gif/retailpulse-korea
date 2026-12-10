#!/usr/bin/env bash
set -euo pipefail
adb install -r native/worker/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n com.koretaildata.worker.candidate/com.koretaildata.worker.BriefingActivity
mkdir -p device-screens
for attempt in {1..12}; do
  sleep 3
  adb shell uiautomator dump /sdcard/koretail-ui.xml >/dev/null || continue
  adb pull /sdcard/koretail-ui.xml "$RUNNER_TEMP/koretail-ui.xml" >/dev/null
  if grep -q '인천공항 한눈에' "$RUNNER_TEMP/koretail-ui.xml"; then
    adb exec-out screencap -p > device-screens/android.png
    exit 0
  fi
done
adb shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity' || true
exit 1
