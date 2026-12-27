#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C.UTF-8
dir="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
sdk="${ANDROID_HOME:?}"
jar="$sdk/platforms/android-36/android.jar"
tools="$sdk/build-tools/36.0.0"
if [[ ! -x "$tools/d8" || ! -f "$jar" ]]; then
  sdkmanager 'platforms;android-36' 'build-tools;36.0.0'
fi
javac -encoding UTF-8 -proc:none -source 8 -target 8 -bootclasspath "$jar:$tools/core-lambda-stubs.jar" -d "$tmp" "$dir"/src/*.java
"$tools/d8" --release --min-api 24 --lib "$jar" --output "$tmp" "$tmp"/io/github/valdrmarr/ironjoker/*.class
cp "$tmp/classes.dex" "$dir/classes2.dex"
sha256sum "$dir/classes2.dex"
