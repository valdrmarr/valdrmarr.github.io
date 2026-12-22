#!/usr/bin/env python3
"""Build a deterministic, unsigned Android direct package from the 0.7.9 shell."""
import argparse
import hashlib
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from zipfile import ZipFile, ZipInfo, ZIP_STORED

HERE = Path(__file__).resolve().parent
BASE_SHA = '88b7880dd8ac836551546b5b8e36b4815527d3e032c5d5bc1e2084260587af0a'
DEX_SHA = 'f656dfe0cd766a0eced23fbabd999a590d772e90707a8317fdcf1f6b0f287528'
APP = 'io.github.valdrmarr.ironjoker.UpdateApplication'


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def run(*args):
    return subprocess.check_output(args, text=True, encoding='utf-8')


def verify_android(tools, original, result):
    def dump(apk, what, *extra):
        return run(tools / 'aapt2', 'dump', what, apk, *extra)

    def manifest(apk):
        return re.sub(r' \(line=\d+\)', '', dump(apk, 'xmltree', '--file', 'AndroidManifest.xml'))

    expected = manifest(original).replace('=7009\n', '=7010\n').replace('"0.7.9"', '"0.7.10"')
    actual = manifest(result)
    app = [line for line in actual.splitlines(True) if APP in line]
    require(len(app) == 1 and ':name(' in app[0] and actual.index('E: application') <
            actual.index(app[0]) < actual.index('E: activity'), 'Unexpected application name')
    require(actual.replace(app[0], '') == expected, 'Unexpected change to native manifest')
    require(dump(original, 'resources') == dump(result, 'resources'), 'Resource table changed')
    for api in (26, 33):
        xml = f'res/mipmap-anydpi-v{api}/ic_launcher.xml'
        require(dump(original, 'xmltree', '--file', xml) == dump(result, 'xmltree', '--file', xml),
                f'Adaptive icon changed: {xml}')
    badging = run(tools / 'aapt', 'dump', 'badging', original)
    after = run(tools / 'aapt', 'dump', 'badging', result)
    require(after == badging.replace("versionCode='7009'", "versionCode='7010'")
            .replace("versionName='0.7.9'", "versionName='0.7.10'"), 'APK badging changed')
    print(after.splitlines()[0])
    run(tools / 'zipalign', '-c', '4', result)


def build(args):
    tools = args.sdk / 'android-16'
    if not tools.exists():
        tools = next(iter(sorted((args.sdk / 'build-tools').glob('36.*'), reverse=True)), None)
    jar = args.sdk / 'android-36/android.jar'
    if not jar.exists():
        jar = args.sdk / 'platforms/android-36/android.jar'
    require(tools and jar.is_file(), 'Android SDK platform 36 and Build Tools 36 required')
    require(sha(args.base.read_bytes()) == BASE_SHA, 'Expected official Android 0.7.9 direct APK')
    with ZipFile(args.base) as base:
        dex = base.read('classes.dex')
        require(sha(dex) == DEX_SHA, 'Unexpected native classes.dex')
        original_res = {p: base.read(p) for p in base.namelist() if p.startswith('res/') or p == 'resources.arsc'}
        expected_assets = {p for p in base.namelist() if p.startswith('assets/www/')}
    dex2 = args.dex.read_bytes()
    check = run(tools / 'dexdump', args.dex)
    cls = 'L' + APP.replace('.', '/') + ';'
    require(re.search(r"Class descriptor\s+: '" + re.escape(cls) +
                      r"'\n[^\n]*PUBLIC[^\n]*\n\s*Superclass\s+: 'Landroid/app/Application;'", check),
            'classes2.dex must declare the public UpdateApplication class')
    assets = {}
    for file in sorted(args.www.rglob('*')):
        rel = file.relative_to(args.www)
        require(not file.is_symlink() and not any(p.startswith('.') for p in rel.parts),
                f'Unexpected hidden path or symlink in www: {rel}')
        if file.is_file():
            assets['assets/www/' + rel.as_posix()] = file
    missing = expected_assets.difference(assets)
    require(not missing, f'Incomplete www bundle: {len(missing)} original files missing, e.g. {sorted(missing)[:3]}')
    require(args.out.resolve() not in (args.base.resolve(), args.dex.resolve()) and
            not args.out.resolve().is_relative_to(args.www.resolve()), 'Output must be separate from inputs')
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out.parent) as temp:
        work = Path(temp)
        shutil.copytree(HERE / 'res', work / 'res')
        for path, data in original_res.items():
            if path.endswith('.png'):
                (work / path).parent.mkdir(parents=True, exist_ok=True)
                (work / path).write_bytes(data)
        run(tools / 'aapt2', 'compile', '--no-crunch', '--dir', work / 'res', '-o', work / 'res.zip')
        resources = work / 'res.apk'
        run(tools / 'aapt2', 'link', '--manifest', HERE / 'AndroidManifest.xml',
            '--stable-ids', HERE / 'stable-ids.txt', '-I', jar, '-o', resources, work / 'res.zip')
        unsigned = work / 'unsigned.apk'
        result = work / 'aligned.apk'
        # ZipInfo uses a fixed 1980 timestamp. Discard signing metadata and
        # input file attributes. Keep all entries uncompressed for Android.
        with ZipFile(resources) as res, ZipFile(unsigned, 'w') as package:
            for path in sorted(res.namelist()):
                package.writestr(ZipInfo(path), res.read(path))
            package.writestr(ZipInfo('classes.dex'), dex)
            package.writestr(ZipInfo('classes2.dex'), dex2)
            for path, source in assets.items():
                package.writestr(ZipInfo(path), source.read_bytes())
        run(tools / 'zipalign', '4', unsigned, result)
        verify_android(tools, args.base, result)
        with ZipFile(result) as final:
            require(final.read('classes.dex') == dex and final.read('classes2.dex') == dex2, 'DEX mismatch')
            require(all(i.compress_type == ZIP_STORED for i in final.infolist()), 'Compressed APK entries')
            require(all(final.read(k) == v for k, v in original_res.items()), 'Compiled native resources differ')
            require(all(final.read(k) == v.read_bytes() for k, v in assets.items()), 'Web bundle mismatch')
        result.replace(args.out)
    print(f'{len(assets)} web assets, original classes.dex preserved, resources verified, zipaligned')
    print(f'unsigned SHA-256 {sha(args.out.read_bytes())}  {args.out}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('base', 'dex', 'www', 'out'):
        parser.add_argument('--' + name, required=True, type=Path)
    parser.add_argument('--sdk', type=Path, default=HERE.parent / 'sdk',
                        help='Android SDK root with platform 36 and Build Tools 36')
    build(parser.parse_args())
