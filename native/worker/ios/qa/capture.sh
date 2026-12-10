#!/usr/bin/env bash
set -euo pipefail
if ! ruby -e "require 'xcodeproj'" 2>/dev/null; then
  gem install --user-install --no-document xcodeproj -v 1.27.0
fi
ruby native/worker/ios/qa/host-project.rb
python3 native/worker/ios/qa/host-capture.py
