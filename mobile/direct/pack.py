#!/usr/bin/env python3
"""Build a self-contained assets/www for the signed 0.7.x direct Android shell.

The pinned public 0.7.9 APK supplies only its asset list and three direct-only
files. The rest always comes from the requested iron-joker/ working tree.
No signing, network access, or changes to the source directory.
"""
import argparse
import hashlib
from pathlib import Path, PurePosixPath
import re
from tempfile import TemporaryDirectory
from urllib.parse import urljoin, urlsplit
from zipfile import ZipFile

APK79 = '88b7880dd8ac836551546b5b8e36b4815527d3e032c5d5bc1e2084260587af0a'
PREFIX = 'assets/www/'
ENTRY = ('index.html', 'game/index.html')
# The direct app uses same-origin authenticated requests, local account slots,
# and parked room credentials. Do not copy the Pages-only account adapter.
NATIVE = {'ij-native.js', 'privacy.html', 'account.js'}
PAGES_ADAPTERS = {
    'account.js': '72db855095b257ddfd2bbf68e71076dde2cef40fb6d0d21e8619eeb084bc768f',
    'club-privacy.html': 'e7fc0b93170901e4d056b46698cd3d24e63b6c3d10801beb7fd176629f51abfa',
}
ORIGIN = 'https://iron-joker.youngcarp32.chatgpt.site'
INVITE = 'https://valdrmarr.github.io/iron-joker/game/'
OLD_ORIENTATION_LISTENER = """  document.addEventListener('click', event => {
    if (event.target.closest('[data-a^="orient:"]')) setTimeout(applySavedOrientation, 0);
  });
"""


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def source_bytes(root, name):
    path = (root / name).resolve()
    require(path.is_relative_to(root) and path.is_file(), f'Missing or unsafe asset {name}')
    return path.read_bytes()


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
    elif name == 'game/server-rooms.js':
        text = once(text, f'script?.dataset.invite || "{INVITE}"',
                    f'script?.dataset.invite || "{ORIGIN}/game/"')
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


def build(source, apk, output, include=(), reference=False):
    source, output = source.resolve(), output.resolve()
    require(not output.is_relative_to(source) and not source.is_relative_to(output),
            'Source and output must not overlap')
    require(not output.exists() or (output.is_dir() and not any(output.iterdir())),
            f'Choose an empty output directory: {output}')
    require(hashlib.sha256(apk.read_bytes()).hexdigest() == APK79, 'Expected the original direct 0.7.9 APK')
    for name, digest in PAGES_ADAPTERS.items():
        require(hashlib.sha256(source_bytes(source, name)).hexdigest() == digest,
                f'Pages {name} has changed; review its native counterpart before packaging')
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(apk) as archive, TemporaryDirectory(dir=output.parent) as temp:
        dest = Path(temp)
        original = {key[len(PREFIX):] for key in archive.namelist() if key.startswith(PREFIX)}
        names = original.union(include)
        entries = {}
        for name in ENTRY:
            page = direct_text(name, source_bytes(source, name).decode())
            entries[name] = page.encode()
            names.update(local_resources(name, page))
        shared_screen = 'src="/game/orientation.js' in entries['index.html'].decode()
        if shared_screen:
            require(b'ClubScreen?.choose(state.orient,false)' in source_bytes(source, 'menu.js'),
                    'Verify that the lobby calls the native orientation handler')
        require('pages-storage.js' not in names, 'The direct build must not load Pages storage')
        if reference:
            require(names == original, f'Different reference file list: {names ^ original}')
        changed = []
        for name in sorted(names):
            path = PurePosixPath(name)
            require(not path.is_absolute() and '..' not in path.parts and str(path) == name,
                    f'Invalid asset path: {name}')
            if name in NATIVE:
                data = archive.read(PREFIX + name)
                if name == 'ij-native.js' and shared_screen:
                    # The new menu calls TableOrientation synchronously. Keep the
                    # initial port handshake, without sending every tap twice.
                    data = once(data.decode(), OLD_ORIENTATION_LISTENER, '').encode()
            elif name in entries:
                data = entries[name]
            else:
                data = source_bytes(source, name)
                if path.suffix in {'.css', '.js', '.html'}:
                    data = direct_text(name, data.decode()).encode()
            if name not in original or archive.read(PREFIX + name) != data:
                changed.append(name)
            target = dest / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        require(not reference or not changed, f'Not byte-identical to direct 0.7.9: {changed}')
        dest.replace(output)
    print(f'{len(names)} files in {output}, {len(changed)} changed from direct 0.7.9')
    if changed:
        print(', '.join(changed))


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--source', required=True, type=Path, help='Current production iron-joker directory')
    cli.add_argument('--apk', required=True, type=Path, help='Official Iron-Joker-0.7.9-direct.apk')
    cli.add_argument('--output', required=True, type=Path, help='Empty destination for assets/www')
    cli.add_argument('--include', action='append', default=[], help='Additional source asset relative path')
    cli.add_argument('--reference', action='store_true', help='Require exact 0.7.9 reproduction from dd9718a')
    args = cli.parse_args()
    build(args.source, args.apk, args.output, args.include, args.reference)
