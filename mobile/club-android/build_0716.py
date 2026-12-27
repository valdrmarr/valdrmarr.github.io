#!/usr/bin/env python3
"""Reproduce the reviewed Iron Joker 7016 direct input before signing.

Inputs: the published 7015 APK, the matching web tree, and a new output path.
This script has no network or key access. All input and output digests are pinned.
"""
import copy
import hashlib
import re
import struct
import subprocess
import sys
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from zipfile import ZIP_STORED, ZipFile, ZipInfo

ENTRY = ('index.html', 'game/index.html')
ORIGIN = 'https://iron-joker.youngcarp32.chatgpt.site'
INVITE = 'https://valdrmarr.github.io/iron-joker/game/'
PREVIOUS = 'f825f583a2ac65c5b844d0ad16750ed90a6c85550a059cc08aac5576b836f61b'
EXPECTED = '5b0f0439a0c4ecf816aa0f57663281a8e6cd47a5d4762370c5a7eb2e96169710'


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


def transform(n,s):
    t=direct_text(n,s)
    if n in ['index.html','game/index.html']:
        t=t.replace('<script src="/ij-native.js"></script>','<script src="/ij-native.js"></script>\n<script src="/ij-update.js"></script>\n<script src="/ij-notices.js"></script>').replace('data-stats="web"','data-stats="android"')
        t=re.sub(r'(/(?:account|progress)\.js\?v=)0\.7\.1[56]',r'\g<1>0.7.9',t)
        t=t.replace('rooms-ui.js?v=0.7.11-wire2.2','rooms-ui.js?v=0.7.16')
        if n=='index.html':
            t=t.replace('</head>','<link rel="stylesheet" href="/ij-update.css">\n<link rel="stylesheet" href="/ij-notices.css">\n</head>')
    if n=='menu.js':
        t=t.replace("  for(const k of localStorage.keys()){","  for(let i=0;i<localStorage.length;i++){\n   const k=localStorage.key(i);")
        t=t.replace(' game.dataset.page=view;\n updateRail();\n}', ' game.dataset.page=view;\n updateRail();\n window.IJDirect.paint();\n window.IJNotices.paint();\n}')
        assert t.count('window.IJDirect.paint()')==1 and 'localStorage.keys(' not in t
    assert 'ClubStore' not in t and 'ClubTab' not in t
    return t.encode()


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) != 4:
        raise SystemExit('Use python3 build_0716.py published-7015.apk iron-joker/ new-7016.apk')
    previous, web, target = map(Path, sys.argv[1:])
    require(hashlib.sha256(previous.read_bytes()).hexdigest() == PREVIOUS, 'Unexpected 7015 APK')
    old = ZipFile(previous)
    assert old.testzip() is None and len(old.infolist()) == 214
    www = 'assets/www/'
    updates={}
    for n in ['index.html','game/index.html','menu.js','club-shell.js','themes/depth.js','themes/velvet.css','themes/velvet.js',
              'game/app.js','game/controls-fit.css','game/declarations.css','game/hand-fit.css','game/landscape-table.css','game/portrait-fit.css','game/trump.css']:
        updates[www+n]=transform(n,(web/n).read_text(encoding="utf8"))
    for n in ['grain.png','club.webp','fan.webp','trick.webp','flight.webp']:
        n='themes/velvet/'+n
        updates[www+n]=(web/n).read_bytes()
    for n in ['ij-update.js','ij-notices.js','privacy.html']:
        n=www+n
        updates[n]=old.read(n).replace(b'7015',b'7016').replace(b'0.7.15',b'0.7.16')
        assert old.read(n)!=updates[n]
    for n,b in updates.items():
        if n.endswith('.js'):subprocess.run(['node','--check'],input=b,check=True)
    a='AndroidManifest.xml'
    m=old.read(a)
    def vers(num):
        return m.replace('0.7.15'.encode('utf-16le'),('0.7.'+str(num)).encode('utf-16le')).replace(struct.pack('<I',7015),struct.pack('<I',7000+num))
    assert m.count(struct.pack('<I',7015))==m.count('0.7.15'.encode('utf-16le'))==1
    updates[a]=vers(16)
    names=old.namelist()+sorted(set(updates)-set(old.namelist()))
    assert len(names)==len(set(names))==221
    with ZipFile(target,'x',compression=ZIP_STORED) as out:
        for n in names:
            i=copy.copy(old.getinfo(n)) if n in old.namelist() else ZipInfo(n,(2026,12,28,0,0,0))
            assert i.compress_type==0
            pad=(-(out.fp.tell()+30+len(n.encode())))%4
            i.extra=struct.pack('<HH',0xda7a,pad)+b'\0'*pad if pad else b''
            out.writestr(i,updates[n] if n in updates else old.read(n))
    with ZipFile(target) as u:
        assert u.testzip() is None and u.namelist()==names
        for n in names:
            assert u.read(n)==(updates[n] if n in updates else old.read(n))
        for n in ['index.html','game/index.html']:
            html=u.read(www+n).decode()
            for dep in local_resources(n,html):assert www+dep in names,dep
            assert all(t in html for t in ('0.7.16','data-stats="android"','data-relay="same-origin"','ij-notices.js','ij-update.js','/themes/velvet.js'))

    old.close()
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    require(digest == EXPECTED, 'Byte mismatch against the reviewed candidate')
    print('7016 direct input matches all 221 entries and the expected digest', digest)
