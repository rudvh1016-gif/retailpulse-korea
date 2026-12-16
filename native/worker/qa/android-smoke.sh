#!/usr/bin/env bash
set -euo pipefail
adb install -r native/worker/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n com.koretaildata.worker.candidate/com.koretaildata.worker.BriefingActivity
mkdir -p device-screens
timeout 240 node native/worker/android/qa/webview.mjs
