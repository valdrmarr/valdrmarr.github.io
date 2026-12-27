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
const snapshots=async(p)=>p.evaluate(()=>{
  function go(id){
    document.querySelector('#clubNav [data-a="go:'+id+'"]').dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
  }
  go('rank');go('friends');go('profile');go('friends');
  const results=['#app .page','#clubNav i','.outgoing'].map(s=>{
    const a=document.querySelector(s).getAnimations().find(a=>a.constructor===Animation);
    return {duration:a.effect.getTiming().duration, moved:a.effect.getKeyframes().some(f=>!!f.transform)};
  });
  return {results,old:document.querySelectorAll('.outgoing').length,
    unsafe:document.querySelectorAll('.outgoing:not([inert]), .outgoing [id]').length};
});

for (const [theme,w,h] of [['club',390,844],['fan',844,390],['flight',360,720],['trick',1366,768]]){
  test(theme+' '+w+'×'+h+' · interrupted navigation, settings and modal focus', async t=>{
    const p=await menu(t,theme,w,h);
    const snap=await snapshots(p);
    assert.deepEqual(snap,{results:Array(3).fill({duration:220,moved:true}),old:1,unsafe:0});
    await finished(p);
    assert.equal(await current(p),'go:friends');
    assert.equal(await p.locator('#app h1').textContent(),'Друзья');
    await p.locator('#clubNav [data-a="go:home"]').click();
    await finished(p);
    await act(p,'go:play');
    await finished(p);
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
    assert.equal(await p.locator('#app [data-a=setup] small').textContent(),'Пара на пару · Профи');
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
  assert.deepEqual(snap.results,Array(3).fill({duration:140,moved:false}));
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
