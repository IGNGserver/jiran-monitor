#!/usr/bin/env bash
set -euo pipefail
source candidate/scripts/android-emulator.sh 35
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
start_emulator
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
instrument 'ComponentStyleTest#mochiKeepsOneReaderClearOfBothHingesAndAddsOnlyTabletopSupport' || result=1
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
