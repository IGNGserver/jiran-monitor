#!/usr/bin/env bash
set -euo pipefail
source candidate/scripts/android-emulator.sh 35

(cd candidate && bash android/gradlew -p android --build-cache :app:assembleDebug :app:assembleDebugAndroidTest)
# Share the runner's disposable debug signing identity across this upgrade.
(cd legacy && bash android/gradlew -p android --build-cache :app:assembleDebug)

start_emulator
result=0
install_build candidate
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

# Exercise an actual Package Manager update from the pre-Mochi tag. Preserve
# unrelated user preferences while ignoring any legacy component_style entry.
for style in unset m3e coui17 miuix unknown; do
  adb uninstall "$app.test"
  adb uninstall "$app"
  adb install -t legacy/android/app/build/outputs/apk/debug/app-debug.apk
  adb shell run-as "$app" mkdir -p shared_prefs
  entry=''
  if [[ "$style" != unset ]]; then entry="<string name=\"component_style\">$style</string>"; fi
  printf '<map><string name="theme_seed">teal</string>%s</map>' "$entry" |
    adb shell -T "run-as $app sh -c 'cat > shared_prefs/token_monitor_prefs.xml'"
  install_build candidate
  instrument "LegacyUpgradeTest#$style" || result=1
done
exit "$result"
