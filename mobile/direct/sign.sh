#!/usr/bin/env bash
# Run in the original signing environment. No keystore content or password in arguments.
set -euo pipefail
umask 077
unsigned="${1:?pass the path to unsigned.apk}"
key="${2:?pass a local path to the original direct keystore}"
alias="${3:?pass its alias}"
out="${4:?pass an empty output directory}"
: "${BUILD_TOOLS:?set BUILD_TOOLS to the Android build-tools directory}"
test -f "$unsigned" && test -f "$key"
mkdir -p "$out"
test -z "$(ls -A "$out")" || { echo 'Choose an empty directory' >&2; exit 1; }
scratch="$(mktemp -d "$out/.sign.XXXXXXXX")"
trap 'rm -rf "$scratch"' EXIT
file=Iron-Joker-0.7.10-direct.apk
"$BUILD_TOOLS/aapt" dump badging "$unsigned" > "$scratch/manifest"
grep -F "package: name='io.github.valdrmarr.ironjoker.direct' versionCode='7010' versionName='0.7.10'" "$scratch/manifest"
"$BUILD_TOOLS/zipalign" -c 4 "$unsigned"
# apksigner prompts for the keystore and key passwords at the console.
"$BUILD_TOOLS/apksigner" sign --ks "$key" --ks-key-alias "$alias" --out "$scratch/$file" "$unsigned"
"$BUILD_TOOLS/apksigner" verify --verbose --print-certs "$scratch/$file" > "$scratch/signature"
certs="$(sed -n 's/^Signer #[0-9]* certificate SHA-256 digest: //p' "$scratch/signature")"
if [[ "$certs" != c912485ed06003bfc1e7006f5b9949495872dc889a42691d3e9c0a86e528df87 ]]; then
    echo 'Wrong direct signing certificate. No release produced.' >&2
    exit 1
fi
"$BUILD_TOOLS/zipalign" -c 4 "$scratch/$file"
mv "$scratch/$file" "$out/"
(cd "$out" && sha256sum "$file" > "$file.sha256" && sha256sum -c "$file.sha256")
