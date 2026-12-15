"""Publish the highest stable iron-joker-vX.Y.Z direct APK without changing 'Latest'."""
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from time import sleep

REPO = "valdrmarr/valdrmarr.github.io"
API = f"repos/{REPO}/releases"
TAG = "android-latest"
NAME = "Iron-Joker.apk"
LINK = f"https://github.com/{REPO}/releases/download/{TAG}/{NAME}"
PACKAGE = "io.github.valdrmarr.ironjoker.direct"
SIGNER = "c912485ed06003bfc1e7006f5b9949495872dc889a42691d3e9c0a86e528df87"


def run(*args, sensitive=False):
    env = os.environ.copy()
    if sensitive:
        env.pop("GH_TOKEN", None)
        env.pop("GITHUB_TOKEN", None)
    return subprocess.check_output(args, text=True, env=env)


def api(path, *args):
    return json.loads(run("gh", "api", API + path, *args))


def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def list_releases():
    page = 1
    while True:
        batch = api(f"?per_page=100&page={page}")
        yield from batch
        if len(batch) < 100:
            return
        page += 1


def latest(releases):
    found = []
    for r in releases:
        match = re.fullmatch(r"iron-joker-v([0-9]+\.[0-9]+\.[0-9]+)", r["tag_name"])
        if not match or r["draft"] or r["prerelease"]:
            continue
        version = match[1]
        for a in r["assets"]:
            if a["name"] == f"Iron-Joker-{version}-direct.apk" and a["state"] == "uploaded":
                found.append((tuple(map(int, version.split("."))), version, r, a))
    require(found, "No stable Android release with a direct APK")
    return max(found, key=lambda x: x[0])[1:]


def verify(file, version, digest):
    require("sha256:" + sha256(file.read_bytes()).hexdigest() == digest, "Bad APK digest")
    info = run("apksigner", "verify", "--print-certs", file, sensitive=True)
    certs = re.findall(r"certificate SHA-256 digest: ([0-9a-f]{64})", info)
    require(set(certs) == {SIGNER}, "Direct APK signing certificate mismatch")
    info = run("aapt", "dump", "badging", file, sensitive=True)
    m = re.search(r"^package: name='([^']+)' versionCode='([0-9]+)' versionName='([^']+)'", info, re.M)
    require(m and m[1] == PACKAGE and m[3] == version, "Incorrect APK package or version")
    return int(m[2])


def rename(asset, name, label):
    return api(f"/assets/{asset['id']}", "-X", "PATCH", "-f", "name=" + name, "-f", "label=" + label)


def publish(source, version, asset, target, folder):
    digest = asset["digest"]
    require(re.fullmatch("sha256:[0-9a-f]{64}", digest or ""), "No trusted GitHub digest")
    current = {a["name"]: a for a in target["assets"]} if target else {}
    old = current.get(NAME)
    previous = current.get("previous-android.bak")
    require(not previous or (previous["label"] or "").startswith("Iron Joker "), "Unexpected backup asset")
    if previous and not old:
        # A previous run could have been interrupted between the two renames.
        old = rename(previous, NAME, previous["label"])
        previous = None
    if old and old["digest"] == digest and not target["draft"] and not previous:
        print(f"Already up to date at {version}")
        return
    path = folder / "next-android.apk"
    run("gh", "release", "download", source["tag_name"], "-R", REPO,
        "-p", asset["name"], "-O", path)
    code = verify(path, version, digest)
    label = f"Iron Joker {version} · Android ({code})"
    if old and old["digest"] != digest:
        last = re.fullmatch(r"Iron Joker ([0-9.]+) · Android \(([0-9]+)\)", old["label"] or "")
        require(last and code > int(last[2]), "Refusing to overwrite an unknown build or downgrade Android")
    if not target:
        # Newly created drafts may not yet be visible in the list of releases.
        target = api("", "-X", "POST", "-f", "tag_name=" + TAG, "-f", "target_commitish=main",
                     "-F", "draft=true", "-f", "name=Ирон Джокер · Скачать для Android")
        sleep(5)
    if not old or old["digest"] != digest:
        # Upload and verify the replacement before touching the public name.
        run("gh", "release", "upload", TAG, str(path), "-R", REPO, "--clobber")
        for delay in (1, 3, 6, 12):
            sleep(delay)
            entries = api(f"/{target['id']}/assets")
            new = next((a for a in entries if a["name"] == path.name), None)
            if new and new["state"] == "uploaded" and new["digest"] == digest:
                break
        else:
            raise RuntimeError("Staging verification failed")
        if previous:
            run("gh", "api", "-X", "DELETE", f"{API}/assets/{previous['id']}")
        if old:
            rename(old, "previous-android.bak", old["label"])
        try:
            rename(new, NAME, label)
        except Exception:
            if old and not any(a["name"] == NAME for a in api(f"/{target['id']}/assets")):
                rename(old, NAME, old["label"])
            raise
    body = (f"[**Скачать Ирон Джокер для Android**]({LINK})\n\n"
            f"Версия [{version}]({source['html_url']}) · Прямая установка APK. "
            "Постоянная ссылка обновляется при выходе стабильных сборок для Android.\n\n"
            f"SHA-256 `{digest.split(':')[1]}`")
    final = api(f"/{target['id']}", "-X", "PATCH", "-f", "body=" + body,
                "-F", "draft=false", "-f", "make_latest=false")
    require(any(a["name"] == NAME and a["digest"] == digest for a in final["assets"]),
            "Published APK verification failed")
    for a in final["assets"]:
        if a["name"] == "previous-android.bak" and (a["label"] or "").startswith("Iron Joker "):
            run("gh", "api", "-X", "DELETE", f"{API}/assets/{a['id']}")
    print(f"Published {version} at {LINK}")


def main():
    releases = list(list_releases())
    version, source, asset = latest(releases)
    target = next((r for r in releases if r["tag_name"] == TAG), None)
    with TemporaryDirectory() as folder:
        publish(source, version, asset, target, Path(folder))


if __name__ == "__main__":
    main()
