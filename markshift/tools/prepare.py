"""Fetch pinned browser assets from npm and OCR language data, without executing npm code."""
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
import urllib.request, json, hashlib, base64, tarfile, shutil, sys
ROOT = Path(__file__).resolve().parents[1]
PACKAGES = [
    ('pdfjs-dist','4.10.38','pdfjs', ['legacy/build/pdf.mjs','legacy/build/pdf.worker.mjs','cmaps/','standard_fonts/']),
    ('mammoth','1.13.0','mammoth',['mammoth.browser.js']),
    ('turndown','7.2.4','turndown',['dist/turndown.js']),
    ('turndown-plugin-gfm','1.0.2','gfm',['dist/turndown-plugin-gfm.js']),
    ('jszip','3.10.1','zip',['dist/jszip.min.js']),
    ('tesseract.js','5.1.1','ocr',['dist/tesseract.min.js','dist/worker.min.js']),
    ('tesseract.js-core','5.0.0','ocr/core',['tesseract-core.wasm.js','tesseract-core-simd.wasm.js','tesseract-core-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js','tesseract-core.wasm','tesseract-core-simd.wasm','tesseract-core-lstm.wasm','tesseract-core-simd-lstm.wasm']),
]

def get(url):
    req=urllib.request.Request(url,headers={'User-Agent':'Markshift-Web/1.0'})
    with urllib.request.urlopen(req,timeout=120) as r: return r.read()

def fetch_package(name,version,target,patterns,work):
    print(f'  {name}@{version}',flush=True)
    meta=json.loads(get(f'https://registry.npmjs.org/{name}/{version}'))
    dist=meta['dist'];url=dist['tarball']
    if not url.startswith('https://registry.npmjs.org/'): raise ValueError(f'Unexpected package URL: {url}')
    data=get(url)
    algorithm,digest=dist['integrity'].split('-',1)
    if base64.b64encode(hashlib.new(algorithm,data).digest()).decode()!=digest: raise ValueError('Package integrity check failed: '+name)
    archive=work/'package.tgz';archive.write_bytes(data); found=set()
    with tarfile.open(archive,'r:gz') as tar:
        for member in tar.getmembers():
            if not member.isfile() or not member.name.startswith('package/'): continue
            rel=member.name[len('package/'):]; path=PurePosixPath(rel)
            if path.is_absolute() or '..' in path.parts: continue
            matches=[p for p in patterns if rel==p or (p.endswith('/') and rel.startswith(p))]
            license_file=len(path.parts)==1 and path.name.lower().startswith(('license','licence','copying','notice'))
            if not matches and not license_file: continue
            found.update(matches)
            if license_file: dest=target/('LICENSE-'+name+'-'+path.name)
            elif name in ('jszip','tesseract.js'): dest=target/path.name
            else: dest=target.joinpath(*path.parts)
            dest.parent.mkdir(parents=True,exist_ok=True)
            with tar.extractfile(member) as f, dest.open('wb') as out: shutil.copyfileobj(f,out)
    # Some core builds embed wasm in JS; separate wasm files are optional.
    missing=[p for p in patterns if p not in found and not (name=='tesseract.js-core' and p.endswith('.wasm'))]
    if missing: raise RuntimeError(f'{name}: missing assets: {missing}')
    return {'name':name,'version':version,'integrity':dist['integrity']}

def main():
    print('Markshift Web | Preparing static files',flush=True)
    with TemporaryDirectory(dir=ROOT.parent) as temp:
        work=Path(temp); vendor=work/'vendor';vendor.mkdir();manifest=[]
        for name,version,dest,patterns in PACKAGES:manifest.append(fetch_package(name,version,vendor/dest,patterns,work))
        lang=vendor/'ocr/lang';lang.mkdir(parents=True)
        language_data=[]
        for code in ('rus','eng'):
            print('  OCR language: '+code,flush=True)
            url=f'https://tessdata.projectnaptha.com/4.0.0_fast/{code}.traineddata.gz';data=get(url)
            if not data.startswith(b'\x1f\x8b'):raise RuntimeError('Invalid language archive: '+code)
            (lang/f'{code}.traineddata.gz').write_bytes(data);language_data.append({'url':url,'sha256':hashlib.sha256(data).hexdigest()})
        (vendor/'ready.json').write_text(json.dumps({'ready':True,'packages':manifest,'language_data':language_data},indent=2),encoding='utf-8')
        dest=ROOT/'vendor';backup=ROOT/'vendor.old'
        if backup.exists():shutil.rmtree(backup)
        if dest.exists():dest.rename(backup)
        try:vendor.rename(dest)
        except Exception:
            if backup.exists():backup.rename(dest)
            raise
        if backup.exists():shutil.rmtree(backup)
    print('\nReady! Upload the entire markshift folder to GitHub Pages.',flush=True)

if __name__=='__main__':
    try:main()
    except Exception as exc:print(f'\nERROR: {exc}',file=sys.stderr);sys.exit(1)
