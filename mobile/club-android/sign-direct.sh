#!/usr/bin/env bash
# An offline signer approves the exact v2/v3 payloads. Only public signatures
# are available to the runner. A change to any byte invalidates the approval.
set -euo pipefail
umask 077
root="$PWD"
tools="$ANDROID_HOME/build-tools/36.0.0"
if [[ ! -x "$tools/apksigner" || ! -x "$tools/zipalign" || ! -x "$tools/aapt" ]]; then
  sdkmanager 'build-tools;36.0.0'
fi
cd "$root/mobile/club-android"
dir="$PWD"
base_version='0.7.22'
base_sha='82eb0af73f7d0899c82466ac91e5734efc8cc9f6a9a3f3a118389aa2a43e8a4f'
version='0.7.23'
code=7023
v="${version//./}"
receipt="$dir/direct-$v.txt"
candidate_sha="$(sed -n '1p' "$receipt")"
signed_sha="$(sed -n '2p' "$receipt")"
[[ "$candidate_sha" =~ ^[0-9a-f]{64}$ && "$signed_sha" =~ ^[0-9a-f]{64}$ ]]
mkdir -p "$RUNNER_TEMP/verified"
stage="$(mktemp -d "$RUNNER_TEMP/ijbuild.XXXXXXXX")"
cd "$stage"
curl --proto '=https' --proto-redir '=https' -fsSL --retry 4 --max-time 180   "https://github.com/valdrmarr/valdrmarr.github.io/releases/download/iron-joker-v$base_version/Iron-Joker-$base_version-direct.apk" -o base.apk
echo "$base_sha  base.apk" | sha256sum -c -
node "$dir/direct/ij-update.spec.cjs" --logic base.apk
for page in index.html game/index.html; do
  grep -Fq "name=\"application-version\" content=\"$version\"" "$root/iron-joker/$page"
done
bash "$dir/direct/compile.sh"
echo 'e5d351d3502e2d077874262905680bec6574653509b7f825ec94852c3cc4896a  '"$dir/direct/classes2.dex" | sha256sum -c -
python3 -I -B -X utf8 "$dir/build_$v.py" base.apk "$root/iron-joker" candidate.apk
echo "$candidate_sha  candidate.apk" | sha256sum -c -
"$tools/zipalign" -c -P 16 4 candidate.apk
curl --proto '=https' --proto-redir '=https' -fsSL --retry 4 --max-time 90   'https://dl.google.com/dl/android/maven2/com/android/tools/build/apksig/8.11.1/apksig-8.11.1.jar' -o apksig.jar
echo 'c070ed1394629d74641aa0906f60b2ffa1ee77e6366a1f93437f59717b1aeb89  apksig.jar' | sha256sum -c -
mkdir -p classes/META-INF/services
printf 'Detached\n' >classes/META-INF/services/com.android.apksig.kms.KmsSignerEngineProvider
javac --release 17 -proc:none -cp apksig.jar -d classes "$dir/Detached.java"
apk="Iron-Joker-$version-direct.apk"
java -cp classes:apksig.jar Detached assemble base.apk candidate.apk "$candidate_sha" "$receipt" "$apk" "$signed_sha"
echo "$signed_sha  $apk" >"$apk.sha256"
sha256sum -c "$apk.sha256"
"$tools/zipalign" -c -P 16 4 "$apk"
"$tools/apksigner" verify --verbose --print-certs "$apk" >cert.txt
grep -Fx 'Number of signers: 1' cert.txt
grep -Fx 'Verified using v2 scheme (APK Signature Scheme v2): true' cert.txt
grep -Fx 'Verified using v3 scheme (APK Signature Scheme v3): true' cert.txt
grep -Fx 'Signer #1 certificate SHA-256 digest: c912485ed06003bfc1e7006f5b9949495872dc889a42691d3e9c0a86e528df87' cert.txt
"$tools/aapt" dump badging "$apk" >badging.txt
grep -F "package: name='io.github.valdrmarr.ironjoker.direct' versionCode='$code' versionName='$version'" badging.txt
grep -Fx "targetSdkVersion:'36'" badging.txt
if grep -q '^application-debuggable' badging.txt; then exit 1; fi
mv "$apk" "$apk.sha256" "$RUNNER_TEMP/verified/"
