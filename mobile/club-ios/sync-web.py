#!/usr/bin/env python3
"""Refresh the read-only local game in IronJoker/www from the release public directory."""
import argparse
import os
from pathlib import Path
import shutil
import tempfile

root = Path(__file__).resolve().parent
destination = root / 'IronJoker' / 'www'
server = 'https://iron-joker.youngcarp32.chatgpt.site'
policy = (
    "default-src 'none'; script-src ironclub:; style-src ironclub: 'unsafe-inline'; "
    "font-src ironclub: data:; img-src ironclub: data: blob:; media-src ironclub: blob: data:; "
    "connect-src ironclub: blob: data:; base-uri ironclub:; frame-src 'none'; form-action 'none'"
)
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', type=Path, help='public folder for Iron Joker 0.7.0')
args = parser.parse_args()
source = args.source.resolve(strict=True)
required = ['index.html','game/index.html','game/engine.js','game/server-rooms.js',
            'menu.js','account.js','privacy.html','support.html','mountain.svg']
if any(not (source / f).is_file() for f in required):
    parser.error('Expected a complete 0.7.0 public folder')
if destination.is_symlink() or source == destination or source in destination.parents:
    parser.error('Invalid directory')
if any(p.is_symlink() for p in source.rglob('*')):
    parser.error('Symlinks not supported in public assets')

with tempfile.TemporaryDirectory(dir=root) as staging:
    stage = Path(staging) / 'www'
    shutil.copytree(source,stage,ignore=shutil.ignore_patterns('.*','*.map'))
    for filename in ['index.html', 'game/index.html']:
        file = stage / filename
        html = file.read_text(encoding='utf-8')
        marker = '<meta charset="utf-8">'
        if marker not in html or '/account.js' not in html:
            parser.error('Unexpected HTML in ' + filename)
        html = html.replace(marker,marker+'\n<meta http-equiv="Content-Security-Policy" content="'+policy+'">',1)
        if filename == 'game/index.html':
            if 'data-relay="same-origin"' not in html and f'data-relay="{server}"' not in html:
                parser.error('Unexpected room relay')
            html = html.replace('data-relay="same-origin"',f'data-relay="{server}"')
        else:
            html = html.replace('</head>','<style>#game:is(.landscape,.portrait){width:100vw;height:100dvh}</style>\n</head>',1)
        file.write_text(html,encoding='utf-8')
    old = Path(staging)/'previous'
    if destination.exists():
        os.replace(destination,old)
    try:
        os.replace(stage,destination)
    except Exception:
        if old.exists(): os.replace(old,destination)
        raise
print('Updated IronJoker/www')
