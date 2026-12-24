#!/usr/bin/env bash
# Runs on a CI emulator.
set -e
P=com.bumble.assistant

check() {
  sleep "$1"
  if adb logcat -d | grep -A25 "FATAL EXCEPTION" | grep -q "$P"; then
    adb logcat -d | grep -A40 "FATAL EXCEPTION"
    echo "CRASH during: $2"; exit 1
  fi
  adb shell pidof $P >/dev/null || { echo "not running after: $2"; exit 1; }
  echo "OK: $2"
}

adb install -g android/app/build/outputs/apk/release/app-release.apk
adb root && sleep 5
adb logcat -c
adb shell am start -W -n $P/.MainActivity
check 15 "main screen"
adb logcat -d | grep -E "chromium.*(Uncaught|SyntaxError|TypeError|ReferenceError)" && { echo "page script error"; exit 1; }

adb shell am start-foreground-service -n $P/.WakeService
check 45 "wake service"
adb logcat -d | grep -E "BumbleWake|VoskAPI.*(missing|WARNING)" || true
adb logcat -d | grep -q "BumbleWake: listening" || { echo "wake word engine did not start"; exit 1; }

adb shell am start -W -n $P/.HudActivity
check 15 "lock screen HUD"

adb shell appops set $P SYSTEM_ALERT_WINDOW allow
adb shell settings put secure enabled_accessibility_services $P/$P.SendService
adb shell settings put secure accessibility_enabled 1
adb shell cmd notification allow_listener $P/$P.NotifyListener
adb emu gsm call 9876543210
sleep 5
adb emu gsm cancel 9876543210
check 8 "incoming call, accessibility and notification services"
adb logcat -d | grep -E "chromium.*(Uncaught|SyntaxError|TypeError|ReferenceError)" && { echo "page script error"; exit 1; }
echo "Smoke test passed"
