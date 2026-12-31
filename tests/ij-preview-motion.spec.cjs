// Test the same single-file playtest a player opens, including its offline CSP.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {join} = require('node:path');
const {pathToFileURL} = require('node:url');
const {tmpdir} = require('node:os');

test('offline mobile preview · actual bid, joker, won trick, sheet and return', {timeout:90000},async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,offline:true});
  page.setDefaultTimeout(11000);
  const errors=[],network=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message.slice(0,200))});
  page.on('request',req=>{if(/^https?:/.test(req.url()))network.push(req.resourceType())});
  const file=join(process.env.RUNNER_TEMP || tmpdir(),'Iron-Joker-Motion-Test.html');
  // Managed test browsers can disable file: navigation. Keep the exact
  // bundled HTML, CSP and offline context when exercising it in memory.
  if (process.env.IJ_PREVIEW_IN_MEMORY==='1') {
    await page.setContent(require('node:fs').readFileSync(file,'utf8'));
  } else await page.goto(pathToFileURL(file).href);
  const frame=page.frameLocator('#preview');
  const tap=s=>frame.locator(s).tap();
  await tap('#app [data-a="go:play"]');
  await tap('#app [data-a="launch:bots"]');
  const measured=await frame.locator('#fps-enabled').isChecked();
  if (measured) {
    await frame.locator('#game[data-phase="lottery"]').waitFor();
  }
  const bid=frame.locator('[data-bid="3"]');
  await bid.waitFor({timeout:measured?45000:11000});
  // The same seeded draw must survive a worker handoff at the trump cut.
  const ids=await frame.locator('#hand .card[data-card-id]').evaluateAll(cards=>cards.map(c=>c.dataset.cardId).sort());
  assert.deepEqual(ids,['0-11','0-6','1-6','1-7','2-14','3-12','3-14','3-8','3-9']);
  assert.ok(await bid.isEnabled(),'the opening bids must leave 3 legal');
  await tap('[data-bid="3"]');
  const joker=frame.locator('#hand .available[data-card-id="0-6"]');
  await joker.waitFor();
  const point=await joker.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    for(let i=1;i<9;i++){
      const x=rect.width*i/10,y=rect.height/2;
      if(el.contains(document.elementFromPoint(rect.x+x,rect.y+y)))return {x:rect.x+x,y:rect.y+y};
    }
  });
  assert.ok(point,'a tap must reach the exposed joker');
  await page.touchscreen.tap(point.x,point.y);
  await tap('#actions [data-joker-mode="high"]');
  await frame.locator('.seat[data-player="0"] .stat-won').filter({hasText:'1'}).waitFor();
  await frame.locator('#seats .slot .card').first().waitFor({state:'detached'});
  assert.equal(await frame.locator('#hand .card').count(),8);
  await tap('#sheet-open');
  await frame.locator('#sheet[open]').waitFor();
  await tap('#sheet [data-close]');
  await tap('#rules-open');
  if (measured) {
    await tap('#display-open');
    const stats=frame.locator('#perf-flights');
    await stats.waitFor();
    const values=()=>stats.evaluate(body=>Array.from(body.rows,tr=>Array.from(tr.cells,td=>td.textContent)));
    const rows=await values();
    assert.deepEqual(rows.map(row=>row[0]),['Жребий','Раздача','Козырь','Ход','Взятка']);
    for (const row of rows) {
      assert.ok(row.slice(1).every(value=>Number.isFinite(Number(value))),row.join(' '));
      assert.ok(Number(row[1])>0,row.join(' '));
    }
    await tap('#perf-reset');
    assert.ok((await values()).every(row=>row.slice(1).every(value=>value==='—')));
    await tap('#menu-back');
  }
  await tap('#restart');
  await tap('#solo-leave-confirm');
  await frame.locator('#app .lobby').waitFor();
  await tap('#app [data-a="go:settings"]');
  await tap('#app [data-a="deckList"]');
  const chooser=frame.locator('#deck-choices');
  await chooser.waitFor();
  assert.equal(await chooser.locator('.deck-option').count(),4);
  const samples=await chooser.locator('.deck-illustration').evaluateAll(els=>Promise.all(els.map(async el=>{
    const src=getComputedStyle(el).backgroundImage.slice(5,-2);
    const img=new Image();
    img.src=src;
    await img.decode();
    return (src.startsWith('blob:')||src.startsWith('data:image/'))&&img.naturalWidth>0;
  })));
  assert.ok(samples.length===9&&samples.every(Boolean),'all three other decks must decode offline');
  await tap('#deck-choices [data-deck-id="atlas"]');
  await frame.locator('#app .deck-picker [data-edition="atlas"]').first().waitFor();
  assert.deepEqual(network,[]);
  assert.deepEqual(errors,[]);
});

test('offline preview · inaccessible blob URLs still allow fonts, artwork, effects and the bot worker', {timeout:30000}, async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},offline:true,serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(/^https?:/.test(req.url()))errors.push(req.resourceType())});
  // Some offline WebViews expose createObjectURL but cannot load even
  // same-document blobs. Revoke the probe immediately to force that path.
  await page.evaluate(()=>{
    const create=URL.createObjectURL.bind(URL);
    URL.createObjectURL=blob=>{
      const url=create(blob);
      URL.revokeObjectURL(url);
      return url;
    };
  });
  const file=join(process.env.RUNNER_TEMP || tmpdir(),'Iron-Joker-Motion-Test.html');
  await page.setContent(require('node:fs').readFileSync(file,'utf8'));
  const app=page.frameLocator('#preview').locator('#app .lobby');
  await app.waitFor({timeout:12000});
  const loaded=await app.evaluate(async()=>{
    const urls=parent.previewURLs;
    if (!Object.values(urls).every(url=>url.startsWith('data:'))) return false;
    const print=new Image();
    print.src=urls['game/art/decks/atlas-diamonds.webp'];
    await print.decode();
    await document.fonts.ready;
    const audio=await fetch(urls['game/audio/card-play.mp3']).then(r=>r.arrayBuffer());
    const worker=new Worker(parent.previewWorker);
    try{
      const ready=await new Promise((resolve,reject)=>{
        worker.onmessage=e=>resolve(e.data.ready);
        worker.onerror=()=>reject(Error('Offline worker failed to load'));
      });
      return ready && print.naturalWidth>0 && audio.byteLength>0 &&
        [...document.fonts].some(font=>font.status==='loaded');
    }finally{worker.terminate()}
  });
  assert.equal(loaded,true);
  assert.deepEqual(errors,[]);
});
