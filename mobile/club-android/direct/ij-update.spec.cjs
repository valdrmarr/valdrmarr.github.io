// Android's local release check UI. No external requests. Usage:
// node ij-update.spec.cjs /path/to/unpacked/assets/www [/path/to/ij-update.js]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
// Browser-independent smoke test. Supply the original signed 7022 APK.
// node ij-update.spec.cjs --logic /path/to/Iron-Joker-0.7.22-direct.apk
// Offline source-only preflight. The release check still requires the signed APK.
function priorUpdater(base,sourceOnly) {
  if(sourceOnly) {
    const prior=fs.readFileSync(base,'utf8').replace(/\r\n/g,'\n');
    const digest=require('node:crypto').createHash('sha256').update(prior).digest('hex');
    assert.equal(digest,'e118c32941080ac82320346ac3900496f2b13dd4aa166f481a45d32813cc3886',
      'Supply the original 7022 ij-update.js');
    return prior;
  }
  const {execFileSync} = require('node:child_process');
  const extract = [
    'from pathlib import Path',
    'from zipfile import ZipFile',
    'import sys, hashlib',
    'with Path(sys.argv[1]).open("rb") as f:',
    '    if hashlib.file_digest(f,"sha256").hexdigest()!="82eb0af73f7d0899c82466ac91e5734efc8cc9f6a9a3f3a118389aa2a43e8a4f":',
    '        raise ValueError("Unexpected 7022 APK")',
    '    with ZipFile(f) as z: sys.stdout.buffer.write(z.read("assets/www/ij-update.js"))'
  ].join('\n');
  return execFileSync(process.env.PYTHON || (process.platform==='win32'?'python.exe':'python3'),
    ['-I','-B','-X','utf8','-c',extract,path.resolve(base)], {encoding:'utf8'});
}
function checkMigration(base,sourceOnly) {
  const vm = require('node:vm');
  const old = priorUpdater(base,sourceOnly);
  const next = fs.readFileSync(path.join(__dirname,'ij-update.js'),'utf8');
  const data = new Map();
  const storage = {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  function ui(source) {
    let button,dialog,settings=false,requests=0;
    const events={};
    function node(tag){
      return {tag,children:[],classList:{toggle(){}},setAttribute(){},
        addEventListener(k,f){this['on'+k]=f;},
        append(n){this.children.push(n);if(n.tag==='dialog')dialog=n;},
        prepend(n){button=n;},closest(){return this;},showModal(){this.open=true;},
        remove(){if(this===button)button=undefined;},
        close(){this.open=false;this.onclose?.();}
      };
    }
    const tools=node('div'), section=node('section');
    const document={createElement:node,body:node('body'),addEventListener(){},
      querySelector(sel){
        if(sel==='#app #ij-download')return button;
        if(sel==='#app .lobby .homeTools')return settings?null:tools;
        if(sel==='#app .v-settings .settings section')return settings?section:null;
        throw Error('Unexpected query '+sel);
      }
    };
    const env={document,localStorage:storage,location:{origin:'https://localhost'},
      addEventListener(k,f){events[k]=f;},setTimeout(){return 1;},clearTimeout(){}};
    env.window=env;
    vm.runInNewContext(source,env,{timeout:500});
    const send=(data,ports=[])=>events.message({data,ports,origin:env.location.origin});
    const channel={postMessage(value){if(value==='check')requests++;}};
    send('ij-update-port',[channel]);
    env.IJDirect.paint();
    return {
      send,
      label:()=>button?.textContent,
      showSettings(){settings=true;button=undefined;env.IJDirect.paint();},
      check(response,expectedStatus,hasUpdate) {
        const count=requests;
        button.onclick();
        assert.equal(requests,count+1,'One manual check requested');
        channel.onmessage({data:response});
        assert.equal(dialog.children.find(x=>x.tag==='strong').textContent,expectedStatus);
        assert.equal(dialog.children.find(x=>x.tag==='a').hidden,!hasUpdate);
        dialog.close();
      }
    };
  }
  const prior=ui(old);
  assert.equal(prior.label(),undefined);
  prior.send('ij-direct:7022:7023:0.7.23');
  assert.equal(prior.label(),'Обновить');
  prior.check('ij-direct:7022:7023:0.7.23','Доступна версия 0.7.23',true);
  assert.ok(data.has('ij.direct.newer.7022'));
  const current=ui(next);
  assert.equal(current.label(),undefined,'Old cached update is invisible');
  for(const message of ['ij-direct:7022:7023:0.7.23','ij-direct:7023:7022:0.7.22','ij-direct:7023:7023:0.7.23']){
    current.send(message);
    assert.equal(current.label(),undefined);
  }
  current.showSettings();
  assert.equal(current.label(),'Проверить обновления');
  current.check('ij-direct:7023:7023:0.7.23','Установлена последняя версия',false);
  current.check('ij-direct:7023:7024:0.7.24','Доступна версия 0.7.24',true);
  assert.equal(current.label(),'Обновить до 0.7.24');
  current.check('ij-direct:7023:7023:0.7.23','Установлена последняя версия',false);
  assert.equal(current.label(),'Проверить обновления');
  assert.ok(!data.has('ij.direct.newer.7023'));
  console.log(sourceOnly?'SOURCE ONLY':'SIGNED BASE', 'PASS 7022 to 7023 update button, stale cache isolation and manual checks');
}
if (['--logic','--logic-source'].includes(process.argv[2])) {
  const sourceOnly=process.argv[2]==='--logic-source';
  if (!process.argv[3]) throw Error(sourceOnly?'Supply 7022 ij-update.js':'Supply the signed 7022 base APK');
  checkMigration(process.argv[3],sourceOnly);
  return;
}
const {chromium} = require('playwright');

if (!process.argv[2]) throw new Error('Expected a path to the extracted APK assets/www');
const www = path.resolve(process.argv[2]);
const js = path.resolve(process.argv[3] || path.join(__dirname,'ij-update.js'));
const current = 'ij-direct:7023:7023:0.7.23';
const previous = 'ij-direct:7023:7022:0.7.22';
const newer = 'ij-direct:7023:7024:0.7.24';
const key = 'ij.direct.newer.7023';
const ttl = 24 * 60 * 60 * 1000;
const link = 'https://github.com/valdrmarr/valdrmarr.github.io/releases/download/android-latest/Iron-Joker.apk';
const host = 'https://ij.local';
const errors = [];

async function run(browser, width, height, theme) {
  const p = await browser.newPage({viewport:{width,height}, hasTouch:true, isMobile:true,
    serviceWorkers:'block', locale:'ru-RU', reducedMotion:'reduce'});
  p.setDefaultTimeout(5000);
  p.on('pageerror', e => errors.push(e.message));
  await p.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin!==host || route.request().method()!=='GET') return route.abort();
    const name = url.pathname==='/' ? 'index.html' : url.pathname.slice(1);
    const local = path.resolve(www,name);
    if (!local.startsWith(www + path.sep)) return route.abort();
    const file = name==='ij-update.js' ? js : local;
    return fs.statSync(file,{throwIfNoEntry:false})?.isFile() ?
      route.fulfill({path:file}) : route.fulfill({status:404});
  });
  await p.routeWebSocket('**/*', ws=>ws.close());
  await p.addInitScript(theme=>{
    localStorage.setItem('iron-joker.nickname','Влад');
    localStorage.setItem('iron-joker.club-settings',JSON.stringify({theme}));
    // The prior app saw the release before it was installed.
    localStorage.setItem('ij.direct.newer.7022', JSON.stringify({message:'ij-direct:7022:7023:0.7.23', time:Date.now()}));
  },theme);
  const button = p.locator('#app #ij-download');
  const lobby = p.locator('#app .lobby.'+theme);
  const dialog = p.locator('#ij-version[open]');
  const status = dialog.locator('strong');
  const send = (data, origin = '') => p.evaluate(({data,origin})=>
    window.dispatchEvent(new MessageEvent('message',{data,origin})), {data,origin});
  const home = async visible => {
    await lobby.waitFor();
    assert.equal(await button.count(),visible ? 1 : 0);
    assert.equal(await p.locator('#app .lobby header.has-update').count(),visible ? 1 : 0);
    if (visible) await verify('Обновить');
    if (!visible) assert.equal(await p.locator('#app .lobby .homeName').isVisible(),true);
  };
  const verify = async label => {
    await button.waitFor();
    assert.equal(await button.textContent(),label);
    assert.equal(await button.getAttribute('aria-label'),label);
    assert.equal(await button.evaluate(el=>{
      const {x,y,width:w,height:h} = el.getBoundingClientRect();
      return w>=44 && h>=44 && x>=0 && y>=0 && x+w<=innerWidth && y+h<=innerHeight &&
        document.elementFromPoint(x+w/2,y+h/2)===el;
    }),true,'tap target '+width+'x'+height);
  };
  const settings = async () => {
    await p.locator('#app [data-a="go:settings"]').first().click();
    await p.locator('#app .v-settings').waitFor();
    await p.waitForFunction(()=>!document.querySelector('.outgoing'));
  };
  const back = async () => {
    assert(await p.evaluate(()=>window.ironJokerBack()));
    await dialog.waitFor({state:'hidden'});
    await p.waitForFunction(()=>!document.querySelector('.outgoing'));
  };
  const ok = async () => {
    await status.getByText('Установлена последняя версия').waitFor();
    assert(!await dialog.locator('a').isVisible());
    assert(!await dialog.getByText('Повторить проверку').isVisible());
    await dialog.getByText('Закрыть').click();
  };
  const attach = reply=>p.evaluate(reply=>{
    window.reply=reply;
    const c=new MessageChannel();
    window.requests=0;
    c.port1.onmessage=({data})=>{
      if(data==='check'){
        window.requests++;
        c.port1.postMessage(window.reply);
      }
    };
    window.dispatchEvent(new MessageEvent('message',{data:'ij-update-port', ports:[c.port2]}));
    window.stub=c;
  },reply);
  await p.goto(host+'/');
  await home(false);
  for (const data of [current, previous, 'ij-direct:7022:7024:0.7.24',
    'ij-direct:7023:2147483648:0.7.24','ij-direct:7023:7024:https://foo.local/','error']) {
    await send(data);
    await home(false);
  }
  await send(newer,'https://foreign.local');
  await home(false);
  await settings();
  await verify('Проверить обновления');
  await button.click();
  await attach(current);
  await ok();
  await back();
  await home(false);
  await send(newer);
  await home(true);
  await p.evaluate(reply=>{window.reply=reply; window.stub.port1.postMessage('ij-update-probe')}, newer);
  await button.click();
  await status.getByText('Доступна версия 0.7.24').waitFor();
  assert.equal(await dialog.locator('a').getAttribute('href'),link);
  await back();
  await settings();
  await verify('Обновить до 0.7.24');
  await p.evaluate(()=>window.reply='error');
  await button.click();
  await status.getByText('Не удалось проверить версию').waitFor();
  assert.equal(await dialog.locator('a').getAttribute('href'),link);
  await p.evaluate(reply=>window.reply=reply,current);
  await dialog.getByText('Повторить проверку').click();
  await ok();
  await verify('Проверить обновления');
  assert.equal(await p.evaluate(()=>window.requests),4);
  await back();
  await home(false);
  await send(newer);
  await home(true);
  await send(current);
  await home(false);
  assert.equal(await p.evaluate(key=>localStorage.getItem(key),key),null);
  if (width===360) {
    await send(newer);
    await p.reload();
    await home(true);
    await p.evaluate(({key,ttl})=>{
      const saved=JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key,JSON.stringify({...saved,time:Date.now()-ttl+1700}));
    },{key,ttl});
    await p.reload();
    await home(true);
    await button.waitFor({state:'detached'});
    await home(false);
    assert.equal(await p.evaluate(key=>localStorage.getItem(key),key),null);
    for(const age of [ttl+1, -ttl]){
      await p.evaluate(({key,message,age})=>localStorage.setItem(key,JSON.stringify({message,time:Date.now()-age})),{key,message:newer,age});
      await p.reload();
      await home(false);
    }
    await send(newer);
    await home(true);
    await p.evaluate(ttl=>{
      const future=Date.now()+ttl+1;
      Date.now=()=>future;
      window.dispatchEvent(new Event('ij-resume'));
    },ttl);
    await home(false);
  }
  await p.close();
  console.log('PASS',width,height,theme);
}

(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROMIUM||chromium.executablePath(),
    args:['--disable-webgl','--disable-background-networking']});
  try {
    for(const args of [[360,800,'club'],[844,390,'fan'],[320,568,'trick'],[412,915,'flight'],[640,320,'club']])
      await run(b,...args);
    assert.deepEqual(errors,[]);
    console.log('PASS Android 7023 update visibility, expiry, cached planes, retry, dialog, installed-version migration');
  } finally {await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
