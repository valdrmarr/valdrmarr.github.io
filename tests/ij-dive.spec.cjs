// CHROMIUM=/path/to/chrome [IJ_DIRECT_ROOT=/path/to/assets/www] node --test tests/ij-dive.spec.cjs
const {before,after,test}=require('node:test');
const assert=require('node:assert/strict');
const {existsSync,statSync}=require('node:fs');
const {resolve,sep}=require('node:path');
const {chromium}=require('playwright');

const direct=process.env.IJ_DIRECT_ROOT;
const root=resolve(direct || resolve(__dirname,'../iron-joker'));
const prefix=direct ? '/' : '/iron-joker/';
const origin='https://club.test';
const url=origin+prefix;
let browser;
before(async()=>{
  const executablePath=process.env.CHROMIUM||[chromium.executablePath(),
    '/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
  browser=await chromium.launch({executablePath,args:['--disable-webgl']});
});
after(async()=>browser?.close());

// Replace only the transport. Use real TableNetGame views and the actual
// start button, game controller, listeners, settings and stylesheets.
function offlineRoom(){
  const listeners=new Set();
  const seats=['North','South',null,null];
  const match=TableNetGame.create({seats});
  const room={code:'JABCDEFGH',server:true,format:'solo',deckId:'default',penalty:500,
    seats:seats.map(name=>name&&{name,online:true,avatar:'face0'})};
  window.publish=(seat,started)=>{
    const next={room:{...room,seat,host:seat===0,started,gameRevision:+started,matchNumber:+started},
      status:'ready',events:[],view:started?TableNetGame.view(match,seat):null};
    listeners.forEach(fn=>fn(next));
  };
  window.requests=0;
  window.TableRooms={...window.TableRooms,
    on(fn){listeners.add(fn);return ()=>listeners.delete(fn)},
    async start(){
      if(++window.requests===1)throw new Error('Не удалось начать');
      window.publish(0,true);
    }
  };
}
async function open(t,reduced=false){
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,
    reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'});
  page.setDefaultTimeout(10000);
  const errors=[];
  t.after(async()=>{await page.close();assert.deepEqual(errors,[])});
  page.on('pageerror',e=>{
    if(e.name==='InvalidStateError'&&!e.stack&&e.message.includes('ViewTransition opt-in disabled'))return;
    errors.push(e.message);
  });
  await page.routeWebSocket('**/*',socket=>socket.close());
  await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin||!u.pathname.startsWith(prefix))return route.abort();
    const path=resolve(root,u.pathname.slice(prefix.length)+(u.pathname.endsWith('/')?'index.html':''));
    if(!path.startsWith(root+sep))return route.abort();
    if(path===resolve(root,'game/server-rooms.js'))return route.fulfill({
      contentType:'application/javascript',body:'('+offlineRoom+')()'});
    return statSync(path,{throwIfNoEntry:false})?.isFile()?route.fulfill({path}):route.fulfill({status:404});
  });
  await page.addInitScript(key=>{
    localStorage.setItem(key+'iron-joker.nickname','Test');
    window.entrances=[];
    window.addEventListener('animationstart',e=>{
      if(e.animationName!=='ij-dive')return;
      const game=e.target;
      window.entrances.push({
        screen:document.body.dataset.screen,
        duration:getComputedStyle(game,e.pseudoElement || null).animationDuration,
        layer:e.pseudoElement || 'table',
        players:game.getAnimations({subtree:true}).filter(a=>a.animationName==='ij-dive-seat').length,
        tableTransform:getComputedStyle(game).transform,
        deckTransform:getComputedStyle(game.querySelector('.felt-body')).transform
      });
    });
  },direct?'':'ij-club-070:guest:');
  return page;
}
async function oneEntrance(page,layer='::after'){
  await page.waitForFunction(()=>window.entrances.length>0&&!document.documentElement.hasAttribute('data-dive'));
  assert.deepEqual(await page.evaluate(()=>window.entrances),[{
    screen:'game',duration:'0.56s',layer,players:4,tableTransform:'none',deckTransform:'none'
  }]);
}
async function noEntrance(page){
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  assert.deepEqual(await page.evaluate(()=>[window.entrances.length,document.documentElement.hasAttribute('data-dive')]),[0,false]);
}

test('bot start dives once, resume and restart confirmation wait for an accepted new match',async t=>{
  const page=await open(t);
  await page.goto(url);
  await page.locator('#app [data-a="go:play"]').click();
  await page.locator('#app [data-a="launch:bots"]').click();
  await page.locator('body[data-screen=game] #game').waitFor();
  await oneEntrance(page);
  await page.reload();
  await page.locator('body[data-screen=game] #game').waitFor();
  await noEntrance(page);
  await page.goto(url+'game/?club=bots');
  await page.locator('#restart-dialog[open]').waitFor();
  await noEntrance(page);
  await page.setViewportSize({width:320,height:568});
  await page.locator('#confirm').click();
  await oneEntrance(page,'table');
});
test('host sends immediately, rejected start stays in the room, a retry enters only once',async t=>{
  const page=await open(t);
  await page.setViewportSize({width:844,height:390});
  await page.goto(url+'game/?club=friends');
  assert.equal(await page.evaluate(()=>{
    publish(0,false);
    document.getElementById('room-start').click();
    return window.requests;
  }),1);
  await page.locator('#room-feedback').waitFor();
  await noEntrance(page);
  await page.locator('#room-start').click();
  await oneEntrance(page);
  await page.evaluate(()=>publish(0,true));
  await oneEntrance(page);
});
test('a seated guest enters once, returning to an active table skips the dive',async t=>{
  const page=await open(t);
  await page.goto(url+'game/?club=friends');
  await page.evaluate(()=>{publish(1,false);publish(1,true);publish(1,true)});
  await oneEntrance(page);
  await page.goto(url+'game/?club=friends');
  await page.evaluate(()=>publish(1,true));
  await noEntrance(page);
});
test('system and table reduced motion settings both suppress the dive',async t=>{
  const page=await open(t,true);
  await page.goto(url+'game/?club=bots');
  await page.locator('body[data-screen=game] #game').waitFor();
  await noEntrance(page);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(url+'game/?club=friends&motion=reduced');
  await page.evaluate(()=>{publish(0,false);publish(0,true)});
  await noEntrance(page);
});
