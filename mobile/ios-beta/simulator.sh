#!/usr/bin/env bash
# CI or a developer Mac. Use a disposable iPhone simulator, never a personal
# device or an existing simulator with user data.
set -euo pipefail
cd "$(dirname "$0")"
BUNDLE=io.github.valdrmarr.ironjoker.beta
mkdir -p out
phase="${1:-all}"
if [[ "$phase" != all && "$phase" != build && "$phase" != check ]]; then exit 2; fi
app="$PWD/DerivedData/Build/Products/Release-iphonesimulator/App.app"
version=$(node -p "require('./package.json').version")
if [[ "$phase" != check ]]; then
xcodebuild -version
echo "Compiling on $(uname -m) for the iOS simulator"
xcodebuild -workspace ios/App/App.xcworkspace -scheme App \
  -configuration Release -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$PWD/DerivedData" ARCHS="$(uname -m)" \
  'SWIFT_ACTIVE_COMPILATION_CONDITIONS=$(inherited) TABLE_SMOKE' \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build
test -f "$app/public/index.html"
test -f "$app/PrivacyInfo.xcprivacy"
cmp "$app/public/index.html" www/index.html
cmp "$app/public/engine.js" www/engine.js
cmp "$app/public/orientation.js" www/orientation.js
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = "$BUNDLE"
test "$(plutil -extract CFBundleShortVersionString raw "$app/Info.plist")" = "$version"
echo "App, manifest, offline game and version verified"
ditto -c -k --keepParent "$app" "out/Iron-Joker-$version-iPhone-Simulator.zip"
shasum -a 256 "out/Iron-Joker-$version-iPhone-Simulator.zip"
if [[ "$phase" == build ]]; then exit 0; fi
fi

# Give individual simulator operations bounded deadlines. The hosted runner
# must never wait indefinitely for CoreSimulator or diagnostics.
sim() {
  local seconds=$1
  shift
  perl -e 'alarm shift; exec @ARGV or die $!' "$seconds" xcrun simctl "$@"
}
device=$(sim 90 list devices available --json | node --input-type=module -e '
  import fs from "node:fs"
  const {devices}=JSON.parse(fs.readFileSync(0,"utf8"))
  const runtimes=Object.keys(devices).filter(k=>k.includes(".iOS-")).sort((a,b)=>b.localeCompare(a,"en",{numeric:true}))
  if(process.env.CI==="true") runtimes.sort((a,b)=>Number(b.includes(".iOS-18-"))-Number(a.includes(".iOS-18-")))
  for (const runtime of runtimes) {
    const phones=devices[runtime].filter(d=>d.isAvailable && d.deviceTypeIdentifier?.includes(".iPhone-"))
    const selected=phones.find(p=>p.name==="iPhone 16")||phones.find(p=>p.name==="iPhone 17")||phones[0]
    if (selected) {console.log(selected.deviceTypeIdentifier,runtime);process.exit(0)}
  }
  throw Error("Install an iOS simulator in Xcode first")')
read -r device_type runtime <<< "$device"
UDID=$(sim 90 create "Iron Joker beta QA" "$device_type" "$runtime")
[[ "$UDID" =~ ^[0-9a-fA-F-]{36}$ ]]
cleanup() {
  sim 20 shutdown "$UDID" >/dev/null 2>&1 || true
  sim 25 delete "$UDID" >/dev/null 2>&1 || true
}
trap cleanup EXIT
echo "$device_type   $runtime"
echo "Booting fresh simulator"
sim 600 bootstatus "$UDID" -b
echo "Installing $BUNDLE"
sim 90 install "$UDID" "$app"
for stage in landscape portrait room; do
  if [[ "$stage" == room && "${CI:-false}" != true ]]; then break; fi
  echo "Launching $stage check"
  SIMCTL_CHILD_TABLE_TEST="$stage" sim 60 launch "$UDID" "$BUNDLE"
  container=$(sim 30 get_app_container "$UDID" "$BUNDLE" data)
  result="$container/tmp/table-$stage.txt"
  for ((i=0;i<130;i++)); do
    if [[ -s "$result" ]]; then break; fi
    sleep 1
  done
  if [[ "$stage" != room ]]; then
    sim 30 io "$UDID" screenshot "out/$stage.png"
  fi
  if [[ ! -s "$result" ]]; then
    echo "Missing smoke report for $stage"
    sim 15 spawn "$UDID" log show --last 2m --predicate 'process == "App"' | tail -70 || true
    exit 1
  fi
  cat "$result"
  echo
  grep -q '^OK ' "$result"
  sim 30 terminate "$UDID" "$BUNDLE"
done
