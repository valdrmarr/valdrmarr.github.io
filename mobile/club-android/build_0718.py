#!/usr/bin/env python3
"""Reproduce the reviewed Iron Joker 7018 direct input before signing.

Inputs: the published 7017 APK, the matching web tree, and a new output path.
This script has no network or key access. The base and output digests are pinned.
"""
import copy
import hashlib
import re
import struct
import subprocess
import sys
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from zipfile import ZIP_STORED, ZipFile

ENTRY = ('index.html', 'game/index.html')
ORIGIN = 'https://iron-joker.youngcarp32.chatgpt.site'
INVITE = 'https://valdrmarr.github.io/iron-joker/game/'
PREVIOUS = '3d8a1b3a99bfbcba3916ee13af6cfc30eae2172cbb5ead132622293ab40a422f'
EXPECTED = 'f3ba7f1a86fe63217e98eed5125412f2dee7985c69dc3eb70f65a77a5959f1f2'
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
        text = re.sub(r'(/(?:account|progress)\.js\?v=)0\.7\.1[78](?=")', r'\g<1>0.7.9', text)
        if name == 'index.html':
            text = once(text, '</head>', '<link rel="stylesheet" href="/ij-update.css">\n'
                        '<link rel="stylesheet" href="/ij-notices.css">\n</head>')
        else:
            version = re.search(r'<meta name="application-version" content="([0-9.]+)">', source)
            require(version, 'Missing game version')
            text = text.replace('rooms-ui.js?v=0.7.11-wire2.2', 'rooms-ui.js?v=' + version[1])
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


def replacements(old, web):
    changes = {}
    for name in (*ENTRY, 'menu.js'):
        source = (web / name).read_text(encoding='utf-8')
        if name in ENTRY:
            require('<meta name="application-version" content="0.7.18">' in source,
                    f'Unexpected web version in {name}')
        data = transform(name, source)
        require(b'0.7.18' in data and b'0.7.17' not in data, f'Stale version in {name}')
        changes[WWW + name] = data

    for name in ('club-shell.js', 'themes/depth.js', 'themes/menu.css'):
        changes[WWW + name] = transform(name, (web / name).read_text(encoding='utf-8'))
    changes[WWW + 'ij-update.js'] = (DIRECT / 'ij-update.js').read_bytes()
    # This update retains the native transport from 7017. CI still recompiles
    # it and checks that the DEX matches the published APK byte for byte.
    require((DIRECT / 'classes2.dex').read_bytes() == old.read('classes2.dex'),
            'Native update channel differs from the reviewed build')
    require((DIRECT / 'ij-update.css').read_bytes() == old.read(WWW + 'ij-update.css'),
            'Unexpected changes to update styles')
    changes[WWW + 'ij-notices.js'] = once(old.read(WWW + 'ij-notices.js'), b'7017', b'7018')
    changes[WWW + 'privacy.html'] = once(old.read(WWW + 'privacy.html'), b'0.7.17', b'0.7.18')
    manifest = once(old.read('AndroidManifest.xml'),
                    '0.7.17'.encode('utf-16le'), '0.7.18'.encode('utf-16le'))
    changes['AndroidManifest.xml'] = once(manifest, struct.pack('<I', 7017), struct.pack('<I', 7018))

    for name, data in changes.items():
        require(data and old.read(name) != data, f'Missing change to {name}')
        if name.endswith('.js'):
            subprocess.run(['node', '--check'], input=data, check=True)
    return changes


def repack(old, target, changes):
    with ZipFile(target, 'x', compression=ZIP_STORED, allowZip64=False) as out:
        out.comment = old.comment
        for src in old.infolist():
            info = copy.copy(src)
            require(info.compress_type == ZIP_STORED, f'Unexpected compression in {info.filename}')
            pad = (-(out.fp.tell() + 30 + len(info.filename.encode('ascii')))) % 4
            info.extra = struct.pack('<HH', 0xda7a, pad) + bytes(pad) if pad else b''
            out.writestr(info, changes[info.filename] if info.filename in changes else old.read(src))


def verify(old, target, changes):
    fields = ('date_time', 'flag_bits', 'compress_type', 'create_system', 'create_version',
              'extract_version', 'reserved', 'volume', 'internal_attr', 'external_attr', 'comment')
    with ZipFile(target) as new, target.open('rb') as raw:
        require(new.namelist() == old.namelist() and new.comment == old.comment, 'ZIP order changed')
        for info in new.infolist():
            name = info.filename
            src = old.getinfo(name)
            require(all(getattr(src, key) == getattr(info, key) for key in fields), f'Metadata: {name}')
            raw.seek(info.header_offset + 26)
            nlen, xlen = struct.unpack('<HH', raw.read(4))
            require((raw.tell() + nlen + xlen) % 4 == 0, f'Unaligned entry: {name}')
            data = new.read(info)  # Also verifies the CRC.
            require(data == (changes[name] if name in changes else old.read(src)), f'Mismatch: {name}')
        for name in ENTRY:
            html = new.read(WWW + name).decode('utf-8')
            for dep in local_resources(name, html):
                require(WWW + dep in new.namelist(), f'Missing dependency: {dep}')
            for token in ('0.7.18', 'data-stats="android"', 'data-relay="same-origin"',
                          'ij-notices.js', 'ij-update.js', '/themes/velvet.js'):
                require(token in html, f'Missing {token} in {name}')


def main(previous, web, target):
    with previous.open('rb') as base:
        require(hashlib.sha256(base.read()).hexdigest() == PREVIOUS, 'Unexpected 7017 APK')
        with ZipFile(base) as old:
            require(len(old.infolist()) == len(set(old.namelist())) == 221, 'Unexpected APK entries')
            changes = replacements(old, web)
            repack(old, target, changes)
            verify(old, target, changes)
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    require(digest == EXPECTED, f'Byte mismatch against the reviewed candidate. SHA-256 {digest}')
    print('7018 direct input matches all 221 entries and the expected digest', digest)


if __name__ == '__main__':
    if len(sys.argv) != 4:
        raise SystemExit('Use python3 -I build_0718.py published-7017.apk iron-joker/ new-7018.apk')
    main(*map(Path, sys.argv[1:]))
