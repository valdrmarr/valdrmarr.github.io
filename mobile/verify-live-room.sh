#!/usr/bin/env bash
# Exercises the online room lifecycle independently of any synthetic local fixture.
set -euo pipefail
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1 || test "$(adb shell getprop ro.boot.qemu | tr -d '\r')" = 1
pkg=io.github.valdrmarr.ironjoker.beta
adb shell svc power stayon true
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb install -r dist/Iron-Joker-*.apk
adb install -r -t tests/smoke.apk
for check in stagingCreate stagingResumeAndClose; do
  echo "Android smoke / $check"
  adb shell am force-stop "$pkg"
  adb shell am instrument -w -e class "io.github.valdrmarr.ironjoker.GameSmoke#$check" "$pkg.test/androidx.test.runner.AndroidJUnitRunner" | tee "$RUNNER_TEMP/$check.out"
  grep -q '^OK (1 test)' "$RUNNER_TEMP/$check.out"
done