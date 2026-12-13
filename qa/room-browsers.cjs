const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const {once} = require('node:events');
const { chromium, webkit } = require('playwright');
const origin = process.env.GAME_ORIGIN || 'http://127.0.0.1:4173';
const dir = path.resolve(__dirname, '../trick-table');
const root = process.env.PREVIEW_URL || origin + '/trick-table/';
const errors = [];

// Serve the page over real HTTP. A fulfilled navigation has no network
// address in Chromium, which can block the subsequent loopback requests.
async function serveGame(api) {
  const {hostname,port} = new URL(origin);
  assert.equal(hostname,'127.0.0.1');
  const mime = {'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
    '.html':'text/html; charset=utf-8','.webp':'image/webp','.svg':'image/svg+xml',
    '.woff2':'font/woff2','.png':'image/png','.wav':'audio/wav','.mp3':'audio/mpeg'};
  const site = http.createServer(async (req,res)=>{
    try {
      const u = new URL(req.url,origin);
      if (!u.pathname.startsWith('/trick-table/')) {res.writeHead(404).end();return;}
      const file = path.resolve(dir,decodeURIComponent(u.pathname.slice('/trick-table/'.length)) || 'index.html');
      if (!file.startsWith(dir+path.sep)) {res.writeHead(404).end();return;}
      let body = await fs.readFile(file);
      if (file===path.join(dir,'index.html')) {
        body = body.toString().replace(/data-relay="[^"]*"/,'data-relay="'+api+'"');
      }
      res.writeHead(200,{'Content-Type':mime[path.extname(file)] || 'application/octet-stream'}).end(body);
    } catch {res.writeHead(404).end();}
  });
  site.listen(Number(port),hostname);
  await once(site,'listening');
  return site;
}

async function run() {
  const server = process.env.ROOM_RELAY_URL || process.env.PREVIEW_URL ? null : await (await import('./local-worker.mjs')).serveRelay(origin);
  const site = process.env.PREVIEW_URL ? null : await serveGame(process.env.ROOM_RELAY_URL || server.url);
  const launch = process.env.LOCAL_BROWSER ? { executablePath: '/usr/bin/chromium', args:['--no-sandbox'] } : {};
  const chrome = await chromium.launch(launch);
  const safari = process.env.LOCAL_BROWSER ? chrome : await webkit.launch();
  const pages = [];
  async function createClient(browser, width) {
    const context = await browser.newContext({hasTouch:true, isMobile:true, viewport:{ width, height:844 }});
    const page = await context.newPage();
    page.setDefaultTimeout(18000);
    pages.push(page);
    page.on('pageerror', err => errors.push(err.stack));
    page.on('requestfailed', req=>console.warn('Failed',new URL(req.url()).pathname,req.failure()?.errorText));
    page.on('response', r=> {
      const pathname = new URL(r.url()).pathname;
      if (r.status()>=400 && !pathname.startsWith('/v1/')) errors.push(pathname+' '+r.status());
      if (r.status()>=400) console.warn('HTTP',r.status(),pathname);
    });
    await page.addInitScript(()=>localStorage.setItem('iron-joker.card-motion','reduced'));
    return page;
  }
  async function waitForRoom(page) {
    await page.locator('#room-wait').waitFor({state:'visible'});
    return page.locator('#room-code').innerText();
  }
  async function hostRoom(page, name, custom=false) {
    await page.goto(root);
    await page.locator('#friends-open').tap();
    await page.fill('#room-nick',name);
    if (custom) {
      for (const [field,v] of [['format','pairs'],['difficulty','novice'],['penalty','800']]) {
        await page.locator('input[name="room-'+field+'"][value="'+v+'"]').evaluate(el=>el.click());
      }
      await page.locator('#room-deck-picker').tap();
      await page.locator('#deck-catalog [data-deck-id="atlas"]').tap();
    }
    await page.locator('#room-submit').tap();
    const code = await waitForRoom(page);
    assert.match(code,/^R[A-Z2-9]{8}$/);
    return code;
  }
  async function summary(page) {
    return page.evaluate(()=>({
      status:document.querySelector('#room-feedback')?.textContent, room:document.querySelector('#room-connection')?.textContent,
      screen:document.body.dataset.screen,phase:window.TableRooms && state?.phase, waiting:playingFrames,
      step:document.querySelector('#status')?.textContent
    })).catch(e=>String(e));
  }
  try {
    const host = await createClient(chrome,393);
    const guest = await createClient(safari,375);
    const third = await createClient(chrome,360);
    await hostRoom(guest,'Коста');
    await guest.locator('#room-back').tap();
    await guest.locator('#room-leave-confirm').tap();
    await guest.locator('#setup').waitFor({state:'visible'});
    console.log('Mobile guest successfully created and closed a room.');
    const code = await hostRoom(host,'Влад',true);
    const invite = await host.evaluate(()=>{let answer; const off=TableRooms.on(s=>answer=s.room.inviteLink);off();return answer;});
    assert.equal(new URL(invite).searchParams.get('room'), code);
    await guest.goto(invite);
    assert.equal(await guest.inputValue('#room-code-input'), code);
    await guest.fill('#room-nick','Алан');
    await guest.locator('#room-submit').tap();
    assert.equal(await waitForRoom(guest),code);
    await third.goto(root);
    await third.locator('#friends-open').tap();
    await third.locator('#room-mode-join').evaluate(el=>el.click());
    await third.fill('#room-nick','Зарина');
    await third.fill('#room-code-input',code.toLowerCase());
    await third.locator('#room-submit').tap();
    assert.equal(await waitForRoom(third),code);
    for (const p of pages) {
      await p.waitForFunction(()=>document.querySelector('#room-occupancy').textContent==='3 из 4');
      const room = await p.evaluate(()=>{let room; const off=TableRooms.on(s=>room=s.room);off();return room;});
      assert.equal(room.penalty,800);
      assert.equal(room.format,'pairs');
      assert.equal(room.deckId,'atlas');
      assert.equal(room.difficulty,'novice');
      assert.deepEqual(room.seats.slice(0,3).map(s=>s.name),['Влад','Зарина','Алан']);
    }
    console.log('Two guests joined by link and code, team, deck and penalty are synchronized.');
    await host.locator('#room-start').tap();
    for (const p of pages) {
      await p.waitForFunction(()=>state?.online && state.players[0].hand.length===9 && !playingFrames,null,{timeout:75000});
    }
    const hands=await Promise.all(pages.map(page=>page.evaluate(()=>state.players.map(p=>p.hand))));
    const ids=hands.flatMap(hand=>hand[0].map(c=>c.id));
    assert.equal(new Set(ids).size,27);
    for(const hand of hands) assert.ok(hand.slice(1).flat().every(c=>c===null));
    console.log('27 unique cards, every other player hand concealed.');
    let guestMoved=false;
    for(let i=0;i<4;i++) {
      const ordered=await Promise.all(pages.map(page=>page.evaluate(()=>state.phase==='bid' && state.turn===0)));
      const active=pages[ordered.findIndex(Boolean)];
      if(!active)break;
      const before = await active.evaluate(()=>online.room.gameRevision);
      await active.locator('button.bid-option:not(:disabled)').first().tap();
      for(const p of pages) await p.waitForFunction(prev=>online?.room.gameRevision>prev && !playingFrames,before);
      if(active===guest)guestMoved=true;
    }
    assert.ok(guestMoved,'Mobile guest must get a real turn');
    await Promise.all(pages.map(p=>p.waitForFunction(()=>state.phase==='play' && !playingFrames)));
    // A fan overlaps by design. Tap the exposed portion of a legal card,
    // as a player would, instead of using a scripted game action.
    const played = new Set();
    for (let i=0;i<3;i++) {
      const turns = await Promise.all(pages.map(p=>p.evaluate(()=>state.turn===0)));
      const active = pages[turns.findIndex(Boolean)];
      assert.ok(active && !played.has(active),'The first trick must give each guest one turn');
      await active.waitForFunction(()=>onlineReady() && !playingFrames);
      const card = await active.evaluate(()=>{
        for (const legal of JokerGame.legalCards(state).filter(c=>c.suit!==-1)) {
          const button = document.querySelector('#hand button.available[data-card-id="'+legal.id+'"]');
          if (!button) continue;
          const rect = button.getBoundingClientRect();
          const y = Math.round(rect.top + rect.height*.60);
          for(let x=Math.ceil(rect.left+4);x<rect.right-3;x+=2) {
            if (document.elementFromPoint(x,y)?.closest('button')===button) {
              return {x,y,id:legal.id,rev:online.room.gameRevision};
            }
          }
        }
      });
      assert.ok(card,'No exposed legal card');
      await active.touchscreen.tap(card.x,card.y);
      await Promise.all(pages.map(p=>p.waitForFunction(({id,rev})=>
        online.room.gameRevision>rev && !playingFrames &&
        [...state.trick,...state.roundTricks.flatMap(t=>t.cards)].some(entry=>entry.card.id===id),card)));
      played.add(active);
    }
    const remaining = await guest.evaluate(()=>state.players[0].hand.map(c=>c.id));
    assert.equal(remaining.length,8);
    console.log('All three clients played by touch and saw the same cards.');
    const who = await guest.evaluate(()=>state.players[0].name);
    await guest.reload();
    await guest.locator('#setup').waitFor({state:'visible'});
    await guest.locator('#continue').tap();
    await guest.waitForFunction(()=>state?.online && !playingFrames && online?.status==='ready');
    assert.equal(await guest.evaluate(()=>state.players[0].name),who);
    assert.equal(await guest.evaluate(()=>online.room.seat),2);
    assert.deepEqual(await guest.evaluate(()=>state.players[0].hand.map(c=>c.id)),remaining);
    console.log('Guest acted, reloaded and recovered the correct seat.');
    await host.locator('#restart').tap();
    await host.locator('#room-leave-confirm').tap();
    for (const p of [guest,third]) await p.waitForFunction(()=>!TableRooms.saved());
    console.log('Explicit host exit closed the table on both guests.');
    assert.deepEqual(errors,[]);
  } catch(e) {
    console.error(await Promise.all(pages.map(summary)),errors);
    throw e;
  } finally {
    await Promise.all([...new Set([chrome,safari])].map(b=>b.close()));
    site?.close();
    server?.close();
  }
}
run().catch(e=>{ console.error(e);process.exit(1); });
