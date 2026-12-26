#!/usr/bin/env bash
set -euo pipefail

OUT=/tmp/hi5tz-smoke
mkdir -p "$OUT"

# The emulator action owns emulator startup. Do not kill/restart its ADB
# server during boot: that can invalidate the runner's transport and leave
# the device permanently offline.
adb start-server >/dev/null
SERIAL=""
for attempt in $(seq 1 180); do
  SERIAL="$(adb devices | awk '$2=="device" && $1 ~ /^emulator-/ {print $1; exit}')"
  if [ -n "$SERIAL" ] && timeout 8s adb -s "$SERIAL" shell 'test "$(getprop sys.boot_completed)" = "1"' >/dev/null 2>&1; then
    break
  fi
  SERIAL=""
  sleep 2
done

if [ -z "$SERIAL" ]; then
  adb devices -l > "$OUT/adb-devices.txt" 2>&1 || true
  exit 1
fi
ADB=(adb -s "$SERIAL")
echo "Using emulator: $SERIAL" | tee "$OUT/device.txt"
"${ADB[@]}" shell getprop > "$OUT/device-properties.txt"
"${ADB[@]}" shell wm size > "$OUT/display.txt"
"${ADB[@]}" shell pm list packages > "$OUT/packages-before.txt"

APK="hi5tz-tv-android/app/build/outputs/apk/debug/app-debug.apk"
test -s "$APK"
echo "Smoke APK size: $(stat -c%s "$APK") bytes" | tee "$OUT/apk.txt"

installed=0
for attempt in 1 2 3; do
  if timeout 180s "${ADB[@]}" install --no-streaming -r "$APK" > "$OUT/install-attempt-$attempt.txt" 2>&1; then
    installed=1
    break
  fi
  sleep 4
done
cat "$OUT/install-attempt-"*.txt
if [ "$installed" != "1" ]; then
  "${ADB[@]}" logcat -d -t 1000 > "$OUT/install-failure-logcat.txt" 2>&1 || true
  exit 1
fi

"${ADB[@]}" shell pm path com.hi5tz.tv | tee "$OUT/package-path.txt"
"${ADB[@]}" shell am force-stop com.hi5tz.tv || true
"${ADB[@]}" logcat -c || true
"${ADB[@]}" logcat -v time > "$OUT/logcat.txt" 2>&1 &
LOGCAT_PID=$!
cleanup() {
  kill "$LOGCAT_PID" >/dev/null 2>&1 || true
  wait "$LOGCAT_PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT

"${ADB[@]}" shell am start -W -n com.hi5tz.tv/.MainActivity 2>&1 | tee "$OUT/launch.txt"

launched=0
for attempt in $(seq 1 30); do
  if "${ADB[@]}" shell dumpsys activity activities 2>/dev/null | grep -E 'mResumedActivity|topResumedActivity' | grep -q 'com.hi5tz.tv'; then
    launched=1
    break
  fi
  sleep 2
done

"${ADB[@]}" shell dumpsys activity activities > "$OUT/activities.txt" 2>&1 || true
"${ADB[@]}" shell dumpsys window windows > "$OUT/windows.txt" 2>&1 || true
cleanup
trap - EXIT

if [ "$launched" != "1" ]; then
  echo "HI5TZ TV package installed, but MainActivity did not become the resumed activity." | tee "$OUT/result.txt"
  exit 1
fi

grep -q 'com.hi5tz.tv' "$OUT/activities.txt"
echo "PASS: HI5TZ TV installed and MainActivity resumed on $SERIAL." | tee "$OUT/result.txt"
