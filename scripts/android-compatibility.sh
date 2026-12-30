#!/usr/bin/env bash
# Release packages run only on a fresh hosted emulator. Neither package is modified.
set -euo pipefail
source scripts/android-emulator.sh "$1"
start_emulator
out="$RUNNER_TEMP/screens"
mkdir -p "$out"
check_release() {
  local version=$1 digest=$2 label=$3 file="jiran-android-v$1.apk"
  curl -fsSL --retry 3 "https://github.com/IGNGserver/jiran-monitor/releases/download/v$version/$file" -o "$RUNNER_TEMP/$file"
  echo "$digest  $RUNNER_TEMP/$file" | sha256sum --check
  adb install -r "$RUNNER_TEMP/$file"
  adb shell am start -W -n "$app/.MainActivity"
  for attempt in {1..8}; do
    if adb shell uiautomator dump /sdcard/launch.xml &&
        adb exec-out cat /sdcard/launch.xml > "$RUNNER_TEMP/launch.xml" &&
        grep -Fq "$label" "$RUNNER_TEMP/launch.xml"; then
      adb exec-out screencap -p > "$out/$version.png"
      echo "Verified $version launch with $label"
      return 0
    fi
  done
  adb logcat -b crash -d -t 60
  return 1
}

if [[ "$api" == 36 ]]; then
  check_release 1.22.0 ab43beb2998ac5737293fea76c06d19625a71888b790123d55b3caac30e24415 共享密钥
  check_release 1.23.0 95dae39677378c6e1e7a437bc02ee41cb01dee3c5c5dd8bf41f5982fa8151ab2 连接密钥
  adb uninstall "$app"
fi
# Give a 1600dp window enough horizontal pixels without exceeding the emulator's texture limit.
adb shell wm density 240
adb shell wm size "$(( $2 * 3 / 2 ))x1350"
install_build .
instrument MochiDisplayTest
for frame in {Light,Dark}-{overview,trends,settings,appearance}.png; do
  adb exec-out run-as "$app" cat "files/mochi-frames/$frame" > "$out/$frame"
  test -s "$out/$frame"
done
