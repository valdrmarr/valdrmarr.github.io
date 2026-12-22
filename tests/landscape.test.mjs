// Run with Playwright installed. Network is blocked, all fixtures come from this checkout.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {dirname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, webkit, devices} from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const origin = 'http://127.0.0.1:38079';
const home = origin + '/iron-joker/';
const game = home + 'game/?club=bots';
const landscape = {width: 854, height: 393};
const portrait = {width: 393, height: 854};
const settings = '[data-a="go:settings"]';
const full = '.orientation-full:visible';
const horizontal = '[data-a="orient:1"]';
const tableHorizontal = '#rules [data-orientation-choice="landscape"]';

async function open(t, {engine=chromium, size=portrait, init, desktop=false}={}) {
  const br = await engine.launch({executablePath: process.env[engine.name().toUpperCase()+'_PATH']});
  const context = await br.newContext({
    ...devices[desktop ? 'Desktop Chrome' : engine===webkit ? 'iPhone 11' : 'Pixel 5'],
    viewport:size, screen:size, locale:'ru-RU', reducedMotion:'reduce', serviceWorkers:'block',
    ...(engine===webkit ? {proxy:{server:'http://127.0.0.1:9'}} : {offline:true})
  });
  const errors = [];
  t.after(async () => {await br.close(); assert.deepEqual(errors, []);});
  await context.routeWebSocket('**/*', ws => ws.close());
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    const path = resolve('/', decodeURIComponent(url.pathname), url.pathname.endsWith('/')?'index.html':'');
    if (url.origin!==origin || !path.startsWith('/iron-joker'+sep)) return route.abort();
    const local = join(root,path);
    if (existsSync(local)) return route.fulfill({path:local});
    if (process.env.IJ_BASE) return route.fulfill({path:join(process.env.IJ_BASE,path)});
    return route.abort();
  });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', err => errors.push(err.message));
  return page;
}
const isFull = page => page.evaluate(() => document.fullscreenElement===document.documentElement);
async function waitFull(page, status=true) {
  await page.waitForFunction(expected => (document.fullscreenElement===document.documentElement)===expected, status);
}
async function hit(page, selector) {
  const button = page.locator(selector);
  await button.scrollIntoViewIfNeeded();
  await button.evaluate(el => el.scrollIntoView({block:'center', inline:'nearest',behavior:'instant'}));
  const rect = await button.evaluate(el => {
    const {x,y,width,height} = el.getBoundingClientRect();
    const clear = [[.1,.5],[.5,.5],[.9,.5],[.5,.15],[.5,.85]].every(([u,v]) =>
      el.contains(document.elementFromPoint(x+width*u,y+height*v)));
    return {x,y,width,height,clear,viewport:[innerWidth,innerHeight]};
  });
  assert.ok(rect.clear && rect.width>=44 && rect.height>=44, selector+' '+JSON.stringify(rect));
}
async function shot(page, name) {
  if (process.env.IJ_SCREENSHOTS) await page.screenshot({
    path:join(process.env.IJ_SCREENSHOTS,name+'.png'),scale:'css'});
}

test('landscape in lobby, then first real tap on the table after navigation',async t=>{
  const page=await open(t);
  await page.goto(home);
  await page.tap(settings);
  await hit(page,full);
  await page.tap(horizontal);
  await waitFull(page);
  await hit(page,full);
  await shot(page,'lobby-choice');
  assert.equal(await page.evaluate(()=>document.querySelector('#game').clientHeight), portrait.height);
  await page.tap('[data-a="go:home"]');
  await page.tap('[data-a="go:play"]');
  await page.tap('[data-a="launch:bots"]');
  await page.fill('#nickname','Тест');
  await page.tap('[data-a="saveUser"]');
  await page.waitForURL(game);
  await page.waitForSelector('body[data-screen=game]');
  assert.equal(await isFull(page),false);
  await page.tap('#rules-open');
  await page.tap('#display-open');
  assert.equal(await isFull(page),false);
  assert.equal(await page.getAttribute(tableHorizontal,'aria-pressed'),'true');
  await hit(page,full);
  await page.tap('#rules [data-close]');
  await page.tap('.felt-body',{position:{x:12,y:150}});
  await waitFull(page);
  await shot(page,'table-reenter');
});

test('auto rotation waits for a trusted tap, keeps its effect and remembers browser exit',async t=>{
  const page=await open(t);
  await page.goto(home);
  await page.setViewportSize(landscape);
  assert.equal(await isFull(page),false);
  await page.evaluate(()=>document.body.click());
  assert.equal(await isFull(page),false);
  await page.tap(settings);
  await waitFull(page);
  await hit(page,horizontal);
  await hit(page,full);
  await shot(page,'landscape-auto');
  await page.evaluate(()=>document.exitFullscreen());
  await page.waitForFunction(()=>sessionStorage.getItem('ij-club-070:iron-joker.fullscreen-paused.v1')==='1');
  await page.tap('[data-a="go:home"]');
  await page.tap(settings);
  assert.equal(await isFull(page),false);
  await page.goto(game);
  await page.waitForSelector('body[data-screen=game]');
  await page.tap('.felt-body',{position:{x:12,y:150}});
  assert.equal(await isFull(page),false);
  await page.tap('#rules-open');
  await page.tap('#display-open');
  await hit(page,full);
  await page.tap(full);
  await waitFull(page);
  await hit(page,full);
  await page.tap(full);
  await waitFull(page,false);
  await page.tap('#rules [data-close]');
  await page.tap('.felt-body',{position:{x:12,y:150}});
  assert.equal(await isFull(page),false);
});

test('compact landscape game menu stays tappable during fullscreen',async t=>{
  const page=await open(t,{size:{width:568,height:260}});
  await page.goto(game);
  await page.tap('#rules-open');
  await page.tap('#display-open');
  assert.equal(await isFull(page),false);
  await hit(page,tableHorizontal);
  await page.tap(tableHorizontal);
  await waitFull(page);
  await hit(page,full);
  await shot(page,'table-compact');
  await page.tap(full);
  await waitFull(page,false);
  await page.tap('#rules [data-close]');
  await page.waitForSelector('#rules',{state:'hidden'});
});

test('denial is not retried until the player taps the fullscreen button',async t=>{
  const page=await open(t,{size:landscape,init:()=>{
    window.calls=0;
    Element.prototype.requestFullscreen=()=>{
      window.calls++;
      return Promise.reject(new TypeError('Fullscreen refused'));
    };
  }});
  await page.goto(home);
  await page.tap(settings);
  await page.waitForSelector('.orientation-note:visible');
  await page.tap('[data-a="go:home"]');
  await page.tap(settings);
  assert.equal(await page.evaluate(()=>window.calls),1);
  await page.tap(full);
  assert.equal(await page.evaluate(()=>window.calls),2);
});

test('iPhone without Fullscreen API keeps the full viewport and shows a Safari alternative',async t=>{
  const page=await open(t,{engine:webkit,size:{width:320,height:568},init:()=>{
    Object.defineProperty(document,'fullscreenEnabled',{value:false});
    Object.defineProperty(document,'webkitFullscreenEnabled',{value:false});
  }});
  await page.goto(home);
  await page.tap(settings);
  await hit(page,horizontal);
  await page.tap(horizontal);
  await page.waitForSelector('.orientation-note:visible');
  assert.match(await page.textContent('.orientation-note'),/На экран Домой/);
  assert.equal(await page.locator(full).count(),0);
  assert.equal(await page.evaluate(()=>document.querySelector('#game').clientHeight),568);
  await page.locator('.orientation-note').scrollIntoViewIfNeeded();
  await shot(page,'safari-fallback');
  await page.setViewportSize({width:568,height:320});
  await page.goto(game);
  await page.tap('#rules-open');
  await page.tap('#display-open');
  await hit(page,tableHorizontal);
  await page.locator('#rules .orientation-note').scrollIntoViewIfNeeded();
  assert.match(await page.textContent('#rules .orientation-note'),/На экран Домой/);
  await shot(page,'safari-landscape');
});

test('native shell gets orientation changes, never browser fullscreen',async t=>{
  const page=await open(t,{size:landscape,init:()=>{
    window.rotations=[];
    window.Capacitor={isNativePlatform:()=>true,Plugins:{
      TableOrientation:{setOrientation:({orientation})=>window.rotations.push(orientation)}
    }};
  }});
  await page.goto(home);
  await page.tap(settings);
  await page.tap(horizontal);
  assert.deepEqual(await page.evaluate(()=>window.rotations),['auto','landscape']);
  assert.equal(await isFull(page),false);
  assert.equal(await page.locator(full).count(),0);
  await page.goto(game);
  await page.tap('#rules-open');
  await page.tap('#display-open');
  await page.tap('#rules [data-orientation-choice="portrait"]');
  assert.deepEqual(await page.evaluate(()=>window.rotations),['landscape','portrait']);
  assert.equal(await page.locator(full).count(),0);
});

test('desktop requires explicit landscape choice or fullscreen button',async t=>{
  const page=await open(t,{size:landscape,desktop:true});
  await page.goto(home);
  await page.click(settings);
  assert.equal(await isFull(page),false);
  await page.click(horizontal);
  await waitFull(page);
  assert.ok(await page.evaluate(()=>Math.abs(document.querySelector("#game").clientHeight-innerHeight)<2));
});

test('auto fullscreen leaves on physical portrait and re-arms on a later landscape tap',async t=>{
  const page=await open(t,{size:landscape});
  const cdp=await page.context().newCDPSession(page);
  const turn=async (size,type,angle)=>cdp.send('Emulation.setDeviceMetricsOverride',{
    ...size,screenWidth:size.width,screenHeight:size.height,deviceScaleFactor:2,
    mobile:true,screenOrientation:{type,angle}
  });
  await page.goto(home);
  await page.tap(settings);
  await waitFull(page);
  await turn(portrait,'portraitPrimary',0);
  await waitFull(page,false);
  await page.tap('[data-a="go:home"]');
  assert.equal(await isFull(page),false);
  await turn(landscape,'landscapePrimary',90);
  assert.equal(await isFull(page),false);
  await page.tap(settings);
  await waitFull(page);
  await page.tap('[data-a="orient:2"]');
  await waitFull(page,false);
  await page.tap('[data-a="go:home"]');
  assert.equal(await isFull(page),false);
});

test('WebKit prefixed entry and exit without an orientation lock',async t=>{
  const page=await open(t,{engine:webkit,size:landscape,init:()=>{
    let element=null;
    Object.defineProperties(document,{
      webkitFullscreenEnabled:{value:true},
      webkitFullscreenElement:{get:()=>element},
      webkitExitFullscreen:{value:()=>{
        element=null;
        document.dispatchEvent(new Event('webkitfullscreenchange'));
      }}
    });
    Object.defineProperties(Element.prototype,{
      requestFullscreen:{value:undefined},
      webkitRequestFullscreen:{value:function(){
        element=this;
        document.dispatchEvent(new Event('webkitfullscreenchange'));
      }}
    });
    Object.defineProperty(screen.orientation,'lock',{value:undefined});
  }});
  await page.goto(home);
  await page.tap(settings);
  await page.waitForFunction(()=>document.webkitFullscreenElement===document.documentElement);
  await hit(page,full);
  await page.tap(full);
  await page.waitForFunction(()=>document.webkitFullscreenElement===null);
});

test('reaction buttons never resize the table mid-gesture',async t=>{
  const page=await open(t,{size:landscape});
  await page.goto(game);
  await page.waitForSelector('body[data-screen=game]');
  // Exercise the delegated listener, including buttons detached on click.
  for(const name of ['portrait-action','rx-close','premium-crown']) {
    await page.evaluate(className=>{
      const button=document.createElement('button');
      button.id='reaction-test';
      button.className=className;
      button.style.cssText='position:fixed;inset:30px auto auto 30px;z-index:100000;width:48px;height:48px;display:block';
      button.addEventListener('click',()=>button.remove());
      document.body.append(button);
    },name);
    await page.tap('#reaction-test');
    assert.equal(await page.locator('#reaction-test').count(),0);
    assert.equal(await isFull(page),false);
  }
  await page.tap('.felt-body',{position:{x:12,y:150}});
  await waitFull(page);
});

for (const engine of [chromium,webkit]) {
  test(engine.name()+' keeps the selected screen control visible across both rotations',async t=>{
    const page=await open(t,{engine});
    const cdp=engine===chromium ? await page.context().newCDPSession(page) : null;
    const turn=(size,type,angle)=>cdp ? cdp.send('Emulation.setDeviceMetricsOverride',{
      ...size,screenWidth:size.width,screenHeight:size.height,deviceScaleFactor:2,
      mobile:true,screenOrientation:{type,angle}
    }) : page.setViewportSize(size);
    const visible=async selector=>{
      // No scrollIntoView here. The selected row must already be tappable.
      await page.waitForFunction(sel=>{
        const el=document.querySelector(sel);
        const b=el.getBoundingClientRect(),p=document.getElementById('scroll').getBoundingClientRect();
        return b.top>=p.top && b.bottom<=p.bottom && b.height>=44 &&
          [.1,.5,.9].every(v=>el.contains(document.elementFromPoint(b.x+b.width*v,b.y+b.height/2)));
      },selector,{timeout:3500});
    };
    await page.goto(home);
    await page.tap(settings);
    await page.locator(horizontal).evaluate(el=>el.scrollIntoView({block:'center'}));
    await page.tap(horizontal);
    if(cdp)await waitFull(page);
    await turn(landscape,'landscapePrimary',90);
    await visible(horizontal);
    await shot(page,'selected-wide-'+engine.name());
    const vertical='[data-a="orient:2"]';
    await page.tap(vertical);
    if(cdp)await waitFull(page,false);
    await turn(portrait,'portraitPrimary',0);
    await visible(vertical);
    await shot(page,'selected-tall-'+engine.name());
  });
}
