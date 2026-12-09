'use strict';
function build() {
  const fs=require('node:fs');
  const path=require('node:path');
  const vm=require('node:vm');
  const crypto=require('node:crypto');
  const assert=require('node:assert/strict');
  const source=path.resolve(process.argv[2]||'trick-table');
  const target=path.resolve(process.argv[3]||'Joker.html');
  const assets=new Map(),scripts=new Set(),styles=new Set();
  const mediaTypes={webp:'image/webp',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',svg:'image/svg+xml',woff2:'font/woff2',woff:'font/woff',ttf:'font/ttf',otf:'font/otf',mp3:'audio/mpeg',ogg:'audio/ogg',wav:'audio/wav'};
  const read=name=>fs.readFileSync(path.join(source,name),'utf8');
  function relative(url,owner='index.html') {
    const clean=decodeURIComponent(url.split(/[?#]/)[0]);
    assert(clean && !/^([/\\]|[a-z][a-z0-9+.-]*:)/i.test(clean),'External source: '+url);
    const absolute=path.resolve(source,path.dirname(owner),clean);
    assert(absolute.startsWith(source+path.sep),'Path outside project: '+url);
    return path.relative(source,absolute).split(path.sep).join('/');
  }
  function asset(url,owner) {
    if(url.startsWith('data:')||url.startsWith('#'))return url;
    const name=relative(url,owner);
    if(!assets.has(name)){
      const mime=mediaTypes[path.extname(name).slice(1).toLowerCase()];
      assert(mime,'Unknown media type: '+name);
      const bytes=fs.readFileSync(path.join(source,name));assert(bytes.length,'Empty resource: '+name);
      assets.set(name,'data:'+mime+';base64,'+bytes.toString('base64'));
    }
    return assets.get(name);
  }
  function css(name,parents=[]) {
    assert(!parents.includes(name),'CSS import loop: '+name);styles.add(name);
    let code=read(name).replace(/@import\s+(?:url\(\s*)?(["'])([^"']+)\1\s*\)?\s*;/gi,(_m,_q,url)=>css(relative(url,name),[...parents,name]));
    assert(!/@import\s/i.test(code),'Unsupported CSS import: '+name);
    return code.replace(/url\(\s*(?:(["'])(.*?)\1|([^\s)'"(]+))\s*\)/gi,(_m,_q,quoted,plain)=>'url("'+asset(quoted||plain,name)+'")');
  }
  function js(name) {
    scripts.add(name);let code=read(name);
    if(name==='app.js' && code.includes('"art/seat-"')){
      const portraits=Array.from({length:4},(_,i)=>asset('art/seat-'+i+'.webp',name));
      const pattern=/"art\/seat-"\s*\+\s*(\([^"\r\n;]+?\)|[\w.$]+)\s*\+\s*"\.webp(?:\?[^"]*)?"/g;
      code=code.replace(pattern,(_m,expression)=>'embeddedPortraits['+expression+']');
      assert(code.includes('"use strict";'),'Cannot insert portrait data');
      code=code.replace('"use strict";','"use strict";\nconst embeddedPortraits = '+JSON.stringify(portraits)+';');
    }
    code=code.replace(/(["'`])((?:\.\/)?(?:art|fonts|audio)\/[a-z\d_.@\/-]+\.(?:webp|png|jpg|svg|woff2?|ttf|otf|ogg|mp3|wav)(?:\?[^"'`$]*)?)\1/gi,(_m,_q,url)=>JSON.stringify(asset(url,name)));
    new vm.Script(code,{filename:name});
    return '<script>\n'+code.replace(/<\/script/gi,'<\\/script')+'\n</script>';
  }
  const attr=(s,key)=>s.match(new RegExp('(?:^|\\s)'+key+'\\s*=\\s*(["\'])(.*?)\\1','i'))?.[2];
  let html=read('index.html').replace(/<link\b([^>]*?)\/?\s*>/gi,(tag,attrs)=>{
    const rel=attr(attrs,'rel'),href=attr(attrs,'href');
    if(rel==='stylesheet')return '<style>\n'+css(relative(href))+'\n</style>';
    if(rel==='preload' && href)return '';
    if(rel==='icon' && href)return tag.replace(href,asset(href));
    return tag;
  }).replace(/<script\b([^>]*?)>\s*<\/script>/gi,(tag,attrs)=>{
    const src=attr(attrs,'src');
    if(!src)return tag;
    if(/(?:^|\/)peerjs(?:\.min)?\.js(?:\?|$)/i.test(src))return '';
    return js(relative(src));
  }).replace(/<(?:img|source)\b[^>]+\bsrc=(["'])([^"']+)\1[^>]*>/gi,(tag,_q,url)=>tag.replace(url,asset(url)));
  for(const name of ['card-suits.js','engine.js','cards.js','motion.js','back-art.js','feedback.js','mode.js','score-sheet.js','net-game.js','rooms.js','rooms-ui.js','app.js'])assert(scripts.has(name),name);
  assert([...scripts].indexOf('card-suits.js')<[...scripts].indexOf('engine.js'));
  for(const name of ['cards.css','table.css','fonts.css','motion.css','mode.css','score-sheet.css','rooms.css','declarations.css','trump.css'])assert(styles.has(name),name);
  for(const name of ['art/classic-courts.webp','audio/card-foley.wav',...Array.from({length:4},(_,i)=>'art/seat-'+i+'.webp')])assert(assets.has(name),name);
  assert(!/<script\b[^>]+\bsrc=|<link\b[^>]*\brel="stylesheet"|["'`](?:\.\/)?(?:art|fonts|audio)\//i.test(html),'Unresolved resource in standalone HTML');
  assert(html.includes('Ирон Джокер') && html.includes('Продолжить игру'),'Missing release UI');
  const friends=html.match(/<a\b[^>]*\bid="friends-open"[^>]*>/i);
  assert(friends && attr(friends[0],'href').replaceAll('&amp;','&')==='https://valdrmarr.github.io/trick-table/?v=0.4.3&friends=1','Incorrect external friends button');
  function notices(pattern,match,id) {
    const dirs=new Set([...assets.keys()].filter(name=>pattern.test(name)).map(name=>path.posix.dirname(name)));
    const files=[...dirs].sort().flatMap(dir=>fs.readdirSync(path.join(source,dir),{withFileTypes:true}).filter(e=>e.isFile() && match.test(e.name)).map(e=>path.posix.join(dir,e.name)).sort());
    if(!files.length && id === 'audio-credits') {
      assert(html.includes('Kenney, Casino Audio and Impact Sounds, CC0 1.0'),'Missing embedded audio credit');
      return;
    }
    assert(files.length,'Required notices missing for '+id);
    const body=files.map(name=>'--- '+name+' ---\n'+read(name)).join('\n\n').replace(/<\/script/gi,'<\\/script');
    html=html.replace('</body>',()=>'<script type="text/plain" id="'+id+'">\n'+body+'\n</script>\n</body>');
  }
  notices(/\.(?:woff2?|[to]tf)$/i,/(?:OFL|licen[cs]e|COPYING|NOTICE)/i,'font-licenses');
  notices(/\.(?:mp3|ogg|wav)$/i,/(?=.*(?:credits?|attribution|source|licen[cs]e|notice|readme)).*\.(md|txt)$/i,'audio-credits');
  fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,html);
  const bytes=fs.readFileSync(target);
  console.log(JSON.stringify({file:target,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),scripts:scripts.size,styles:styles.size,media:assets.size}));
}
build();
