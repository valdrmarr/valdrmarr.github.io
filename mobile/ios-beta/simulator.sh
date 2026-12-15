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
compile() {
  xcodebuild -quiet -workspace ios/App/App.xcworkspace -scheme App \
    -configuration Release -destination "$1" -derivedDataPath "$PWD/DerivedData" \
    ARCHS="$(uname -m)" "SWIFT_ACTIVE_COMPILATION_CONDITIONS=\$(inherited) $2" \
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build
}
check_bundle() {
  local product="$1"
  test -f "$product/PrivacyInfo.xcprivacy"
  test "$(plutil -extract CFBundleIdentifier raw "$product/Info.plist")" = "$BUNDLE"
  test "$(plutil -extract CFBundleShortVersionString raw "$product/Info.plist")" = "$version"
  while IFS= read -r -d '' f; do cmp "$f" "$product/public/${f#www/}"; done < <(find www -type f -print0)
  echo "App, manifest, version and $(find www -type f | wc -l) local assets verified"
}
if [[ "$phase" != check ]]; then
  xcodebuild -version
  xcrun --sdk iphoneos --show-sdk-version
  echo "Compiling on $(uname -m) for the iOS simulator"
  compile 'generic/platform=iOS Simulator' TABLE_SMOKE
  check_bundle "$app"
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
  for (const runtime of runtimes) {
    const phones=devices[runtime].filter(d=>d.isAvailable && d.deviceTypeIdentifier?.includes(".iPhone-"))
    const selected=phones.find(p=>p.name==="iPhone 17 Pro Max")||phones.find(p=>p.name==="iPhone 16 Pro Max")||phones[0]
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
sim 60 boot "$UDID"
# Boot and the separate arm64 device compile proceed concurrently.
echo "Compiling an unsigned iPhone build for compatibility checks only"
compile 'generic/platform=iOS' ''
deviceApp="$PWD/DerivedData/Build/Products/Release-iphoneos/App.app"
check_bundle "$deviceApp"
test "$(plutil -extract DTPlatformName raw "$deviceApp/Info.plist")" = iphoneos
echo "Device target compiled (unsigned; not distributed)"
sim 600 bootstatus "$UDID" -b
echo "Installing $BUNDLE"
sim 90 install "$UDID" "$app"
for stage in lobby profile landscape portrait room; do
  if [[ "$stage" == room && "${CI:-false}" != true ]]; then break; fi
  echo "Launching $stage check"
  SIMCTL_CHILD_TABLE_TEST="$stage" sim 60 launch "$UDID" "$BUNDLE"
  container=$(sim 30 get_app_container "$UDID" "$BUNDLE" data)
  result="$container/tmp/table-$stage.txt"
  for ((i=0;i<260;i++)); do
    if [[ -s "$result" ]]; then break; fi
    sleep 1
  done
  if [[ -s "$container/tmp/table-$stage.png" ]]; then
    cp "$container/tmp/table-$stage.png" "out/$stage.png"
  elif [[ "$stage" != room ]]; then
    sim 30 io "$UDID" screenshot "out/debug-$stage.png"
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
# Rebuild with no simulator-only hooks. Reinstall and launch this exact
# executable before packaging. The device product stays on the ephemeral runner.
compile 'generic/platform=iOS Simulator' ''
check_bundle "$app"
if nm "$app/App" | grep -F 'runSimulatorChecks' > /dev/null; then
  echo "Simulator smoke probe unexpectedly linked to release"
  exit 1
fi
sim 90 install "$UDID" "$app"
sim 60 launch "$UDID" "$BUNDLE"
sleep 6
sim 30 io "$UDID" screenshot "$PWD/DerivedData/launch.png"
sim 30 terminate "$UDID" "$BUNDLE"
for screen in lobby profile landscape portrait; do
  sips -g pixelWidth -g pixelHeight "out/$screen.png"
done
zip="Iron-Joker-$version-iPhone-Simulator.zip"
ditto -c -k --keepParent "$app" "out/$zip"
(cd out && shasum -a 256 "$zip" *.png | tee SHA256SUMS.txt)
echo "Release simulator package installed and launched"
