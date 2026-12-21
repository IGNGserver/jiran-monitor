#!/usr/bin/env bash
set -euo pipefail

contents="${1:?expected an app path}/Contents"
cpu="${2:?expected a target CPU}"
case "$cpu" in
  x64) arch=x86_64 ;;
  arm64) arch=arm64 ;;
  *) echo "Unsupported macOS CPU: $cpu" >&2; exit 1 ;;
esac

# Check the shipped Mach-O slices, not just the npm package names.
modules="$contents/Resources/app.asar.unpacked/node_modules"
for binary in \
  "$contents/MacOS/Jiran" \
  "$contents/Frameworks/JiranMenu.dylib" \
  "$contents/Frameworks/JiranOverview.dylib" \
  "$modules/@koromix/koffi-darwin-$cpu/darwin_$cpu/koffi.node" \
  "$modules/@tokscale/cli-darwin-$cpu/bin/tokscale"
do
  echo "Checking $arch in $binary"
  xcrun lipo "$binary" -verify_arch "$arch"
done
