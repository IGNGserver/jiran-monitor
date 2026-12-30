#!/usr/bin/env bash
# GitHub-hosted disposable runner only. Never install test APKs on an attached phone.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
export ANDROID_SERIAL=emulator-5560
api=${1:-35}
[[ "$api" =~ ^(26|29|31|33|34|35|36)$ ]]
image="system-images;android-$api;google_apis;x86_64"
if [[ "$api" == 26 ]]; then image="system-images;android-26;google_apis;x86"; fi
sdkmanager "$image" emulator
# Recent command-line tools can use a different user directory from the emulator.
export ANDROID_USER_HOME="$RUNNER_TEMP/presentation-user"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
avd="$ANDROID_AVD_HOME/presentation.avd"
avdmanager create avd --name presentation --package "$image" --device pixel_5 --path "$avd" <<< no
test -s "$avd/config.ini"
if [[ ! -s "$ANDROID_AVD_HOME/presentation.ini" ]]; then
  printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-%s\n' "$avd" "$api" > "$ANDROID_AVD_HOME/presentation.ini"
fi
emulator -list-avds | grep -Fx presentation
start_emulator() {
  if [[ ! -w /dev/kvm ]]; then
    sudo chgrp "$(id -gn)" /dev/kvm
    sudo chmod g+rw /dev/kvm
  fi
  emulator @presentation -port 5560 -no-audio -no-window -no-snapshot -no-boot-anim -gpu swiftshader > "$RUNNER_TEMP/emulator.log" 2>&1 &
  emulator_pid=$!
  trap 'kill "$emulator_pid" 2>/dev/null || true' EXIT
  adb start-server
  deadline=$((SECONDS + 240))
  until timeout 5 adb shell getprop sys.boot_completed 2>/dev/null | grep -q '^1'; do
    if ! kill -0 "$emulator_pid" 2>/dev/null || (( SECONDS >= deadline )); then
      tail -80 "$RUNNER_TEMP/emulator.log"
      exit 1
    fi
    sleep 2
  done
  adb shell input keyevent 82
  for setting in animator_duration_scale transition_animation_scale window_animation_scale; do
    adb shell settings put global "$setting" 0
  done
}

app=com.igng.tokenmonitor.android
install_build() {
  local outputs="$1/android/app/build/outputs/apk"
  adb install -r -t "$outputs/debug/app-debug.apk"
  adb install -r -t "$outputs/androidTest/debug/app-debug-androidTest.apk"
}
instrument() {
  adb shell am instrument -w -e frameComparison true -e class "$app.ui.$1" "$app.test/androidx.test.runner.AndroidJUnitRunner" |
    tee "$RUNNER_TEMP/instrument.log"
  if ! grep -Fq 'OK (1 test)' "$RUNNER_TEMP/instrument.log"; then
    adb logcat -b crash -d -t 60
    return 1
  fi
}
