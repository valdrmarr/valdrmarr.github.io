// CHROMIUM=/path/to/chrome [IJ_DIRECT_ROOT=/path/to/assets/www] node --test tests/ij-portrait-insets.spec.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {statSync} = require('node:fs');
const {resolve, sep} = require('node:path');
const {chromium} = require('playwright');

const direct = process.env.IJ_DIRECT_ROOT;
const root = resolve(direct || resolve(__dirname,'../iron-joker'));
const origin = 'https://portrait.test';
const prefix = direct ? '/' : '/iron-joker/';
const portrait = {width:414,height:921};
const dpr = 2048/921;
const cutout = 118/dpr;

async function setup(t, native) {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,args:['--disable-webgl']});
  const errors = [];
  t.after(async () => { await browser.close(); assert.deepEqual(errors,[]); });
  const page = await browser.newPage({viewport:portrait,isMobile:true,hasTouch:true,
    deviceScaleFactor:dpr,serviceWorkers:'block',reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.routeWebSocket('**/*',ws=>ws.close());
  await page.route('**/*',route=>{
    const url = new URL(route.request().url());
    if(url.origin!==origin || !url.pathname.startsWith(prefix))return route.abort();
    const file = resolve(root,url.pathname.slice(prefix.length)+(url.pathname.endsWith('/')?'index.html':''));
    if(!file.startsWith(root+sep))return route.abort();
    return statSync(file,{throwIfNoEntry:false})?.isFile()?route.fulfill({path:file}):route.fulfill({status:404});
  });
  await page.addInitScript(({native,direct})=>{
    if(native && !direct)window.Capacitor={isNativePlatform:()=>true,Plugins:{TableOrientation:{setOrientation(){}}}};
    localStorage.setItem((direct?'':'ij-club-070:guest:')+'iron-joker.nickname','Long portrait test name');
  },{native,direct:!!direct});
  return page;
}

// Send physical pixels through the actual APK bridge when testing an unpacked
// release. Web tests supply the same CSS values without loading any native code.
async function insets(page,top,right=0,bottom=0,left=0){
  const pixels = [top,right,bottom,left];
  await page.evaluate(({direct,pixels})=>{
    if(direct){
      if(!window.insetPort){
        const {port1,port2}=new MessageChannel();
        window.postMessage('ij-android-port',location.origin,[port1]);
        window.insetPort=port2;
      }
      window.insetPort.postMessage('safe:'+pixels.join(','));
      return;
    }
    const style=document.documentElement.style;
    ['top','right','bottom','left'].forEach((side,i)=>{
      const value=pixels[i]/devicePixelRatio+'px';
      style.setProperty('--safe-'+side,value);
      style.setProperty('--'+['top','r','bottom','l'][i],value);
    });
  },{direct:!!direct,pixels});
  await page.waitForFunction(values=>['top','right','bottom','left'].every((side,i)=>
    Math.abs(parseFloat(document.documentElement.style.getPropertyValue('--safe-'+side))*devicePixelRatio-values[i])<.01),pixels);
  // The home layout applies its orientation from ResizeObserver, after
  // the bridge has written the new insets and before the next paint.
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
}
async function open(page,mode) {
  await page.goto(origin+prefix+(mode?'game/index.html?club='+mode+'&motion=reduced':''));
  await page.locator(mode==='friends'?'#friends-room':mode?'#game .felt-body':'.homeSafe header').waitFor();
  await page.evaluate(()=>document.fonts.ready);
}
async function box(page,selector){
  const rect=await page.locator(selector).boundingBox();
  assert.ok(rect,selector+' is not visible');
  return {...rect,right:rect.x+rect.width,bottom:rect.y+rect.height};
}
test('One header beside the camera in home, friends and offline play after rotation',async t=>{
  const page=await setup(t,true);
  for(const mode of ['', 'friends', 'bots']){
    await open(page,mode);
    if(mode==='bots')await page.evaluate(()=>{
      stopTableAnimations();
      state=JokerGame.create(500,()=>.42,'solo',['A','B','C','D'],'novice','bee');
      JokerGame.next(state); JokerGame.next(state);
      state.trump=2;
      JokerGame.takeTimeline(state);
      enterGame(); showRoster({...state,humanSeats:[0]}); present();
    });
    for(const size of [portrait,{width:320,height:640},{width:921,height:414},portrait]){
      await page.setViewportSize(size);
      const landscape=size.width>size.height;
      if(landscape){
        await insets(page,0,118);
        const right=await box(page,mode?'#rules-open':'.homeTools');
        assert.ok(right.right<=size.width-cutout+1,'right notch after rotation');
        await insets(page,0,0,0,118);
        const left=await box(page,mode==='bots'?'#seats':mode?'.brand':'.homeProfile');
        assert.ok(left.x>=cutout-1,'left notch after rotation');
        continue;
      }
      await insets(page,118,0,35);
      const right=await box(page,mode?'#rules-open':'.homeTools');
      assert.ok(right.y>=0 && right.y<=11,mode+' control offset '+right.y);
      assert.ok(right.x>=size.width/2+20);
      if(!mode){
        assert.ok((await box(page,'.homeProfile')).right<=size.width/2-20);
        assert.equal((await box(page,'.homeSafe')).y,0);
      }else if(mode==='friends'){
        assert.equal((await box(page,'.top')).y,0);
        const room=await box(page,'#friends-room');
        assert.ok(Math.abs(room.y-cutout)<1,'one row instead of inset + header');
        for(const theme of ['flight','fan','trick','club']){
          await page.evaluate(id=>{ document.documentElement.dataset.theme=id; },theme);
          await page.evaluate(()=>document.fonts.ready);
          const logo=await box(page,'.brand');
          assert.ok(logo.right<=size.width/2-20,theme+' logo at '+logo.right+' on '+size.width);
        }
      }else{
        assert.equal((await box(page,'.felt-body')).y,0);
        assert.ok((await box(page,'#trump')).y<=14);
        const avatar=await box(page,'.seat[data-seat="2"] .avatar');
        assert.ok(avatar.y>=cutout && avatar.y<=cutout+11,'north seat stays below camera');
        assert.ok(Math.abs((await box(page,'.status-dock')).bottom-size.height)<1);
      }
    }
    await insets(page,0);
    if(mode==='friends')assert.equal((await box(page,'#friends-room')).y,53);
  }
});

test('Browser status bar keeps its own space outside fullscreen',{skip:!!direct},async t=>{
  const page=await setup(t,false);
  await open(page,'friends');
  assert.equal((await box(page,'.top')).y,0);
  await insets(page,100);
  assert.ok(Math.abs((await box(page,'.top')).y-100/dpr)<1);
  await page.evaluate(()=>document.documentElement.requestFullscreen());
  assert.equal((await box(page,'.top')).y,0);
  await page.evaluate(()=>document.exitFullscreen());
  assert.ok(Math.abs((await box(page,'.top')).y-100/dpr)<1);
});
