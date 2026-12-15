#!/usr/bin/env bash
# CI only. Each test starts in a separate process on a disposable Android emulator.
set -euo pipefail
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1 || test "$(adb shell getprop ro.boot.qemu | tr -d '\r')" = 1
report_failure() {
  local status=$?
  if (( status != 0 )); then
    free -m
    df -h "$RUNNER_TEMP"
    if ! adb get-state 2>/dev/null | grep -q '^device$'; then
      echo "lost" > "$RUNNER_TEMP/emulator-disconnected"
    fi
    # No room IDs or application output. Only host kernel VM crash diagnostics.
    sudo -n journalctl -k --since "20 minutes ago" --no-pager 2>/dev/null |
      grep -Ei 'qemu-system|oom-kill|out of memory|emulator.*segfault' | tail -n 8 || true
    find "/tmp/android-$USER" -name '*.dmp' -printf '%f %s bytes\n' 2>/dev/null | head -n 4 || true
  fi
  return "$status"
}
trap report_failure EXIT
# The small AVD is already 320x640 at 160 dpi. Keep it awake across the
# full offline game and wait for package management before installing.
adb shell wm size
adb shell wm density
adb shell svc power stayon true
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
for attempt in {1..30}; do
  if adb shell pm path android | grep -q '^package:'; then break; fi
  sleep 2
done
adb shell pm path android | grep -q '^package:'
df -h "$RUNNER_TEMP"
free -m
pkg=io.github.valdrmarr.ironjoker.preview
adb shell settings put global window_animation_scale 0.0
adb install -r dist/Iron-Joker-*.apk
adb install -r -t tests/smoke.apk
adb shell cmd connectivity airplane-mode enable
adb shell svc wifi disable
adb shell svc data disable
adb shell settings get global airplane_mode_on | grep -q '^1'
# offlineDeal selects landscape. afterRestart verifies persistence, restores the
# hand and rotates to portrait. invitation verifies that preference again.
# stagingCreate returns to auto before the real network checks.
for check in offlineDeal afterRestart invitation stagingCreate stagingResumeAndClose; do
  if [[ "$check" == stagingCreate ]]; then
    adb shell cmd connectivity airplane-mode disable
    adb shell svc data enable
    adb shell svc wifi enable
    adb shell settings get global airplane_mode_on | grep -q '^0'
  fi
  echo "Android smoke / $check"
  free -m
  adb shell head -n 5 /proc/meminfo
  adb shell am force-stop "$pkg"
  adb logcat -v brief -T 1 -s JokerTest:I '*:S' &
  trace_job=$!
  adb shell am instrument -w -e class "io.github.valdrmarr.ironjoker.GameSmoke#$check" "$pkg.test/androidx.test.runner.AndroidJUnitRunner" | tee "$RUNNER_TEMP/$check.out"
  kill "$trace_job" 2>/dev/null || true
  wait "$trace_job" || true
  grep -q '^OK (1 test)' "$RUNNER_TEMP/$check.out"
  if [[ "$check" == afterRestart ]]; then
    mkdir -p offline-screens
    for name in landscape-bid landscape-table portrait-table; do
      adb pull "/sdcard/Android/data/$pkg/files/$name.png" "offline-screens/$name.png"
    done
    python3 - <<'PY'
import pathlib, struct
for image in pathlib.Path('offline-screens').glob('*.png'):
    header = image.read_bytes()[:24]
    assert header[:8] == b'\x89PNG\r\n\x1a\n'
    w, h = struct.unpack('>II', header[16:24])
    assert (w > h if image.name.startswith('landscape') else h > w), image.name
    print(image.name, w, h)
PY
  fi
done
