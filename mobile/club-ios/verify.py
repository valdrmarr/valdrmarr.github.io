#!/usr/bin/env python3
"""Check the self-contained iOS project with Python 3, without signing or network access."""
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree
import json
import plistlib
import re
import struct
import subprocess
import sys

base = Path(__file__).resolve().parent
app = base / 'IronJoker'
web = app / 'www'
project = base / 'IronJoker.xcodeproj'
server = 'https://iron-joker.youngcarp32.chatgpt.site'
info = plistlib.loads((app / 'Info.plist').read_bytes())
privacy = plistlib.loads((app / 'PrivacyInfo.xcprivacy').read_bytes())
assert not privacy['NSPrivacyTracking'] and len(privacy['NSPrivacyCollectedDataTypes']) == 4
assert not any(k.endswith('UsageDescription') or k == 'NSAppTransportSecurity' for k in info)
assert info['CFBundleURLTypes'][0]['CFBundleURLSchemes'] == ['ironjoker']
assert len(info['UISupportedInterfaceOrientations']) == 3
if sys.platform == 'darwin':
    for file in [app / 'Info.plist', app / 'PrivacyInfo.xcprivacy', project / 'project.pbxproj']:
        subprocess.run(['plutil','-lint',str(file)],check=True)

pbx = (project / 'project.pbxproj').read_text(encoding='utf-8')
tokens = iter(re.findall(r'"(?:[^"\\]|\\.)*"|[\w.]+|[{}()=;,]',pbx.split('\n',1)[1]))
def read(value):
    if value == '{':
        obj = {}
        for key in tokens:
            if key == '}': return obj
            assert key not in obj and next(tokens) == '=', key
            obj[key] = read(next(tokens))
            assert next(tokens) == ';', key
    elif value == '(':
        array = []
        for item in tokens:
            if item == ')': return array
            array.append(read(item))
            assert next(tokens) == ','
    else:
        return json.loads(value) if value.startswith('"') else value
    raise ValueError('Unterminated block')
document = read(next(tokens))
assert next(tokens,None) is None
objects = document['objects']
assert set(re.findall(r'\b[A-F0-9]{24}\b',pbx)) == set(objects)
proj = objects[document['rootObject']]
target_id, = proj['targets']
target = objects[target_id]
assert target['productType'] == 'com.apple.product-type.application'
cfgs = objects[target['buildConfigurationList']]['buildConfigurations']
for cfg in cfgs:
    settings = objects[cfg]['buildSettings']
    assert settings['MARKETING_VERSION'] == '0.7.0'
    assert settings['PRODUCT_BUNDLE_IDENTIFIER'] == 'io.github.valdrmarr.ironjoker'
    assert (base/settings['INFOPLIST_FILE']).exists()
    assert settings['ASSETCATALOG_COMPILER_APPICON_NAME'] == 'AppIcon'
scheme = ElementTree.parse(project / 'xcshareddata/xcschemes/IronJoker.xcscheme')
assert {e.attrib['BlueprintIdentifier'] for e in scheme.iter('BuildableReference')} == {target_id}
files = {}
for pid in target['buildPhases']:
    phase = objects[pid]
    files[phase['isa']] = {objects[objects[i]['fileRef']]['path'] for i in phase['files']}
assert files['PBXSourcesBuildPhase'] == {p.name for p in app.glob('*.swift')}
assert files['PBXResourcesBuildPhase'] == {'www','Native.js','PrivacyInfo.xcprivacy','Assets.xcassets'}
for group in files.values():
    for name in group: assert (app/name).exists(), name
assets = app/'Assets.xcassets'
for contents in assets.rglob('Contents.json'):
    data = json.loads(contents.read_text(encoding='utf-8'))
    for image in data.get('images', []):
        assert (contents.parent/image['filename']).exists()
logo = (assets/'AppIcon.appiconset/AppIcon.png').read_bytes()
assert struct.unpack('>II',logo[16:24]) == (1024,1024) and logo[25] == 2

class Links(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.base = 'https://app.invalid/'+str(path.relative_to(web))
        self.feed(path.read_text(encoding='utf-8'))
    def handle_starttag(self,tag,attrs):
        pairs = dict(attrs)
        if tag=='base':
            self.base = urljoin(self.base,pairs['href'])
        elif tag in ('link','script','img','a'):
            check(self.base,pairs.get('href') or pairs.get('src') or '')

def check(origin,ref):
    if ref.startswith(('#','%23')) or not ref: return
    url = urlsplit(urljoin(origin,ref))
    if url.netloc != 'app.invalid': return
    path = web / url.path.lstrip('/')
    if path.is_dir(): path = path / 'index.html'
    assert path.is_file(), (origin,ref)

for doc in web.rglob('*.html'):
    Links(doc)
for css in web.rglob('*.css'):
    for path in re.findall(r'url\(\s*["\x27]?([^"\x27)]+)',css.read_text(encoding='utf-8')):
        check('https://app.invalid/'+str(css.relative_to(web)), path)
for path in re.findall(r"url:'([^']+)'",(web/'music.js').read_text(encoding='utf-8')):
    check('https://app.invalid/',path)
for name in ['index.html','game/index.html']:
    html = (web/name).read_text(encoding='utf-8')
    assert '/account.js' in html and 'Content-Security-Policy' in html
assert 'data-relay="'+server+'"' in html
for path in [app/'Native.js',app/'Club.swift',web/'game/server-rooms.js']:
    assert server in path.read_text(encoding='utf-8')
assert not any(p.is_symlink() for p in web.rglob('*'))
print('PASS: project, scheme, plists, icon, all direct asset references and relay')
print(len(objects),'Xcode objects,',sum(p.is_file() for p in web.rglob('*')),'bundled web resources')
