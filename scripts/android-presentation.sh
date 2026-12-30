#!/usr/bin/env bash
# GitHub-hosted disposable runner only. Never install test APKs on an attached phone.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
export ANDROID_SERIAL=emulator-5560
image='system-images;android-35;google_apis;x86_64'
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
  printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-35\n' "$avd" > "$ANDROID_AVD_HOME/presentation.ini"
fi
emulator -list-avds | grep -Fx presentation
fixture=android/app/src/androidTest/java/com/igng/tokenmonitor/android/ui/ManufacturerFrameTest.kt
cp "candidate/$fixture" "baseline/$fixture"
# The unmodified base differs from itself on every root: the two-pass blur
# samples a new seed on every draw. Pin only that input in both CI checkouts.
blur=android/coui/src/main/java/com/itos/coui/effect/CouiGradientBlur.kt
cmp "baseline/$blur" "candidate/$blur"
for tree in baseline candidate; do
  grep -Fq 'val noiseSeed = Random.nextInt(101) / 100f' "$tree/$blur"
  sed -i 's|val noiseSeed = Random.nextInt(101) / 100f|val noiseSeed = 0.42f|' "$tree/$blur"
  grep -Fq 'val noiseSeed = 0.42f' "$tree/$blur"
  (cd "$tree" && bash android/gradlew -p android --build-cache :app:assembleDebug :app:assembleDebugAndroidTest)
done

# Share the runner's disposable debug signing identity across this upgrade.
(cd legacy && bash android/gradlew -p android --build-cache :app:assembleDebug)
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
# Only retry the transport of an already-rendered frame. Never rerender a
# mismatched image. A truncated ADB stream can still return status zero.
read_frame() {
  local frame=$1 output=$2
  timeout 45 adb wait-for-device &&
    timeout 45 adb exec-out run-as "$app" cat "files/manufacturer-frames/$frame" > "$output" &&
    python3 - "$output" <<'PY'
import os, struct, sys
with open(sys.argv[1], 'rb') as stream:
    width, height = struct.unpack('>ii', stream.read(8))
    size = os.fstat(stream.fileno()).st_size
    if width <= 0 or height <= 0 or size != 8 + width * height * 4 or size <= 100000:
        sys.exit(f'Incomplete frame: {size} bytes for {width}x{height}')
PY
}
capture() {
  instrument ManufacturerFrameTest
  mkdir "$RUNNER_TEMP/$1"
  for frame in {Light,Dark}-{overview,analytics,accounts,status,devices,more,settings}.argb; do
    if ! read_frame "$frame" "$RUNNER_TEMP/$1/$frame"; then
      echo "Retrying ADB read of $frame" >&2
      adb reconnect offline
      read_frame "$frame" "$RUNNER_TEMP/$1/$frame"
    fi
  done
}
install_build baseline
# Configure the real activity before launch, including its pre-onCreate window policy.
adb shell run-as "$app" mkdir -p shared_prefs
printf '%s' '<map><string name="component_style">coui17</string></map>' |
  adb shell -T "run-as $app sh -c 'cat > shared_prefs/token_monitor_prefs.xml'"
capture reference
capture repeat
result=0
if diff -qr "$RUNNER_TEMP/reference" "$RUNNER_TEMP/repeat"; then
  echo 'Baseline repeat matched across 14 frames.'
else
  result=1
fi
install_build candidate
capture current
if diff -qr "$RUNNER_TEMP/reference" "$RUNNER_TEMP/current"; then
  echo 'All 14 ColorOS frames match byte for byte.'
else
  result=1
fi
adb shell pm clear "$app"
instrument 'ComponentStyleTest#mochiToManufacturerAndBackKeepsTheOriginalChoiceAndOtherSettings' || result=1
instrument 'ComponentStyleTest#classicOffersMochiWithoutReselectingTheActiveStyle' || result=1
instrument MochiWorkspaceTest || result=1
capture_mochi() {
  local scenario="$1"
  instrument MochiDisplayTest || return 1
  mkdir -p "$RUNNER_TEMP/mochi/$scenario"
  for frame in {Light,Dark}-{overview,trends,settings,appearance}.png; do
    adb exec-out run-as "$app" cat "files/mochi-frames/$frame" > "$RUNNER_TEMP/mochi/$scenario/$frame" || return 1
    test -s "$RUNNER_TEMP/mochi/$scenario/$frame" || return 1
  done
}
capture_mochi phone || result=1
adb shell wm size 2200x1600
adb shell wm density 320
capture_mochi tablet || result=1
adb shell wm size reset
adb shell wm density reset
adb shell settings put system font_scale 2.0
capture_mochi large-text || result=1
adb shell settings put system font_scale 1.0
instrument StyleShortcutTest || result=1
instrument 'theme.miuix.MiuixPresentationTest#switchingToMiuixAndBackKeepsTheLiveNavigationDraft' || result=1
instrument 'theme.miuix.MiuixPresentationTest#widgetAndPreviewUseTheInstalledPaletteAcrossModesAndSeeds' || result=1
# Exercise an actual Package Manager update from the pre-Mochi tag. Preserve
# the old XML and an unrelated colour choice without using any release key.
for style in unset m3e; do
  adb uninstall "$app.test"
  adb uninstall "$app"
  adb install -t legacy/android/app/build/outputs/apk/debug/app-debug.apk
  adb shell run-as "$app" mkdir -p shared_prefs
  entry=''
  if [[ "$style" == m3e ]]; then entry='<string name="component_style">m3e</string>'; fi
  printf '<map><string name="theme_seed">teal</string>%s</map>' "$entry" |
    adb shell -T "run-as $app sh -c 'cat > shared_prefs/token_monitor_prefs.xml'"
  install_build candidate
  instrument "LegacyUpgradeTest#$style" || result=1
done
exit "$result"
