#!/usr/bin/env bash
# Run from any working directory. Supply ANDROID_JSON_JAR for a fully offline run.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
jar="${ANDROID_JSON_JAR:-$tmp/android-json.jar}"
if [[ -z "${ANDROID_JSON_JAR:-}" ]]; then
    path='com/vaadin/external/google/android-json/0.0.20131108.vaadin1/android-json-0.0.20131108.vaadin1.jar'
    for mirror in https://maven-central.storage-download.googleapis.com/maven2 https://repo.maven.apache.org/maven2 https://repo1.maven.org/maven2; do
        if curl -fsS --proto '=https' --connect-timeout 8 --max-time 30 --retry 1 -o "$jar" "$mirror/$path"; then
            break
        fi
    done
fi
# SDK android.jar is a stub. This is the Android org.json host implementation.
digest="$(sha256sum < "$jar")"
if [[ "${digest%% *}" != dfb7bae2f404cfe0b72b4d23944698cb716b7665171812a0a4d0f5926c0fac79 ]]; then
    echo "Unexpected android-json JAR digest" >&2
    exit 1
fi
compiler=(javac)
ecj="${ECJ:-$here/../../sdk/ecj.jar}"
if [[ -n "${ECJ:-}" || -f "$ecj" ]]; then compiler=(java -jar "$ecj"); fi
"${compiler[@]}" -encoding UTF-8 -source 8 -target 8 -proc:none -classpath "$jar" \
    -d "$tmp" "$here/../src/DirectRelease.java" "$here/DirectReleaseTest.java"
java -classpath "$tmp:$jar" io.github.valdrmarr.ironjoker.DirectReleaseTest "$@"
