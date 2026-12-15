#!/usr/bin/env bash
# Explicit owner action only. Create the local signed archive. No upload.
set -euo pipefail
cd "$(dirname "$0")"
: "${APPLE_TEAM_ID:?Set your Apple Developer team identifier}"
: "${IOS_BUNDLE_ID:?Set your registered bundle identifier}"
: "${IOS_BUILD_NUMBER:?Set an unused build number for this app version}"
[[ "$APPLE_TEAM_ID" =~ ^[A-Z0-9]{10}$ ]]
[[ "$IOS_BUNDLE_ID" != io.github.valdrmarr.ironjoker.beta ]]
out="$PWD/archives/Iron-Joker-$IOS_BUILD_NUMBER.xcarchive"
[[ ! -e "$out" ]] || { echo "An archive with this build number already exists"; exit 1; }
npm run ios:prepare
mkdir -p archives
xcodebuild -workspace ios/App/App.xcworkspace -scheme App \
  -configuration Release -destination 'generic/platform=iOS' -archivePath "$out" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic archive
app="$out/Products/Applications/App.app"
codesign --verify --deep --strict "$app"
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = "$IOS_BUNDLE_ID"
test "$(plutil -extract CFBundleVersion raw "$app/Info.plist")" = "$IOS_BUILD_NUMBER"
printf 'Archive ready for validation in Xcode Organizer: %s\n' "$out"
