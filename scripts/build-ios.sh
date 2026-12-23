#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(tr -d '[:space:]' < VERSION)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
xcodebuild -project ios/Jiran.xcodeproj -scheme Jiran -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$work/Jiran.xcarchive" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO archive
mkdir -p "$work/Payload" dist-ios
app="$work/Payload/Jiran.app"
ditto "$work/Jiran.xcarchive/Products/Applications/Jiran.app" "$app"
test -x "$app/Jiran"
test -x "$app/PlugIns/JiranWidgets.appex/JiranWidgets"
test "$(plutil -extract JiranVersion raw "$app/Info.plist")" = "$version"
ipa="$PWD/dist-ios/jiran-ios-v${version}.ipa"
(cd "$work" && ditto -c -k --norsrc --keepParent Payload "$ipa")
unzip -tq "$ipa"
