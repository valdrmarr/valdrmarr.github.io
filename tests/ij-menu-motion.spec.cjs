// Run with Node + Playwright: node --test tests/ij-menu-motion.spec.cjs
const {before,after,test} = require('node:test');
const assert = require('node:assert/strict');
const {existsSync,statSync} = require('node:fs');
const {resolve} = require('node:path');
const {chromium} = require('playwright');
const origin='https://club.test', root=resolve(__dirname, '../iron-joker');
let browser;
before(async()=>{
  const executablePath = process.env.CHROMIUM || [chromium.executablePath(),
    '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  browser = await chromium.launch({executablePath});
});
after(()=>browser?.close());

async function menu(t,theme,width,height,reducedMotion='no-preference'){
  const p=await browser.newPage({viewport:{width,height},reducedMotion,serviceWorkers:'block'});
  const errors=[];
  p.setDefaultTimeout(12000);
  p.on('pageerror', e=>errors.push(e.message));
  t.after(async()=>{ await p.close(); assert.deepEqual(errors,[]); });
  await p.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin||!url.pathname.startsWith('/iron-joker/'))return route.abort();
    const path=resolve(root,'.'+url.pathname.slice('/iron-joker'.length));
    return statSync(path,{throwIfNoEntry:false})?.isFile()?route.fulfill({path}):route.fulfill({status:404});
  });
  await p.addInitScript(theme=>{
    localStorage.setItem('ij-club-070:guest:iron-joker.club-settings',JSON.stringify({theme}));
  },theme);
  await p.goto(origin+'/iron-joker/index.html');
  await p.evaluate(()=>document.fonts.ready);
  await p.locator('#app .lobby.'+theme).waitFor();
  return p;
}

const act=(page,action)=>page.locator('#app [data-a="'+action+'"], #overlay:not([inert]) [data-a="'+action+'"]').click();
const finished=p=>p.locator('.outgoing').waitFor({state:'detached'});
const current=p=>p.locator('#clubNav [aria-current]').getAttribute('data-a');
test('deck gallery settles before warming only the sample prints, with a single focus target', async t=>{
  const p=await menu(t,'club',320,568);
  const seen=new Set();
  p.on('request',req=>{
    if(req.url().includes('/art/decks/'))seen.add(new URL(req.url()).pathname.split('/').at(-1));
  });
  await p.evaluate(()=>{
    window.focused=[];
    document.addEventListener('focusin',e=>{
      if(e.target.closest('#overlay'))focused.push(e.target.dataset.a);
    });
    Object.defineProperty(navigator,'connection',{configurable:true,value:{saveData:true}});
  });
  await act(p,'go:settings');
  await finished(p);
  assert.equal(seen.size,0);
  await act(p,'go:home');
  await finished(p);
  await p.evaluate(()=>{navigator.connection.saveData=false;});
  const ready=p.waitForRequest(req=>req.url().includes('russian-clubs.webp'));
  await act(p,'go:settings');
  await finished(p);
  await ready;
  assert.deepEqual([...seen].sort(),['atlas-back.svg','atlas-clubs.webp','atlas-diamonds.webp',
    'bee-back.svg','english-hearts.webp','english-spades.webp',
    'russian-back.webp','russian-clubs.webp','russian-hearts.webp']);
  await act(p,'deckList');
  assert.deepEqual(await p.evaluate(()=>focused),['deck:0']);
  await act(p,'deck:3');
  const panel=p.locator('.deckDialog');
  await panel.waitFor({state:'detached'});
  await p.evaluate(()=>{focused.length=0;});
  await act(p,'deckList');
  assert.deepEqual(await p.evaluate(()=>focused),['deck:3']);
  const cards=await panel.evaluate(async el=>{
    await Promise.all(el.getAnimations().map(a=>a.finished));
    const list=el.querySelector('#deck-choices'),box=list.getBoundingClientRect();
    const selected=el.querySelector('[aria-pressed=true]'),row=selected.getBoundingClientRect();
    return {focus:document.activeElement===selected,shown:row.bottom<=box.bottom+1&&row.top>=box.top-1,
      editions:[...list.querySelectorAll('.deck-option')].map(b=>
        [...b.querySelectorAll('.card')].map(c=>c.dataset.edition))};
  });
  assert.deepEqual(cards,{focus:true,shown:true,
    editions:['default','bee','atlas','russian'].map(deck=>[deck,deck,deck])});
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(()=>document.activeElement.dataset.a),'deckList');
});

test('rail colours blend on layers with one accessible name per button', async t=>{
  const p=await menu(t,'club',320,568);
  const rail=p.locator('#clubNav');
  for(const name of ['Главная','Рейтинг','Друзья','Профиль']){
    assert.equal(await rail.getByRole('button',{name,exact:true}).count(),1);
  }
  const result=await rail.evaluate(nav=>{
    const button=nav.querySelector('[data-a="go:rank"]');
    button.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
    const props=nav.getAnimations({subtree:true}).filter(a=>a instanceof CSSTransition);
    return {
      tints:props.filter(a=>a.transitionProperty==='opacity').map(a=>a.effect.getTiming().duration),
      paints:props.filter(a=>a.transitionProperty==='color').length,
      aligned:[...nav.querySelectorAll('button')].every(b=>{
        const [plain,selected]=b.querySelectorAll('svg');
        const a=plain.getBoundingClientRect(),s=selected.getBoundingClientRect();
        return a.width>0 && a.width===s.width && a.x===s.x && a.y===s.y;
      })
    };
  });
  assert.deepEqual(result,{tints:[190,190,190,190],paints:0,aligned:true});
  await finished(p);
  assert.equal(await current(p),'go:rank');
});
const snapshots=async(p)=>p.evaluate(()=>{
  function go(id){
    document.querySelector('#clubNav [data-a="go:'+id+'"]').dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
  }
  go('rank');go('friends');go('profile');go('friends');
  // A newer tap can queue during the active slide. Check the three running
  // surfaces now, then the last selected tab after the queue has settled.
  const results=['#app','#clubNav i','.outgoing'].map(s=>{
    const animations=document.querySelector(s).getAnimations({subtree:true}).filter(a=>a.constructor===Animation);
    return {duration:animations[0]?.effect.getTiming().duration??0,
      moved:animations.some(a=>a.effect.getKeyframes().some(f=>!!f.transform))};
  });
  return {results,old:document.querySelectorAll('.outgoing').length,
    unsafe:document.querySelectorAll('.outgoing:not([inert]), .outgoing [id]').length};
});

for (const [theme,w,h] of [['club',390,844],['fan',844,390],['flight',360,720],['trick',1366,768]]){
  test(theme+' '+w+'×'+h+' · interrupted navigation, settings and modal focus', async t=>{
    const p=await menu(t,theme,w,h);
    const snap=await snapshots(p);
    assert.deepEqual(snap,{results:[640,600,640].map(duration=>({duration,moved:true})),old:1,unsafe:0});
    await finished(p);
    assert.equal(await current(p),'go:friends');
    assert.equal(await p.locator('#app h1').textContent(),'Друзья');
    await p.locator('#clubNav [data-a="go:home"]').click();
    await finished(p);
    await act(p,'go:play');
    await finished(p);
    const launch=await p.locator('#app .startMatch').evaluate(el=>{
      const css=getComputedStyle(el),desc=el.querySelector('strong');
      const other=el.parentNode.querySelector('[data-a="launch:friends"]');
      const title=document.querySelector('#app .guide h2');
      return {distinct:css.backgroundImage!==getComputedStyle(other).backgroundImage,
        ink:css.color===getComputedStyle(desc).color,
        lightTitle:getComputedStyle(title).color!=='rgb(16, 57, 46)'};
    });
    assert.deepEqual(launch,{distinct:true,ink:true,lightTitle:true});
    await act(p,'setup');
    const panel=p.locator('#overlay .pop');
    await panel.evaluate(el=>window.initialPanel=el);
    const original=await panel.evaluate(async el=>{
      await Promise.all(el.getAnimations().map(a=>a.finished));
      return el.getBoundingClientRect().toJSON();
    });
    for(const action of ['ai:2','pairs:1','penalty:1','ai:0','ai:2']){
      await act(p,action);
      const selected=p.locator('#overlay [data-a="'+action+'"]');
      assert.equal(await selected.getAttribute('aria-pressed'),'true');
      assert.equal(await selected.evaluate(b=>document.activeElement===b),true);
      assert.equal(await panel.evaluate(el=>window.initialPanel===el),true);
      assert.deepEqual(await panel.evaluate(el=>el.getBoundingClientRect().toJSON()),original);
    }
    const offset=await p.locator('#overlay .segmented').evaluateAll(async rows=>{
      await Promise.all(rows.flatMap(r=>r.getAnimations({subtree:true})).map(a=>a.finished.catch(()=>{})));
      return rows.map(r=>{
        const pick=r.querySelector('i').getBoundingClientRect(), button=r.querySelector('.pressed').getBoundingClientRect();
        return Math.abs(pick.x+pick.width/2-button.x-button.width/2);
      });
    });
    assert.ok(offset.length===3&&offset.every(x=>x<1.5),JSON.stringify(offset));
    await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(()=>document.activeElement.dataset.a),'setup');
    assert.equal(await p.locator('#app .startMatch small').textContent(),'Пара на пару · Профи');
    await act(p,'setup');
    await p.evaluate(()=>{
      const tap=s=>document.querySelector(s).dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
      tap('#overlay [data-a=close]');tap('#app [data-a=setup]');
    });
    await panel.evaluate(async el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    assert.ok(await panel.isVisible());
    assert.equal(await p.locator('#app').evaluate(el=>el.inert),true);
    await panel.getByRole('button',{name:'Готово',exact:true}).click();
    await panel.waitFor({state:'detached'});
    assert.equal(await p.locator('[inert]:not([hidden])').count(),0);
  });
}

test('rules keep open sections and scroll position across settings',async t=>{
  const p=await menu(t,'club',360,640);
  await act(p,'go:rules');
  await finished(p);
  const old=await p.evaluate(()=>{
    const rules=[...document.querySelectorAll('.rules details')];
    rules.forEach((section,i)=>section.open=i!==0);
    const scroll=document.getElementById('scroll');
    scroll.scrollTop=242;
    return {top:scroll.scrollTop,open:rules.map(d=>d.open)};
  });
  assert.ok(old.top>0);
  await act(p,'go:settings');
  await finished(p);
  await act(p,'back');
  await finished(p);
  assert.deepEqual(await p.evaluate(()=>({top:document.getElementById('scroll').scrollTop,
    open:Array.from(document.querySelectorAll('#app details'),d=>d.open)})),old);
  await p.locator('#clubNav [data-a="go:profile"]').click();
  await finished(p);
  await act(p,'go:medals');
  await finished(p);
  assert.equal(await current(p),'go:profile');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#app h1').textContent(),'Профиль');
  assert.equal(await p.locator('.outgoing').count(),0);
});

test('system and player reduction stay independent; no slide or dialog travel',async t=>{
  const p=await menu(t,'club',390,844,'reduce');
  const snap=await snapshots(p);
  assert.deepEqual(snap.results,[140,140,0].map(duration=>({duration,moved:false})));
  await finished(p);
  await act(p,'go:settings');
  await finished(p);
  await act(p,'flip:reduced');
  await p.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await p.locator('html').getAttribute('data-motion'),'reduced');
  const switchNode=p.locator('#app [data-a="flip:reduced"]');
  assert.equal(await switchNode.getAttribute('aria-checked'),'true');
  await act(p,'flip:reduced');
  assert.equal(await p.locator('html').getAttribute('data-motion'),'full');
  assert.equal(await switchNode.evaluate(el=>el===document.activeElement),true);
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.locator('html[data-motion=reduced]').waitFor();
  assert.equal(await p.evaluate(()=>ClubStore.getItem('iron-joker.card-motion')),'full');
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.locator('html[data-motion=full]').waitFor();
});

test('outgoing screen keeps geometry, speaker and current pose on a rapid reversal',async t=>{
  const p=await menu(t,'club',390,844);
  await act(p,'go:play');
  assert.equal(await p.locator('.outgoing [data-speaker] svg:visible').count(),1);
  await finished(p);
  const frames=await p.evaluate(()=>{
    const go=target=>document.querySelector(target).dispatchEvent(new MouseEvent('click',{detail:1,bubbles:true}));
    const play=document.querySelector('#app .page');
    const rect=()=>[...play.querySelectorAll('.bar,.startMatch,.readRules')].map(el=>[el.getBoundingClientRect().top,el.offsetHeight,getComputedStyle(el).fontSize]);
    const before=rect();
    go('#app [data-a="go:settings"]');
    const after=rect();
    const next=document.querySelector('#app');
    const body=next.querySelector('.bar');
    const effects=document.querySelector('#game').getAnimations({subtree:true}).filter(a=>a.constructor===Animation);
    for(const animation of effects)animation.currentTime=320;
    const pos=()=>[new DOMMatrix(getComputedStyle(body).transform).m42,getComputedStyle(next).opacity];
    const partial=pos();
    go('#app [data-a="back"]');
    const retarget=pos();
    const detail={before,after,partial,retarget,
      old:document.querySelectorAll('.outgoing').length,
      role:document.querySelector('.outgoing [data-mute-toggle]')?.getAttribute('role')};
    go('#clubNav [data-a="go:friends"]');
    return detail;
  });
  assert.deepEqual(frames.before,frames.after);
  assert.ok(frames.partial[0]>0 && frames.partial[0]<64);
  assert.ok(Math.abs(frames.partial[0]-frames.retarget[0])<.1);
  assert.equal(frames.partial[1],frames.retarget[1]);
  assert.equal(frames.old,1);
  assert.equal(frames.role,'switch');
  await finished(p);
  assert.equal(await current(p),'go:friends');
});

test('match sheet follows a drag, springs back on a short pull and dismisses on a long pull',async t=>{
  const p=await menu(t,'fan',360,640);
  await act(p,'go:play');
  await finished(p);
  await act(p,'setup');
  const sheet=p.locator('.setupSheet');
  const settle=()=>sheet.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
  await settle();
  const bar=await sheet.locator('.bar').boundingBox();
  const drag=async dy=>{
    const x=bar.x+bar.width/2,y=bar.y+10;
    await p.mouse.move(x,y);
    await p.mouse.down();
    await p.mouse.move(x,y+dy,{steps:4});
    const shifted=await sheet.locator('.bar').boundingBox();
    assert.ok(Math.abs((shifted.y-bar.y)-dy)<1);
    await p.mouse.up();
  };
  await drag(36);
  await settle();
  assert.deepEqual(await sheet.locator('.bar').boundingBox(),bar);
  await act(p,'ai:2');
  await drag(160);
  await sheet.waitFor({state:'detached'});
  assert.equal(await p.locator('#app .startMatch small').textContent(),'Каждый за себя · Профи');
  assert.equal(await p.evaluate(()=>document.activeElement.dataset.a),'setup');
  assert.equal(await p.locator('.dialogShade.lit').count(),0);
});

test('compact portrait · filters preserve focus and no controls overflow',async t=>{
  const p=await menu(t,'flight',320,568);
  await p.locator('#clubNav [data-a="go:profile"]').click();
  await finished(p);
  await act(p,'go:medals');
  await finished(p);
  const row=p.locator('.sectionHead .tabs');
  await row.evaluate(el=>window.filterRow=el);
  for(const id of [1,2,0]){
    await act(p,'achieve:'+id);
    assert.ok(await row.evaluate(el=>el===window.filterRow && el.scrollWidth===el.clientWidth &&
      el.querySelector('.pressed')===document.activeElement));
    assert.equal(await p.locator('#app .award').count(),id===1?0:12);
  }
  await p.locator('#clubNav [data-a="go:home"]').click();
  await finished(p);
  await act(p,'go:play');
  await finished(p);
  const bottom=await p.locator('#app .readRules').boundingBox();
  assert.ok(bottom.y+bottom.height<=(await p.locator('#clubNav').boundingBox()).y);
  await act(p,'setup');
  const info=await p.locator('.setupSheet').evaluate(el=>({
    overflow:el.scrollWidth-el.clientWidth,
    cropped:[...el.querySelectorAll('.tabs button')].some(b=>b.scrollWidth>b.clientWidth+1)
  }));
  assert.deepEqual(info,{overflow:0,cropped:false});
});
