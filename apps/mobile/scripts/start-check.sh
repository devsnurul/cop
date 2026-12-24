#!/bin/sh
# Starts the app on an Android emulator and checks what is on the screen. Used by .github/workflows/mobile.yml.
app=space.jointventure.app
out=$1
fail() {
  adb exec-out screencap -p > "$out/android-failed.png"
  adb logcat -d -s AndroidRuntime:E ReactNativeJS:V ReactNative:E | tail -25 | while read -r line; do echo "::error::$line"; done
  echo "::error::$1"
  exit 1
}
see() {
  for _ in $(seq 1 30); do
    adb shell uiautomator dump /sdcard/w.xml > /dev/null 2>&1 && adb shell cat /sdcard/w.xml | grep -q "$1" && return 0
    sleep 2
  done
  fail "Did not see: $1"
}
adb install -r "$2" || fail "It does not install"
adb shell am start -W -n "$app/.MainActivity" || fail "It does not start"
see 'Sign in'
adb exec-out screencap -p > "$out/android-welcome.png"
adb shell cmd uimode night yes
sleep 4
adb exec-out screencap -p > "$out/android-welcome-dark.png"
# An answer nobody asked for must change nothing.
adb shell "am start -a android.intent.action.VIEW -d 'space.jointventure.app://signed-in?code=x&state=y'"
sleep 3
see 'Sign in'
# The button opens the phone's own browser, not a page inside the app.
center=$(adb shell cat /sdcard/w.xml | tr '>' '\n' | grep -E '(text|content-desc)="Sign in"' | tail -1 | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
set -- $center
[ $# = 4 ] || fail "No place for the button: $center"
adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2))
sleep 8
top=$(adb shell dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity')
adb exec-out screencap -p > "$out/android-browser.png"
case "$top" in *"$app"*) fail "The browser did not open: $top" ;; esac
adb shell pidof "$app" > /dev/null || fail "The app stopped"
echo "::notice::Android: welcome page shown, unasked answer ignored, browser opened ($top)"
