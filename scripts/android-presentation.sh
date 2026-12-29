#!/usr/bin/env bash
# GitHub-hosted disposable runner only. Never install test APKs on an attached phone.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
export ANDROID_SERIAL=emulator-5560
fixture=android/app/src/androidTest/java/com/igng/tokenmonitor/android/ui/ManufacturerFrameTest.kt
cp "candidate/$fixture" "baseline/$fixture"
for tree in baseline candidate; do
  (cd "$tree" && bash android/gradlew -p android :app:assembleDebug :app:assembleDebugAndroidTest)
done

image='system-images;android-35;google_apis;x86_64'
sdkmanager "$image" emulator
echo no | avdmanager create avd --name presentation --package "$image" --device pixel_5
if [[ ! -w /dev/kvm ]]; then
  sudo chgrp "$(id -gn)" /dev/kvm
  sudo chmod g+rw /dev/kvm
fi
emulator @presentation -port 5560 -no-audio -no-window -no-snapshot -no-boot-anim -gpu swiftshader > "$RUNNER_TEMP/emulator.log" 2>&1 &
emulator_pid=$!
trap 'kill "$emulator_pid" 2>/dev/null || true' EXIT
timeout 240 bash -c 'adb wait-for-device; until adb shell getprop sys.boot_completed | grep -q 1; do sleep 2; done' || {
  tail -80 "$RUNNER_TEMP/emulator.log"
  exit 1
}
adb shell input keyevent 82
for setting in animator_duration_scale transition_animation_scale window_animation_scale; do
  adb shell settings put global "$setting" 0
done

app=com.igng.tokenmonitor.android
install_build() {
  local outputs="$1/android/app/build/outputs/apk"
  adb install -r -t "$outputs/debug/app-debug.apk"
  adb install -r -t "$outputs/androidTest/debug/app-debug-androidTest.apk"
}
instrument() {
  adb shell am instrument -w -e class "$app.ui.$1" "$app.test/androidx.test.runner.AndroidJUnitRunner" |
    tee "$RUNNER_TEMP/instrument.log"
  grep -Fq 'OK (1 test)' "$RUNNER_TEMP/instrument.log"
}
capture() {
  instrument ManufacturerFrameTest
  mkdir "$RUNNER_TEMP/$1"
  for frame in {Light,Dark}-{overview,analytics,status,devices,more,settings}.argb; do
    adb exec-out run-as "$app" cat "files/manufacturer-frames/$frame" > "$RUNNER_TEMP/$1/$frame"
    [[ $(stat -c %s "$RUNNER_TEMP/$1/$frame") -gt 100000 ]]
  done
}
install_build baseline
capture reference
capture repeat
diff -qr "$RUNNER_TEMP/reference" "$RUNNER_TEMP/repeat"
echo 'Baseline repeat matched across 12 frames.'
install_build candidate
capture current
diff -qr "$RUNNER_TEMP/reference" "$RUNNER_TEMP/current"
echo 'All 12 ColorOS frames match byte for byte.'
instrument 'ComponentStyleTest#mochiToManufacturerAndBackKeepsTheOriginalChoiceAndOtherSettings'
instrument MochiWorkspaceTest
