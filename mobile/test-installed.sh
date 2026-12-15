#!/usr/bin/env bash
# CI only. Each test starts in a separate process on a disposable Android emulator.
set -euo pipefail
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1 || test "$(adb shell getprop ro.boot.qemu | tr -d '\r')" = 1
pkg=io.github.valdrmarr.ironjoker.beta
adb install -r dist/Iron-Joker-*.apk
adb install -r -t tests/smoke.apk
adb shell cmd connectivity airplane-mode enable
adb shell svc wifi disable
adb shell svc data disable
adb shell settings get global airplane_mode_on | grep -q '^1'
for check in offlineDeal afterRestart invitation stagingCreate stagingResumeAndClose; do
  if [[ "$check" == stagingCreate ]]; then
    adb shell cmd connectivity airplane-mode disable
    adb shell svc data enable
    adb shell svc wifi enable
    adb shell settings get global airplane_mode_on | grep -q '^0'
  fi
  echo "Android smoke / $check"
  adb shell am force-stop "$pkg"
  adb shell am instrument -w -e class "io.github.valdrmarr.ironjoker.GameSmoke#$check" "$pkg.test/androidx.test.runner.AndroidJUnitRunner" | tee "$RUNNER_TEMP/$check.out"
  grep -q '^OK (1 test)' "$RUNNER_TEMP/$check.out"
done
