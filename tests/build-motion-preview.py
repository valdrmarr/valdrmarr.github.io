"""Build the offline motion playtest from the checked-out client, without editing it."""
import argparse
import base64
import json
import posixpath
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'iron-joker'
FILES = [
    'themes/velvet/grain.png', *[f'themes/velvet/{theme}.webp' for theme in ('club','fan','flight','trick')],
    'Lora.ttf', 'Nunito.ttf', 'mountain.svg', 'master.webp', 'lodge.webp', 'flags.webp',
    'themes/Oswald.ttf', 'themes/noise.svg', 'game/art/ballpoint.svg',
    'game/art/reactions/crown.svg', 'game/audio/card-play.mp3', 'game/audio/joker-hit.mp3', 'game/audio/card-foley.wav',
    *[f'faces/{i}.jpg' for i in range(19)],
    *[f'themes/{name}.webp' for name in 'case hands joker ks qh as engraved foil'.split()],
    *[f'themes/{theme}-{size}.webp' for theme in ('club','fan','flight','trick') for size in ('still','thumb')],
    *[f'game/fonts/{font}-{charset}-wght-normal.woff2' for font in ('inter','cormorant-garamond')
      for charset in ('cyrillic','latin')],
    'game/art/bot-portraits.webp', 'game/art/classic-courts.webp',
    *[p.relative_to(ROOT).as_posix() for p in sorted((ROOT/'game/art/decks').iterdir())
      if p.suffix in ('.svg', '.webp')],
    *[f'game/art/round-{i}.webp' for i in range(1,6)],
    *[f'game/art/seat-{i}.webp' for i in range(4)],
]
LICENSES = ['Lora-OFL.txt', 'Nunito-OFL.txt', 'themes/Oswald-OFL.txt',
            'game/fonts/OFL-inter.txt', 'game/fonts/OFL-cormorant-garamond.txt',
            'flag-icons-LICENSE.txt', 'AB-notice.txt', 'game/art/decks/CREDITS.txt']
MIME = {'png':'image/png','ttf':'font/ttf','woff2':'font/woff2','svg':'image/svg+xml','webp':'image/webp',
        'jpg':'image/jpeg','mp3':'audio/mpeg','wav':'audio/wav'}
OMIT = {'music.js', 'progress.js', 'account.js', 'transport.js', 'game/server-rooms.js',
        'game/watch.js', 'game/rooms-ui.js', 'game/reactions.js'}


def read(name):
    return (ROOT / name).read_text(encoding='utf-8')


VERSION = re.search(r'<meta name="application-version" content="([0-9.]+)">', read('game/index.html'))[1]


def relative(source, url):
    path = url.split('?')[0]
    return (path.removeprefix('/iron-joker/') if path.startswith('/iron-joker/') else
            posixpath.normpath(posixpath.join(posixpath.dirname(source), path)))


def styles(path):
    def asset(match):
        if 'data:' in match[2] or match[2].startswith('#'):
            return match[0]
        key = relative(path, match[2])
        if key not in FILES:
            raise ValueError(f'Unbundled style asset: {key}')
        return 'url("@@' + key + '@@")'
    text = read(path)
    if path == 'decks.css':
        text = re.sub(r'@import url\("([^"]+)"\);', '', text)
        return styles('game/cards.css') + styles('game/table-options.css') + css_urls(text, asset)
    return css_urls(text, asset)


def css_urls(text, asset):
    return re.sub(r"""url\((['"]?)([^)]+?)\1\)""", asset, text)


def once(source, old, new):
    if source.count(old) != 1:
        raise ValueError(f'Expected one copy of {old!r}')
    return source.replace(old, new)


def script(path, full_deal=False):
    if path in OMIT:
        return ''
    if path == 'pages-storage.js':
        return """
const ClubStore=parent.previewStore, ClubTab=parent.previewTab;
const ClubAccount={schedule(){},saveGame(){},flush(){},attach(){},card:()=>'',active:()=>false,back:()=>false};
const ClubMusic={current:{url:'',trim:0},remember(){},remembered:()=>0,tell(){}};
const previewAsset=path=>parent.previewURLs[path];
"""
    src = read(path)
    if path == 'club-shell.js':
        # The single-file player swaps two same-origin frames rather than
        # navigating. Let the parent provide the cross-document transition.
        src = once(src, 'function depart(target){', 'function depart(target){ if (window.frameElement) return;')
    if path == 'menu.js':
        src = once(src, "mode('С друзьями','Создать стол или войти по коду'", "mode('С друзьями','Онлайн недоступен в демоверсии'")
        src = src.replace('/iron-joker/mountain.svg', '@@mountain.svg@@')
        for key, size in [('id','thumb'),('theme.id','thumb'),('state.theme','still')]:
            src = once(src, "/iron-joker/themes/'+%s+'-%s.webp" % (key,size),
                       """'+previewAsset("themes/"+%s+"-%s.webp")+'""" % (key,size))
        src = once(src, "async function launch(mode){", """async function launch(mode){
 if(mode==='friends'||mode==='resume')return toast('В тестовой версии доступна игра с ботами.');""")
        src = once(src, "location.assign('/iron-joker/game/?club='+mode+(code?'&room='+code:''))", 'parent.showPreview(mode)')
        src = once(src, '+musicRow()+', '+')
        src = re.sub(r"  case 'about':.*?;break;", f"""  case 'about':
   dialog('Горный клуб',lead('Ирон Джокер','Тестовая версия {VERSION}. Доступна партия с ботами. Данные хранятся до закрытия страницы.')+
   btn('close','Готово','plainbtn wide'));break;""", src, flags=re.S)
        src = re.sub(r'const invitation=new URLSearchParams.*?\nelse \{', '{', src, flags=re.S)
        src = re.sub(r'async function inspectSeat\(.*?\n\}', 'async function inspectSeat(){return null}', src, flags=re.S)
    elif path == 'game/engine.js':
        # A WeakMap does not follow the table through postMessage. Carry the
        # preview's seed with the cards so even the blind cut after the trump
        # reveal matches the synchronous game. Leave the actual rules intact.
        src = once(src, 'const randomSources = new WeakMap();', '''function previewRng(s) {
    return () => (s.previewSeed = s.previewSeed * 16807 % 2147483647) / 2147483647;
  }''')
        src = once(src, 'const deck = shuffledDeck(rng);', '''const initial = {previewSeed:18};
    rng = previewRng(initial);
    const deck = shuffledDeck(rng);''')
        src = once(src, 'randomSources.set(state, rng);', 'state.previewSeed = initial.previewSeed;')
        src = src.replace('randomSources.get(state) || Math.random', 'previewRng(state)')
        if 'randomSources' in src:
            raise ValueError('Unexpected source of randomness in the preview')
    elif path == 'game/app.js':
        if not full_deal:
            src = once(src, '  enterGame();\n  runTimeline();', '''  JokerGame.next(state);
  JokerGame.next(state);
  JokerGame.takeTimeline(state);
  enterGame();
  storeGame();
  present();''')
        src = once(src, f'new URL("bot-turn.js?v={VERSION}", script)', 'parent.previewWorker')
        src = re.sub(r'"art/((?:bot-portraits|seat-\d)\.webp)"',r'previewAsset("game/art/\1")', src)
    elif path == 'game/game-bridge.js':
        if not full_deal:
            src = once(src, 'match !== state && state.phase === "lottery"', 'match !== state && state.round === 0 && state.phase === "bid" && state.players[0].bid === null')
        src = once(src, 'new URL(location.href).searchParams', 'new URLSearchParams({club:parent.previewMode})')
        src = once(src, 'location.replace("/iron-joker/");', 'parent.showPreview("menu");')
        src = re.sub(r'      if \(screen\(\) === "game" && !state\?\.online\) \{.*?\n      \}', '', src, flags=re.S)
        src = once(src, '"/iron-joker/faces/" + id.slice(4) + ".jpg"', 'previewAsset("faces/" + id.slice(4) + ".jpg")')
    elif path == 'themes/velvet.js':
        src = once(src, "'/iron-joker/themes/velvet/'+theme+'.webp'", "parent.previewURLs['themes/velvet/'+theme+'.webp']")
    elif path == 'themes/depth.js':
        src = once(src, "'/iron-joker/themes/'+sources[key]+'.webp'", "previewAsset('themes/'+sources[key]+'.webp')")
    elif path == 'game/mode.js':
        src = re.sub(r'\.src = "art/(.*?)";',r'.src = previewAsset("game/art/\1");',src)
    elif path == 'game/avatars.js':
        src = re.sub(r'const url = id => .*?;', 'const url = id => previewAsset("faces/0.jpg");',src)
    elif path == 'game/cards.js':
        src = once(src, 'image.src = src;', 'image.src = previewAsset("game/" + src.split("?")[0]);')
        src = once(src, '''print.style.backgroundImage = 'url("art/decks/' + file + '")';''',
                   '''print.style.backgroundImage = 'url("' + previewAsset("game/art/decks/" + file) + '")';''')
    elif path == 'game/feedback.js':
        src = once(src, 'read("music") === "0" ? 0 : readVolume("music")', '0')
        src = once(src, 'fetch(clip.url)', 'fetch(previewAsset("game/" + clip.url))')
        src = once(src, 'fetch("audio/card-foley.wav")', 'fetch(previewAsset("game/audio/card-foley.wav"))')
    return src


def document(page, full_deal=False):
    doc = read(page)
    if full_deal and page == 'game/index.html':
        doc = once(doc, 'id="fps-enabled" type="checkbox"', 'id="fps-enabled" type="checkbox" checked')
    doc = re.sub(r'<script>.*?</script>|<base [^>]+>|<meta property="og:image"[^>]+>', '', doc, flags=re.S)
    doc = re.sub(r'<link rel="(?!stylesheet)[^>]+>', '', doc)
    doc = re.sub(r'<link rel="stylesheet" href="([^"]+)">', lambda m:
                 '<style>' + styles(relative(page, m[1])) + '</style>', doc)
    doc = re.sub(r'<script [^>]*?src="([^"]+)"></script>', lambda m:
                 '<script>' + script(relative(page, m[1]), full_deal) + '</script>', doc)
    doc = doc.replace('src="art/avatars/flag.svg"', 'src="@@faces/0.jpg@@"')
    return doc.replace('</head>', '''<style>.volume:has(#music-enabled),.mixer-level:has(#music-enabled),
.tableMusic{display:none!important}</style></head>''')


def encode(value):
    return json.dumps(value,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')


def build(destination, full_deal=False):
    resources = {name:[MIME[name.rsplit('.',1)[1]],base64.b64encode((ROOT/name).read_bytes()).decode()]
                 for name in FILES}
    worker = re.sub(r'importScripts\([^;]+;',lambda _:script('game/engine.js'),read('game/bot-turn.js'))
    docs = [document('index.html'), document('game/index.html', full_deal)]
    html = """<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#061c16">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; font-src blob: data:; connect-src blob: data:; worker-src blob: data:; frame-src 'self' about:; form-action 'none'; base-uri 'none'">
<title>Ирон Джокер · Меню и переходы</title>
<style>body{margin:0;background:#061c16}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style>
<iframe id="preview" title="Ирон Джокер" allowfullscreen></iframe>
<script>
'use strict';
function memory(){
 const map=new Map();
 return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k),
 keys:()=>[...map.keys()],get length(){return map.size},key:i=>[...map.keys()][i]??null};
}
window.previewStore=memory();
window.previewTab=memory();
previewStore.setItem('iron-joker.nickname','Игрок');
window.previewURLs={};
let screens;
async function boot(files,worker,docs){
 // WebKit can reject even local blob URLs inside an offline frame. Test
 // an actual image in the child before choosing a source for all assets.
 function url(type,b64){
  const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(b64):Uint8Array.from(atob(b64),s=>s.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes],{type}));
 }
 const sample=url(...files['faces/0.jpg']);
 const useBlobs=await new Promise(resolve=>{
  const img=new (document.getElementById('preview').contentWindow.Image)();
  img.onload=()=>resolve(img.naturalWidth>0);
  img.onerror=()=>resolve(false);
  img.src=sample;
 });
 URL.revokeObjectURL(sample);
 for(const [name,[type,b64]] of Object.entries(files)){
  previewURLs[name]=useBlobs?url(type,b64):'data:'+type+';base64,'+b64;
 }
 window.previewWorker=useBlobs?URL.createObjectURL(new Blob([worker],{type:'text/javascript'})):
  'data:text/javascript;charset=utf-8,'+encodeURIComponent(worker);
 screens=docs.map(html=>html.replace(/@@(.+?)@@/g,(_,name)=>previewURLs[name]));
 showPreview('menu');
}
function showPreview(mode){
 window.previewMode=mode;
 const old=document.getElementById('preview');
 const page=screens[mode==='menu'?0:1];
 if(!old.hasAttribute('srcdoc')){old.srcdoc=page;return}
 // Keep the outgoing screen visible until the incoming document has a
 // layout and its own fonts. Neither the old menu nor the old table can
 // respond to taps once navigation starts.
 const next=old.cloneNode(false);
 old.removeAttribute('id');
 old.inert=true;
 next.style.opacity='0';
 next.style.pointerEvents='none';
 next.srcdoc=page;
 next.addEventListener('load',async()=>{
  const doc=next.contentDocument;
  if(doc?.fonts){
   void doc.body.offsetWidth;
   await Promise.race([doc.fonts.ready,new Promise(resolve=>setTimeout(resolve,300))]);
  }
  const quiet=doc?.documentElement.dataset.motion==='reduced';
  const start={opacity:0};
  if(!quiet)start.transform=mode==='menu'?'scale(1.018)':'scale(.97)';
  next.style.opacity='';
  next.style.pointerEvents='';
  if(next.animate){
   const effect=next.animate([start,{opacity:1,transform:'none'}],
    {duration:quiet?140:280,easing:quiet?'linear':'cubic-bezier(.32,.72,0,1)'});
   await effect.finished.catch(()=>{});
  }
  old.remove();
 },{once:true});
 old.after(next);
}
boot(""" + encode(resources) + "," + encode(worker) + "," + encode(docs) + """);
</script>
<script type="application/json" id="licenses">""" + encode({k:read(k) for k in LICENSES}) + """</script></html>"""
    destination.write_text(html, encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination', type=Path)
    parser.add_argument('--full-deal', action='store_true',
                        help='Play the opening and the full deal with local frame statistics enabled.')
    args = parser.parse_args()
    build(args.destination, args.full_deal)
