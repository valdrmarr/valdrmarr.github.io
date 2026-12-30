#!/usr/bin/env python3
"""Reproduce the reviewed Iron Joker 7020 Direct input before signing.

Use Python 3.11+, the signed 7019 base APK, the web release and a new APK path.
No network or private signing material is needed to reproduce the candidate.
"""
import argparse
import zlib
import copy
import hashlib
import re
import struct
import subprocess
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from zipfile import ZIP_STORED, ZipFile

ENTRY = ('index.html', 'game/index.html')
ORIGIN = 'https://iron-joker.youngcarp32.chatgpt.site'
INVITE = 'https://valdrmarr.github.io/iron-joker/game/'
PREVIOUS = 'f93f4bf50897e6d54991a4d88450ec575c66a1f11528d6cead3e3d08f98b76a7'
EXPECTED = '266342442e3bb7f4d858ea732818a25f993e61982c7889e729473f82c7662c9f'
DIRECT = Path(__file__).resolve().parent / 'direct'
WWW = 'assets/www/'


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def once(text, old, new):
    require(text.count(old) == 1, f'Expected one occurrence of {old!r}')
    return text.replace(old, new)


def sub_once(text, pattern, replacement):
    result, count = re.subn(pattern, replacement, text, flags=re.MULTILINE)
    require(count == 1, f'Expected one match of {pattern!r}')
    return result


def direct_text(name, text):
    # Rewrite local routes, never absolute invitation and support URLs.
    text = re.sub(r'(?<![A-Za-z0-9._-])/iron-joker/', '/', text)
    text = text.replace('club-privacy.html', 'privacy.html')
    text = re.sub(r'\bClubStore\b', 'localStorage', text)
    text = re.sub(r'\bClubTab\b', 'sessionStorage', text)
    if name in ENTRY:
        text = once(text, '<head>\n', '<head>\n<script src="/ij-native.js"></script>\n')
        text = sub_once(text, r'^<meta name="application-version" content="[^"]+">\n', '')
        text = sub_once(text, r'^<script src="/pages-storage\.js[^"]*"></script>\n', '')
        text = once(text, f'data-relay="{ORIGIN}"', 'data-relay="same-origin"')
        if name == 'index.html':
            # The direct package has no legacy-0.6.4.html fallback.
            text = sub_once(text, r'^<script>\n[^<]*?location\.replace\("/legacy-0\.6\.4\.html"[^<]*?</script>\n', '')
            text = sub_once(text, r'^<meta property="og:image" content="[^"]+">\n', '')
            text = sub_once(text, r' · [0-9.]+</title>', '</title>')
        else:
            require(f'data-invite="{INVITE}"' in text, 'Check the public invitation URL')
            # Match the direct shell's legacy cache keys, retaining newer revisions.
            text = re.sub(r'\?v=0\.7\.0(?=["&])', '?v=0.6.4', text)
    elif name == 'menu.js':
        text = once(text, '<a href="/download/" target="_blank" rel="noopener">Скачать APK</a>', '')
        text = sub_once(text, r'^if\(invitation&&.*?\.test\(invitation\)\)location\.replace\(',
                        'if(invitation&&/^[A-Z0-9]{4,16}$/.test(invitation))location.replace(')
    return text


def local_resources(name, text):
    """Include new local styles and scripts, without shipping the whole website."""
    base = 'https://localhost/' + name
    override = re.search(r'<base\s+href="([^"]+)"', text)
    if override:
        base = urljoin(base, override[1])
    for link in re.findall(r'<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"', text):
        url = urlsplit(urljoin(base, link))
        require(url.netloc == 'localhost' and url.scheme == 'https',
                f'Unexpected external dependency {link}')
        yield url.path.lstrip('/')


def transform(name, source):
    """Use the web release number for the direct shell's rooms-ui cache key."""
    text = direct_text(name, source)
    if name in ENTRY:
        text = once(text, '<script src="/ij-native.js"></script>',
                    '<script src="/ij-native.js"></script>\n'
                    '<script src="/ij-update.js"></script>\n'
                    '<script src="/ij-notices.js"></script>')
        text = once(text, 'data-stats="web"', 'data-stats="android"')
        text = re.sub(r'(/(?:account|progress)\.js\?v=)0\.7\.(?:1[89]|20)(?=")', r'\g<1>0.7.9', text)
        if name == 'index.html':
            text = once(text, '</head>', '<link rel="stylesheet" href="/ij-update.css">\n'
                        '<link rel="stylesheet" href="/ij-notices.css">\n</head>')
        else:
            version = re.search(r'<meta name="application-version" content="([0-9.]+)">', source)
            require(version, 'Missing game version')
            require('rooms-ui.js?v=' + version[1] in text, 'Stale online room script')
    elif name == 'menu.js':
        text = once(text, '  for(const k of localStorage.keys()){',
                    '  for(let i=0;i<localStorage.length;i++){\n   const k=localStorage.key(i);')
        text = once(text, ' game.dataset.page=view;\n updateRail();\n}',
                    ' game.dataset.page=view;\n updateRail();\n'
                    ' window.IJDirect.paint();\n window.IJNotices.paint();\n}')
        require(text.count('window.IJDirect.paint()') == 1 and 'localStorage.keys(' not in text,
                'Invalid direct menu integration')
    require('ClubStore' not in text and 'ClubTab' not in text, 'Unexpected web storage')
    return text.encode('utf-8')


# Only files from the previous direct package and this explicit list can
# enter assets/www. The two workers and their resources are not HTML links.
ADDED = tuple(sorted((
    'game/art/flight-atlas.png', 'game/art/flight-atlas-high.png',
    'game/frames.js', 'game/gl-client.js', 'game/gl-worker.js',
    'game/gl-geometry.js', 'game/perf.js', 'game/perf.css', 'game/render.css',
)))
# These Direct implementations contain native account, seat and storage
# behavior absent from the Pages implementations. Reject unreviewed drift
# rather than silently losing those changes or overwriting the native code.
DIRECT_VARIANTS = {
    'account.js': 'e24011f872d358a36c2a4010a1b1a01f0b06d805b83f0aefd2bd0facd5571e7a',
    'progress.js': 'be1f286f5a3e8c3a5236e277d39e026fb101e83a782d770d533b44048e0dc1f1',
    'game/server-rooms.js': '9ae76f9de7b13cec834c13f7570acf66e06217d17ef81628feaecdffd0b3d52b',
}
NATIVE_ONLY = {'ij-native.js', 'ij-notices.js', 'ij-notices.css', 'ij-update.js', 'ij-update.css'}
TABLES = 'https://iron-joker-playtest.vesternblack.workers.dev'


def normalized(path):
    # Normalize the same way on the local Windows checkout and the Linux runner.
    return path.read_text(encoding='utf-8')


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check_dex(data):
    require(data.startswith(b'dex\n') and len(data) >= 112
            and struct.unpack_from('<I', data, 32)[0] == len(data)
            and struct.unpack_from('<I', data, 8)[0] == zlib.adler32(data[12:])
            and data[12:32] == hashlib.sha1(data[32:], usedforsecurity=False).digest(),
            'Invalid classes2.dex')
    for cls in (b'TableRefreshRate', b'UpdateApplication', b'DirectRelease'):
        require(b'Lio/github/valdrmarr/ironjoker/' + cls + b';' in data,
                'Missing Android Direct class: ' + cls.decode())


def replacements(old, web):
    changes = {}
    for name, expected in DIRECT_VARIANTS.items():
        require(digest(normalized(web / name).encode()) == expected,
                f'Review the Direct variant of {name} before changing the web implementation')

    # Compare the web build to every ordinary script and stylesheet in 7019.
    # Leave native overrides and packaged recordings intact.
    existing = (key[len(WWW):] for key in old.namelist() if key.startswith(WWW))
    scripts = {n for n in existing if n.endswith(('.js', '.css'))
               and n not in NATIVE_ONLY and n not in DIRECT_VARIANTS
               and n not in ('game/foley.js', 'music.js', 'music.css')}
    for name in sorted(scripts | set(ENTRY) | set(ADDED)):
        key = WWW + name
        added = name in ADDED
        require(added == (key not in old.NameToInfo), f'Unexpected entry: {key}')
        if name.endswith('.png'):
            data = (web / name).read_bytes()
            require(data.startswith(b'\x89PNG\r\n\x1a\n') and data[12:16] == b'IHDR',
                    f'Invalid flight atlas: {name}')
        else:
            source = normalized(web / name)
            if name in ENTRY:
                require('<meta name="application-version" content="0.7.20">' in source,
                        f'Unexpected web version in {name}')
            data = transform(name, source)
            if name in (*ENTRY, 'menu.js'):
                require(b'0.7.20' in data and b'0.7.19' not in data, f'Stale version in {name}')
            if added or name in (*ENTRY, 'menu.js', 'game/app.js', 'game/motion.js'):
                for local in (b'127.0.0.1:8787', b'qa-guest.js', b'lab36.js'):
                    require(local not in data, f'Unexpected lab dependency in {name}')
        if added or data != old.read(key):
            changes[key] = data

    # The auto and manual update checks must both identify the installed code.
    updater = normalized(DIRECT / 'ij-update.js').encode()
    expected = old.read(WWW + 'ij-update.js').replace(b'7019', b'7020').replace(b'0.7.19', b'0.7.20')
    require(updater == expected, 'The Direct updater must match the 7020 protocol and UI')
    changes[WWW + 'ij-update.js'] = updater
    require(normalized(DIRECT / 'ij-update.css').encode() == old.read(WWW + 'ij-update.css'),
            'Unexpected changes to update styles')
    changes[WWW + 'ij-notices.js'] = once(old.read(WWW + 'ij-notices.js'), b'7019', b'7020')
    changes[WWW + 'privacy.html'] = once(old.read(WWW + 'privacy.html'), b'0.7.19', b'0.7.20')
    dex = (DIRECT / 'classes2.dex').read_bytes()
    check_dex(dex)
    changes['classes2.dex'] = dex
    manifest = once(old.read('AndroidManifest.xml'),
                    '0.7.19'.encode('utf-16le'), '0.7.20'.encode('utf-16le'))
    changes['AndroidManifest.xml'] = once(manifest, struct.pack('<I', 7019), struct.pack('<I', 7020))

    for name, data in changes.items():
        require(data and (name not in old.NameToInfo or old.read(name) != data), f'Missing change to {name}')
        if name.endswith('.js'):
            subprocess.run(['node', '--check'], input=data, check=True)
    return changes


def template(old, name):
    # Copy the original stored-entry metadata, not host filesystem timestamps.
    src = old.getinfo(name if name in old.NameToInfo else WWW + 'game/motion.js')
    info = copy.copy(src)
    info.filename = info.orig_filename = name
    return info


def repack(old, target, changes, names):
    with ZipFile(target, 'x', compression=ZIP_STORED, allowZip64=False) as out:
        out.comment = old.comment
        for name in names:
            info = template(old, name)
            require(info.compress_type == ZIP_STORED, f'Unexpected compression in {name}')
            pad = (-(out.fp.tell() + 30 + len(name.encode('ascii')))) % 4
            info.extra = struct.pack('<HH', 0xda7a, pad) + bytes(pad) if pad else b''
            out.writestr(info, changes[name] if name in changes else old.read(name))


def verify(old, target, changes, names):
    fields = ('date_time', 'flag_bits', 'compress_type', 'create_system', 'create_version',
              'extract_version', 'reserved', 'volume', 'internal_attr', 'external_attr', 'comment')
    with ZipFile(target) as new, target.open('rb') as raw:
        require(new.namelist() == names and new.comment == old.comment, 'ZIP order changed')
        for info in new.infolist():
            name = info.filename
            src = template(old, name)
            require(all(getattr(src, key) == getattr(info, key) for key in fields), f'Metadata: {name}')
            raw.seek(info.header_offset + 26)
            nlen, xlen = struct.unpack('<HH', raw.read(4))
            require((raw.tell() + nlen + xlen) % 4 == 0, f'Unaligned entry: {name}')
            data = new.read(info)  # Also verifies the CRC.
            require(data == (changes[name] if name in changes else old.read(name)), f'Mismatch: {name}')
        dependencies = set()
        for name in ENTRY:
            html = new.read(WWW + name).decode('utf-8')
            for dep in local_resources(name, html):
                require(WWW + dep in new.NameToInfo, f'Missing dependency: {dep}')
                dependencies.add(dep)
            for token in ('0.7.20', 'data-stats="android"', 'data-relay="same-origin"',
                          f'data-tables="{TABLES}"', 'ij-native.js', 'ij-notices.js',
                          'ij-update.js', '/themes/velvet.js', 'frames.js'):
                require(token in html, f'Missing {token} in {name}')
            require('pages-storage.js' not in html and 'data-stats="web"' not in html,
                    f'Unexpected Pages bootstrap in {name}')
        for dep in ('game/gl-client.js', 'game/frames.js', 'game/render.css', 'game/perf.js', 'game/perf.css'):
            require(dep in dependencies, f'Unused new entry: {dep}')
        for script, targets in {
            'game/gl-client.js': ('gl-worker.js',),
            'game/gl-worker.js': ('gl-geometry.js', 'flight-atlas.png', 'flight-atlas-high.png'),
            'game/app.js': ('bot-turn.js',),
            'game/bot-turn.js': ('engine.js',),
        }.items():
            text = new.read(WWW + script).decode('utf-8')
            for child in targets:
                rel = ('game/art/' if child.endswith('.png') else 'game/') + child
                require(child in text and WWW + rel in new.NameToInfo, f'Missing {child} for {script}')


def main(previous, web, target, review=False):
    pinned = bool(re.fullmatch('[a-f0-9]{64}', EXPECTED))
    require(pinned or (EXPECTED == 'UNPINNED' and review),
            'Pin EXPECTED before release or use --review to create the first unsigned candidate')
    with previous.open('rb') as base:
        require(hashlib.file_digest(base, 'sha256').hexdigest() == PREVIOUS, 'Unexpected 7019 APK')
        with ZipFile(base) as old:
            require(len(old.infolist()) == len(set(old.namelist())) == 221, 'Unexpected APK entries')
            names = old.namelist() + [WWW + name for name in ADDED]
            require(len(names) == len(set(names)) == 230, 'Wrong number of entries')
            changes = replacements(old, web)
            repack(old, target, changes, names)
            verify(old, target, changes, names)
    with target.open('rb') as output:
        checksum = hashlib.file_digest(output, 'sha256').hexdigest()
    if pinned:
        require(checksum == EXPECTED, f'Byte mismatch against the reviewed candidate. SHA-256 {checksum}')
    print('7020 verified entries:', len(names), 'changes:', len(changes))
    for name in sorted(changes):
        print(' + ' if name[len(WWW):] in ADDED else ' * ', name, digest(changes[name]))
    print('Pinned candidate SHA-256' if pinned else 'Unsigned review SHA-256', checksum)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('previous', type=Path)
    parser.add_argument('web', type=Path)
    parser.add_argument('target', type=Path)
    parser.add_argument('--review', action='store_true',
                        help='create a first unsigned candidate before pinning EXPECTED')
    args = parser.parse_args()
    main(args.previous, args.web, args.target, args.review)
