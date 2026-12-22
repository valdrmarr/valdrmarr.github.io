#!/usr/bin/env bash
# Produce unsigned.apk only. Signing is a separate step, using the original direct key.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="${1:?pass an empty build directory}"
src="${2:-$here/../../iron-joker}"
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
: "${sdk:?set ANDROID_HOME to Android SDK root}"
export ANDROID_JAR="${ANDROID_JAR:-$sdk/platforms/android-36/android.jar}"
export BUILD_TOOLS="${BUILD_TOOLS:-$(find "$sdk/build-tools" -maxdepth 1 -type d -name '36.*' | sort -V | tail -1)}"
mkdir -p "$out"
base="${BASE_APK:-$out/base.apk}"
if [[ ! -f "$base" ]]; then
  curl -fsSL --retry 3 --connect-timeout 15 --max-time 180 \
    'https://github.com/valdrmarr/valdrmarr.github.io/releases/download/iron-joker-v0.7.9/Iron-Joker-0.7.9-direct.apk' -o "$base"
fi
echo "88b7880dd8ac836551546b5b8e36b4815527d3e032c5d5bc1e2084260587af0a  $base" | sha256sum --check
"$BUILD_TOOLS/apksigner" verify --print-certs "$base" > "$out/original-cert.txt"
grep -Fx 'Signer #1 certificate SHA-256 digest: c912485ed06003bfc1e7006f5b9949495872dc889a42691d3e9c0a86e528df87' "$out/original-cert.txt"
python3 -B "$here/prepare.py" "$src" "$base" "$out/www"
bash "$here/compile.sh" "$out"
python3 "$here/shell/build.py" --base "$base" --dex "$out/classes2.dex" --www "$out/www" --out "$out/unsigned.apk" --sdk "$sdk"
