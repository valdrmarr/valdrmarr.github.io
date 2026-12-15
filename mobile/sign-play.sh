#!/usr/bin/env bash
# Sign a previously built, unsigned AAB, with no npm or Gradle code in this job.
# For a Google Play upload key only. Keep the app signing key in Play App Signing.
set -euo pipefail
umask 077
input=${1:?Input unsigned AAB required}
output=${2:?Output signed AAB required}
[[ -s $input && $input == *-unsigned.aab && $output == *.aab && ! -e $output ]]
: "${PLAY_UPLOAD_STORE_BASE64:?Missing Play upload keystore}"
: "${PLAY_STORE_PASSWORD:?Missing keystore password}"
: "${PLAY_KEY_PASSWORD:?Missing key password}"
: "${PLAY_KEY_ALIAS:?Missing upload key alias}"
expected=${PLAY_UPLOAD_CERT_SHA256:?Missing trusted certificate fingerprint}
expected=${expected//:/}
[[ $expected =~ ^[[:xdigit:]]{64}$ && $PLAY_KEY_ALIAS != -* ]]
temp=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/iron-joker-sign.XXXXXXXX")
trap 'rm -rf -- "$temp"' EXIT
store="$temp/upload"
printf '%s' "$PLAY_UPLOAD_STORE_BASE64" | base64 --decode > "$store"
unset PLAY_UPLOAD_STORE_BASE64
keytool -exportcert -alias "$PLAY_KEY_ALIAS" -keystore "$store" -storepass:env PLAY_STORE_PASSWORD > "$temp/expected.der"
actual=$(sha256sum "$temp/expected.der" | cut -d' ' -f1)
if [[ $actual != "${expected,,}" ]]; then
  echo "Play upload certificate does not match the pinned fingerprint" >&2
  exit 1
fi
jarsigner -keystore "$store" -storepass:env PLAY_STORE_PASSWORD -keypass:env PLAY_KEY_PASSWORD \
  -signedjar "$temp/release.aab" "$input" "$PLAY_KEY_ALIAS"
unset PLAY_KEY_PASSWORD
jarsigner -verify -strict -keystore "$store" -storepass:env PLAY_STORE_PASSWORD \
  "$temp/release.aab" "$PLAY_KEY_ALIAS"
unset PLAY_STORE_PASSWORD
keytool -printcert -jarfile "$temp/release.aab" -rfc | openssl x509 -outform DER > "$temp/signed.der"
cmp "$temp/expected.der" "$temp/signed.der"
mv "$temp/release.aab" "$output"
(cd "$(dirname "$output")" && sha256sum "$(basename "$output")") | tee "$output.sha256"
