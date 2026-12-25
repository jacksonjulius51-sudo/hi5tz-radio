#!/usr/bin/env bash
set -euo pipefail
mkdir -p /tmp/hi5tz-smoke
ADB=(adb -s emulator-5554)

wait_for_android() {
  local ready=0
  for attempt in $(seq 1 240); do
    adb start-server >/dev/null 2>&1 || true
    adb reconnect offline >/dev/null 2>&1 || true
    local state
    state="$(adb -s emulator-5554 get-state 2>/dev/null || true)"
    if [ "$state" = "device" ] && timeout 12s "${ADB[@]}" shell '
      [ "$(getprop sys.boot_completed)" = "1" ] &&
      pm list packages 2>/dev/null | grep -q '^package:' &&
      settings get system screen_off_timeout >/dev/null 2>&1
    ' >/dev/null 2>&1; then
      ready=1
      break
    fi
    if [ "$state" = "offline" ] && [ "$attempt" -eq 30 ]; then
      adb kill-server || true
      sleep 2
      adb start-server || true
    fi
    sleep 2
  done
  test "$ready" = "1"
}

wait_for_android
APK="hi5tz-tv-android/app/build/outputs/apk/debug/app-debug.apk"
installed=0
for attempt in 1 2 3 4 5 6 7 8; do
  if timeout 120s "${ADB[@]}" install --no-streaming -r "$APK"; then
    installed=1
    break
  fi
  echo "Install attempt $attempt failed; waiting for Android package services to settle."
  wait_for_android
  sleep 8
done
test "$installed" = "1"

timeout 20s "${ADB[@]}" logcat -c || true
timeout 20s "${ADB[@]}" shell am force-stop com.hi5tz.tv || true

# Start capturing diagnostics before launch so a fast WebView page load cannot
# emit PAGE_FINISHED or catalogue-ready events before logcat is attached.
"${ADB[@]}" logcat -v time -s HI5TZ_TV_SMOKE:I HI5TZ_TV_WEB:I HI5TZ_TV_PIP:I HI5TZ_VLC:I > /tmp/hi5tz-smoke/hi5tz-tv-smoke.log 2>&1 &
LOGCAT_PID=$!
cleanup() {
  kill "$LOGCAT_PID" >/dev/null 2>&1 || true
  wait "$LOGCAT_PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT

timeout 30s "${ADB[@]}" shell am start -n com.hi5tz.tv/.MainActivity > /tmp/hi5tz-smoke/launch.txt 2>&1 || true

for second in $(seq 1 1300); do
  if [ ! -f /tmp/hi5tz-smoke/pip-verified.txt ] && grep -Eq 'CHANNEL_PLAYBACK_OK_[0-9]+=' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log; then
    timeout 20s "${ADB[@]}" shell input keyevent 3 || true
    sleep 4
    if grep -q 'HI5TZ_TV_PIP.*ENTERED' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log; then
      touch /tmp/hi5tz-smoke/pip-verified.txt
    fi
    timeout 25s "${ADB[@]}" shell am start -n com.hi5tz.tv/.MainActivity || true
  fi
  if grep -q 'CHANNEL_PLAYBACK_COMPLETE=50' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log; then break; fi
  sleep 1
done

cleanup
trap - EXIT
timeout 20s "${ADB[@]}" dumpsys activity activities > /tmp/hi5tz-smoke/activities.txt 2>&1 || true
timeout 20s "${ADB[@]}" dumpsys webviewupdate > /tmp/hi5tz-smoke/webview.txt 2>&1 || true
cat /tmp/hi5tz-smoke/launch.txt
cat /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
grep -Eq 'PAGE_FINISHED:https://' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
grep -Eq 'CARDS=[1-9][0-9]*' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
grep -Eq 'CHANNEL_PLAYBACK_TRY_50=' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
grep -Eq 'CHANNEL_PLAYBACK_COMPLETE=50' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
grep -Eq 'CHANNEL_PLAYBACK_SUCCESSES=(4[0-9]|50)/50' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
test -f /tmp/hi5tz-smoke/pip-verified.txt
