#!/usr/bin/env bash
set -euo pipefail
mkdir -p /tmp/hi5tz-smoke
wait_for_android() {
  local ready=0
  for attempt in $(seq 1 90); do
    adb start-server >/dev/null 2>&1 || true
    adb reconnect offline >/dev/null 2>&1 || true
    local state
    state="$(adb get-state 2>/dev/null || true)"
    if [ "$state" = "device" ] && adb shell 'test "$(getprop sys.boot_completed)" = "1"' >/dev/null 2>&1; then
      ready=1
      break
    fi
    if [ "$state" = "offline" ] && [ "$attempt" -eq 15 ]; then
      adb kill-server || true
      sleep 2
      adb start-server || true
    fi
    sleep 2
  done
  test "$ready" = "1"
}
wait_for_android
adb logcat -c
APK="hi5tz-tv-android/app/build/outputs/apk/debug/app-debug.apk"
installed=0
for attempt in 1 2 3 4 5; do
  wait_for_android
  if adb shell pm path android >/dev/null 2>&1 && adb install --no-streaming -r "$APK"; then
    installed=1
    break
  fi
  echo "Install attempt $attempt failed; restarting package manager before retry."
  adb shell stop || true
  sleep 3
  adb shell start || true
  sleep 12
  adb wait-for-device || true
done
test "$installed" = "1"
adb shell am force-stop com.hi5tz.tv
adb shell am start -W -n com.hi5tz.tv/.MainActivity
for second in $(seq 1 1300); do
  adb logcat -d -s HI5TZ_TV_SMOKE:I HI5TZ_TV_WEB:I HI5TZ_TV_PIP:I HI5TZ_VLC:I > /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
  if [ ! -f /tmp/hi5tz-smoke/pip-verified.txt ] && grep -Eq 'CHANNEL_PLAYBACK_OK_[0-9]+=' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log; then
    adb shell input keyevent 3
    sleep 3
    adb logcat -d -s HI5TZ_TV_PIP:I > /tmp/hi5tz-smoke/pip.log
    if grep -q 'ENTERED' /tmp/hi5tz-smoke/pip.log; then touch /tmp/hi5tz-smoke/pip-verified.txt; fi
    adb shell am start -W -n com.hi5tz.tv/.MainActivity || true
  fi
  if grep -q 'CHANNEL_PLAYBACK_COMPLETE=50' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log; then break; fi
  sleep 1
done
adb logcat -d -s HI5TZ_TV_SMOKE:I HI5TZ_TV_WEB:I HI5TZ_TV_PIP:I HI5TZ_VLC:I > /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
adb shell dumpsys activity activities > /tmp/hi5tz-smoke/activities.txt
adb shell dumpsys webviewupdate > /tmp/hi5tz-smoke/webview.txt || true
cat /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
grep -Eq 'PAGE_FINISHED:https://' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
grep -Eq 'CARDS=[1-9][0-9]*' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
grep -Eq 'CHANNEL_PLAYBACK_TRY_50=' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
grep -Eq 'CHANNEL_PLAYBACK_COMPLETE=50' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
grep -Eq 'CHANNEL_PLAYBACK_SUCCESSES=(4[0-9]|50)/50' /tmp/hi5tz-smoke/hi5tz-tv-smoke.log
test -f /tmp/hi5tz-smoke/pip-verified.txt
