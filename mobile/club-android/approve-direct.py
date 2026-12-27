#!/usr/bin/env python3
"""Prepare public APK approval locally using JDK 21. Never put IRON_JOKER_DIRECT_ZIP in Git."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

JAR = "c070ed1394629d74641aa0906f60b2ffa1ee77e6366a1f93437f59717b1aeb89"
DETACHED = "88b5398ff26af14747f88b16ddf79de451b55c09310cbaa8d85478d1e02be014"
APPROVE = "441f8c9187804c3cf907d787073183117d3b1df72df4c567d79aafdcf6616705"
ROOT = Path(__file__).resolve().parent
COMPILE = """import javax.tools.ToolProvider;
class Compile {
  public static void main(String[] args) {
    if (Runtime.version().feature()!=21) System.exit(1);
    System.exit(ToolProvider.getSystemJavaCompiler().run(null,null,null,
      "-source","21","-target","21","-proc:none","-cp","apksig.jar","-d","classes",
      "Detached.java","ApproveDirect.java"));
  }
}
"""


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def stage(path, destination, expected):
    if not re.fullmatch("[a-f0-9]{64}", expected) or not path.is_file():
        raise SystemExit(f"Missing or invalid {destination.name} or SHA-256")
    shutil.copyfile(path, destination)
    if sha(destination) != expected:
        raise SystemExit(f"Wrong SHA-256 for {destination.name}")


def prepare(args, temp):
    stage(args.jar, temp / "apksig.jar", JAR)
    stage(args.base, temp / "base.apk", args.base_sha256)
    stage(args.candidate, temp / "candidate.apk", args.candidate_sha256)
    stage(ROOT / "Detached.java", temp / "Detached.java", DETACHED)
    stage(ROOT / "ApproveDirect.java", temp / "ApproveDirect.java", APPROVE)
    java = shutil.which("java")
    if java is None:
        raise SystemExit("JDK 21 required")
    services = temp / "classes/META-INF/services"
    services.mkdir(parents=True)
    (services / "com.android.apksig.kms.KmsSignerEngineProvider").write_bytes(b"Detached\n")
    (temp / "Compile.java").write_text(COMPILE, encoding="ascii")
    options = [java, "-XX:-UsePerfData", "-XX:-CreateCoredumpOnCrash", "-Djava.io.tmpdir=."]
    safe = {k: os.environ[k] for k in ("SystemRoot", "LANG") if k in os.environ}
    quiet = dict(cwd=temp, env=safe, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                 timeout=180)
    if subprocess.run(options + ["Compile.java"], stdin=subprocess.DEVNULL, **quiet).returncode:
        raise SystemExit("Compilation failed. Use JDK 21 with the pinned sources.")
    with args.private.open("rb") as file:
        status = subprocess.run(options + ["-cp", "classes"+os.pathsep+"apksig.jar",
                                "ApproveDirect", args.base_sha256, args.candidate_sha256],
                                stdin=file, **quiet).returncode
    if status:
        raise SystemExit({21: "APK identity, base signature or version check failed.",
                          22: "Private ZIP, password or original certificate check failed.",
                          23: "Local signing failed.",
                          24: "Signature export or independent rebuild failed."}
                         .get(status, "Java process failed."))
    signed, approval = temp / "signed.apk", temp / "approval.txt"
    digest = sha(signed)
    if approval.read_bytes().splitlines()[:2] != [args.candidate_sha256.encode(), digest.encode()]:
        raise SystemExit("Approval hash mismatch")
    os.link(signed, args.apk)  # Same filesystem, never overwrite a release.
    try:
        with args.approval.open("xb") as out:
            out.write(approval.read_bytes())
    except BaseException:
        args.apk.unlink()
        raise
    print("Verified v2 + v3, identical rebuild. Signed APK SHA-256", digest)


def main():
    if any(k in os.environ for k in ("CI", "GITHUB_ACTIONS", "GITHUB_RUN_ID", "GITLAB_CI",
            "CONTINUOUS_INTEGRATION", "BUILDKITE", "JENKINS_URL", "CIRCLECI", "TF_BUILD",
            "TEAMCITY_VERSION", "CODEBUILD_BUILD_ID", "BITBUCKET_BUILD_NUMBER", "TRAVIS")):
        raise SystemExit("Offline local release only. CI is forbidden.")
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("jar", "base", "candidate", "approval", "apk"):
        parser.add_argument("--"+name, type=Path, required=True)
    for name in ("base-sha256", "candidate-sha256"):
        parser.add_argument("--"+name, required=True)
    args = parser.parse_args()
    for output in (args.approval, args.apk):
        if os.path.lexists(output) or not output.parent.is_dir():
            raise SystemExit("Use new output paths in existing directories.")
    path = os.environ.pop("IRON_JOKER_DIRECT_ZIP", "")
    if not path:
        raise SystemExit("Set IRON_JOKER_DIRECT_ZIP to a local private ZIP outside Git.")
    args.private = Path(path).resolve(strict=True)
    if (not args.private.is_file() or args.private.stat().st_size > 8 << 20 or
            any(os.path.lexists(p / ".git") for p in args.private.parents)):
        raise SystemExit("Use a private local ZIP outside Git (at most 8 MiB).")
    with tempfile.TemporaryDirectory(dir=args.apk.parent.resolve()) as work:
        prepare(args, Path(work))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.SubprocessError):
        raise SystemExit("Offline input, process, or output error.") from None
