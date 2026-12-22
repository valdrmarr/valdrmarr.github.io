#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="${1:?output directory required}"
: "${ANDROID_JAR:?set ANDROID_JAR to the platform 36 android.jar}"
: "${BUILD_TOOLS:?set BUILD_TOOLS to the build-tools directory}"
mkdir -p "$out"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
compiler=(javac)
if [[ -n "${ECJ:-}" ]]; then compiler=(java -jar "$ECJ"); fi
"${compiler[@]}" -encoding UTF-8 -source 8 -target 8 -bootclasspath "$ANDROID_JAR:$BUILD_TOOLS/core-lambda-stubs.jar" -d "$tmp" "$here"/src/*.java
"$BUILD_TOOLS/d8" --release --min-api 24 --lib "$ANDROID_JAR" --output "$tmp" "$tmp"/io/github/valdrmarr/ironjoker/*.class
cp "$tmp/classes.dex" "$out/classes2.dex"
