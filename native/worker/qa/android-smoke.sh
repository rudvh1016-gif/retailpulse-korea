#!/usr/bin/env bash
set -euo pipefail
apk_dir=native/worker/android/app/build/outputs/apk/debug
pkg=$(jq -er '.applicationId | select(type == "string" and length > 0)' "$apk_dir/output-metadata.json")
mkdir -p device-screens
adb shell wm size 1080x1920
adb shell wm density 420
adb shell pm path com.android.chrome | grep -q '^package:'
adb shell am set-debug-app --persistent com.android.chrome
adb shell 'echo "chrome --disable-fre --no-first-run --no-default-browser-check --disable-features=DefaultBrowserPromo,Translate --disable-translate" > /data/local/tmp/chrome-command-line'
adb shell cmd locale set-app-locales com.android.chrome --locales ko-KR
adb shell am force-stop com.android.chrome
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell am start -W -a android.intent.action.VIEW -d about:blank com.android.chrome
adb forward tcp:9222 localabstract:chrome_devtools_remote
for attempt in $(seq 1 60); do
  if curl --max-time 2 -fsS http://127.0.0.1:9222/json/version > /dev/null 2>&1; then break; fi
  sleep 1
done
adb shell input keyevent KEYCODE_HOME
adb install -r "$apk_dir/app-debug.apk"
adb shell am start -W -n "$pkg/com.koretaildata.worker.BriefingActivity"
adb forward tcp:9222 localabstract:chrome_devtools_remote
if ! timeout 520 node native/worker/android/qa/mobile-site.cjs; then
  adb shell dumpsys activity activities | grep -m1 topResumedActivity || true
  adb shell cat /proc/net/unix | grep devtools_remote | head -10 || true
  adb shell logcat -d -t 1200 | grep -E 'FATAL EXCEPTION|Fatal signal|Low memory|Killing.*chrome' | tail -20 || true
  timeout 15 adb exec-out screencap -p > device-screens/android-failure.png || true
  exit 1
fi
