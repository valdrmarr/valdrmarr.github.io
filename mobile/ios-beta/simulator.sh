#!/usr/bin/env bash
# CI or a developer Mac. Use a disposable iPhone simulator, never a personal
# device or an existing simulator with user data.
set -euo pipefail
cd "$(dirname "$0")"
BUNDLE=io.github.valdrmarr.ironjoker.beta
mkdir -p out
xcodebuild -version
device=$(xcrun simctl list devices available --json | node --input-type=module -e '
  import fs from "node:fs"
  const {devices}=JSON.parse(fs.readFileSync(0,"utf8"))
  for (const runtime of Object.keys(devices).filter(k=>k.includes(".iOS-")).sort((a,b)=>b.localeCompare(a,"en",{numeric:true}))) {
    const phones=devices[runtime].filter(d=>d.isAvailable && d.deviceTypeIdentifier?.includes(".iPhone-"))
    const selected=phones.find(p=>p.name==="iPhone 17")||phones[0]
    if (selected) {console.log(selected.deviceTypeIdentifier,runtime);process.exit(0)}
  }
  throw Error("Install an iOS simulator in Xcode first")')
read -r device_type runtime <<< "$device"
UDID=$(xcrun simctl create "Iron Joker beta QA" "$device_type" "$runtime")
[[ "$UDID" =~ ^[0-9a-fA-F-]{36}$ ]]
cleanup() {
  xcrun simctl shutdown "$UDID" >/dev/null 2>&1 || true
  xcrun simctl delete "$UDID" >/dev/null 2>&1 || true
}
trap cleanup EXIT
echo "$device_type   $runtime"
xcrun simctl boot "$UDID"
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App \
  -configuration Release -destination "platform=iOS Simulator,id=$UDID" \
  -derivedDataPath "$PWD/DerivedData" \
  'SWIFT_ACTIVE_COMPILATION_CONDITIONS=$(inherited) TABLE_SMOKE' \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build
app="$PWD/DerivedData/Build/Products/Release-iphonesimulator/App.app"
test -f "$app/public/index.html"
test -f "$app/PrivacyInfo.xcprivacy"
cmp "$app/public/index.html" www/index.html
cmp "$app/public/engine.js" www/engine.js
cmp "$app/public/orientation.js" www/orientation.js
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = "$BUNDLE"
version=$(node -p "require('./package.json').version")
test "$(plutil -extract CFBundleShortVersionString raw "$app/Info.plist")" = "$version"
xcrun simctl bootstatus "$UDID" -b
xcrun simctl install "$UDID" "$app"
for stage in landscape portrait room; do
  if [[ "$stage" == room && "${CI:-false}" != true ]]; then break; fi
  SIMCTL_CHILD_TABLE_TEST="$stage" xcrun simctl launch "$UDID" "$BUNDLE"
  container=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)
  result="$container/tmp/table-$stage.txt"
  for ((i=0;i<130;i++)); do
    if [[ -s "$result" ]]; then break; fi
    sleep 1
  done
  if [[ "$stage" != room ]]; then
    xcrun simctl io "$UDID" screenshot "out/$stage.png"
  fi
  if [[ ! -s "$result" ]]; then
    echo "Missing smoke report for $stage"
    xcrun simctl spawn "$UDID" log show --last 2m --predicate 'process == "App"' | tail -70 || true
    exit 1
  fi
  cat "$result"
  echo
  grep -q '^OK ' "$result"
  xcrun simctl terminate "$UDID" "$BUNDLE"
done
ditto -c -k --keepParent "$app" "out/Iron-Joker-$version-iPhone-Simulator.zip"
shasum -a 256 "out/Iron-Joker-$version-iPhone-Simulator.zip"
