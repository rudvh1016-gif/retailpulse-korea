#!/usr/bin/env bash
set -euo pipefail
pkg=com.koretaildata.worker.candidate
mkdir -p device-screens
adb shell wm size 720x1280
adb shell wm density 300
adb shell pm path com.android.chrome | grep -q '^package:'
adb shell am set-debug-app --persistent com.android.chrome
adb shell 'echo "chrome --disable-gpu --disable-fre --no-first-run --no-default-browser-check --disable-features=DefaultBrowserPromo" > /data/local/tmp/chrome-command-line'
adb shell am force-stop com.android.chrome
adb install -r native/worker/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n "$pkg/com.koretaildata.worker.BriefingActivity"
adb forward tcp:9222 localabstract:chrome_devtools_remote
timeout 370 node native/worker/android/qa/mobile-site.cjs
