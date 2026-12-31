// Run with Node, Playwright and Chromium: node --test tests/ij-table-motion.spec.cjs
// Exercise the real table, renderer and rule engine. All requests stay local.
const {before, after, test} = require('node:test');
const assert = require('node:assert/strict');
const {existsSync, statSync} = require('node:fs');
const {resolve, sep} = require('node:path');
const {chromium} = require('playwright');

const root = resolve(__dirname, '../iron-joker');
const origin = 'https://table.test';
let browser;
before(async () => {
  const executablePath = process.env.CHROMIUM || [chromium.executablePath(),
    '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  browser = await chromium.launch({executablePath});
});
after(() => browser?.close());

async function openTable(t, {landscape, os, user}) {
  const page = await browser.newPage({
    viewport: landscape ? {width:844, height:390} : {width:390, height:844},
    reducedMotion: os ? 'reduce' : 'no-preference', serviceWorkers:'block'
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !url.pathname.startsWith('/iron-joker/')) return route.abort();
    const path = resolve(root, '.' + url.pathname.slice('/iron-joker'.length));
    return statSync(path, {throwIfNoEntry:false})?.isFile()
      ? route.fulfill({path}) : route.fulfill({status:404});
  });
  await page.goto(origin + '/iron-joker/game/index.html?club=bots&motion=' + (user ? 'reduced' : 'full'));
  await page.evaluate(async () => {
    stopTableAnimations();
    await document.fonts.ready;
    window.log = {hits:[], shakes:[], flights:[], digits:[], panels:[]};
    const impact = TableFeedback.impact;
    TableFeedback.impact = (...args) => {
      log.hits.push(args);
      return impact(...args);
    };
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      const frames = animation.effect.getKeyframes();
      if (this.matches('.game-shell')) log.shakes.push(frames.map(f => {
        const {m41, m42} = new DOMMatrix(f.transform);
        return [m41, m42];
      }));
      if (this.matches('.card-flight')) {
        const {m41, m42} = new DOMMatrix(frames.at(-1).transform);
        log.flights.push([m41 + this.offsetWidth/2, m42 + this.offsetHeight/2, animation.effect.getTiming().duration]);
      }
      if (this.matches('.stat-bid, .stat-won, #sheet-total')) log.digits.push(this.id || this.className);
      return animation;
    };
    $('decision').addEventListener('animationstart', e => {
      if (e.target === $('decision')) log.panels.push(e.target.dataset.panel);
    });
  });
  assert.equal(await page.evaluate(() => TableMotionPrefs.reduced()), !!(os || user));
  assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), os || user ? 'reduced' : 'full');
  return page;
}

async function playTrick(page, seat) {
  return page.evaluate(async seat => {
    // The last player holds a joker in each fixture. Give the other seats
    // legal non-joker moves so a high joker wins this trick unambiguously.
    let seed = seat === 0 ? 5 : 3;
    state = JokerGame.create(500, () => (seed = seed * 16807 % 2147483647) / 2147483647,
      'solo', ['Алан', 'Давид', 'Артур', 'Анна'], 'novice');
    JokerGame.next(state);
    JokerGame.next(state);
    for (let i=0; i<3; i++) JokerGame.bid(state, 1, state.turn);
    enterGame();
    present();
    const settle = () => Promise.all($('decision').getAnimations().filter(a => !a.effect.pseudoElement).map(a => a.finished));
    await settle();
    JokerGame.bid(state, 1, seat);
    await runTimeline();
    for (let i=0; i<3; i++) {
      const card = JokerGame.legalCards(state).find(c => c.suit !== -1);
      JokerGame.play(state, card.id, null, null, state.turn);
    }
    present();
    const joker = JokerGame.legalCards(state).find(c => c.suit === -1);
    if (seat === 0) {
      choose(joker);
      await settle();
      pendingJoker = null;
    }
    JokerGame.play(state, joker.id, 'high', null, seat);
    await runTimeline();
    clearTimeout(advanceTimer);
    const winner = state.winner;
    const rect = document.querySelector('.seat[data-player="' + winner + '"] .avatar').getBoundingClientRect();
    const target = [rect.x + rect.width/2, rect.y + rect.height/2];
    log.flights.length = 0;
    JokerGame.next(state);
    await runTimeline(winner);
    return {...log, winner, target, won:state.players[seat].won,
      leftover:document.querySelectorAll('.card-flight, #seats .slot .card').length};
  }, seat);
}

for (const opts of [{}, {landscape:true}, {os:true}, {user:true}]) {
  const quiet = !!(opts.os || opts.user);
  const name = opts.os ? 'OS reduced' : opts.user ? 'player reduced' : opts.landscape ? 'away, landscape' : 'home, portrait';
  test('high joker, pickup and score sheet — ' + name, {timeout:45000}, async t => {
    const page = await openTable(t, opts);
    const seat = opts.landscape ? 3 : 0;
    const result = await playTrick(page, seat);
    assert.equal(result.winner, seat);
    assert.equal(result.won, 1);
    assert.equal(result.leftover, 0);
    assert.deepEqual(result.hits, [[true, !quiet, 'high']]);
    assert.equal(result.shakes.length, quiet ? 0 : 1);
    assert.equal(result.flights.length, quiet ? 0 : 4);
    assert.equal(result.digits.filter(c => c === 'stat-bid').length, 1);
    assert.equal(result.digits.filter(c => c === 'stat-won').length, 1);
    if (!quiet) {
      assert.deepEqual(result.shakes[0].slice(0,3), [[0,0],[-2,2],[1.5,-1]]);
      assert.deepEqual(result.shakes[0].at(-1), [0,0]);
      for (const [x,y,ms] of result.flights) {
        assert.equal(ms, 400);
        const [tx,ty] = result.target;
        assert.ok(Math.hypot(x-tx,y-ty) < 2, 'each card must land on the winner');
      }
      if (seat === 0) assert.deepEqual(result.panels, ['bid', 'joker']);
    }

    const sheet = page.locator('#sheet');
    // Capture on the actual open/close mutation. A remote round trip can
    // outlast an entire 100 ms transition on a busy runner.
    await sheet.evaluate(el => {
      new MutationObserver((changes,observer) => {
        if(!el.open)observer.disconnect();
        const effects = el.getAnimations().filter(a => a.transitionProperty && !a.effect.pseudoElement);
        const result = Object.fromEntries(effects.map(a => [a.transitionProperty, a.effect.getTiming().duration]));
        window.sheetTransition = Promise.all(effects.map(a => a.finished)).then(() => result);
      }).observe(el,{attributes:true,attributeFilter:['open']});
    });
    const transition = () => sheet.evaluate(() => window.sheetTransition);
    await page.locator('#sheet-open').click();
    const opening = await transition();
    assert.equal(opening.opacity, quiet ? 140 : 260);
    assert.equal(opening.transform, quiet ? undefined : 260);
    assert.equal(await sheet.locator('#history tbody').count(), 5);
    await page.keyboard.press('Escape');
    const closing = await transition();
    assert.equal(closing.opacity, quiet ? 100 : 160);
    assert.equal(closing.transform, quiet ? undefined : 160);
    assert.equal(await sheet.isVisible(), false);
    await page.locator('#sheet-open').click();
    await sheet.locator('[data-close]').click();
    await sheet.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(() => document.activeElement.id), 'sheet-open');

    // Finish the deal through the engine, playing only the score timeline.
    // Repainting identical values must not replay the numeric accent.
    const score = await page.evaluate(async () => {
      for (let i=1; i<state.count; i++) {
        for (let j=0; j<4; j++) JokerGame.autoTurn(state, state.turn);
        JokerGame.next(state);
      }
      await runTimeline();
      present();
      return {points:state.players[0].points, display:$('sheet-total').textContent,
        accents:log.digits.filter(c => c === 'sheet-total').length};
    });
    assert.notEqual(score.points, 0);
    assert.equal(score.display, String(score.points).replace('-', '−'));
    assert.equal(score.accents, 1);
  });
}

test('a late audio cue does not make a native deal poll every frame', {timeout:15000}, async t => {
  const page = await openTable(t, {});
  const result = await page.evaluate(async () => {
    let n = 16361;
    state = JokerGame.create(500, () => (n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296,
      'solo', ['Аня','Борис','Вера','Глеб'], 'novice', 'default');
    JokerGame.takeTimeline(state);
    JokerGame.next(state);
    const packet = JokerGame.takeTimeline(state).filter(e=>e.type==='deal');
    playingFrames = true;
    enterGame();
    paint({...packet[0].state,players:packet[0].state.players.map(p=>({...p,hand:[]}))});
    await TableCards.ready();
    await TableMotion.run([],()=>{});
    const frames = window.TableFrames;
    let sounds = 0, requests = 0;
    TableFeedback.scheduleDeal = () => false;
    TableFeedback.deal = () => {
      if (++sounds!==1) return;
      // Make the first cue span two further 87 ms deadlines, with the
      // entire packet already submitted to the compositor.
      const until = performance.now()+205;
      while (performance.now()<until) {}
    };
    window.TableFrames = {...frames,request(callback) {
      if (sounds && sounds<packet.length) requests++;
      return frames.request(callback);
    }};
    try {
      await TableMotion.run(packet,e=>paint(e.state,e));
      return {sounds,requests,native:TableMotion.canSeek(),hand:$('hand').childElementCount};
    } finally { window.TableFrames=frames; }
  });
  assert.deepEqual(result,{sounds:12,requests:0,native:true,hand:3});
});

test('split deals reuse detached, unlabelled backs only in their own edition', {timeout:26000}, async t => {
  const page = await openTable(t, {});
  const result = await page.evaluate(async () => {
    let n = 16361;
    const random=()=>(n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296;
    const animate = Element.prototype.animate, backs = [], samples = {};
    Element.prototype.animate = function(keys,options) {
      if (this.matches('.card-flight') && options.duration===375) {
        const back=this.querySelector('.flat-flight > .card-back:only-child');
        if (back) backs.push(back);
        // Retain a detached copy of one delayed wrapper of each type.
        // Seeking a live track would change the very deal under test.
        const key=back?'back':'face';
        if (options.delay>0 && options.fill==='none' && !samples[key]) {
          samples[key]={node:this.cloneNode(false), keys, options};
        }
      }
      return animate.call(this,keys,options);
    };
    async function deal(first,edition) {
      if (first) {
        state = JokerGame.create(500,random,'solo',['Аня','Борис','Вера','Глеб'],'novice',edition);
        JokerGame.takeTimeline(state);
      }
      JokerGame.next(state);
      const packet = JokerGame.takeTimeline(state).filter(e=>e.type==='deal');
      if (first) {
        playingFrames=true;
        enterGame();
        paint({...packet[0].state,players:packet[0].state.players.map(p=>({...p,hand:[]}))});
        await TableCards.ready();
        await TableMotion.run([],()=>{});
      }
      await TableMotion.run(packet,e=>paint(e.state,e));
      return backs.splice(0);
    }
    try {
      const first = await deal(true,'default'), second = await deal(false);
      const hand = $('hand').childElementCount;
      const changed = await deal(true,'atlas');
      function poses({node,keys,options}) {
        const {delay,duration}=options;
        node.style.visibility='hidden';
        document.body.append(node);
        const copy=new Animation(new KeyframeEffect(node,keys,options),document.timeline);
        try {
          return [-1,50,duration-1,duration+1].map(dt=>{
            copy.currentTime=delay+dt;
            const size=node.getBoundingClientRect();
            return [size.width>0 && size.height>0,Number(getComputedStyle(node).opacity)];
          });
        } finally { copy.cancel();node.remove(); }
      }
      return {back:poses(samples.back),face:poses(samples.face),
        hand,first:new Set(first).size,second:new Set(second).size,changed:new Set(changed).size,
        reused:second.filter(b=>first.includes(b)).length,
        clean:[...first,...second,...changed].every(b=>!b.isConnected && !b.dataset.cardId),
        fresh:changed.every(b=>b.dataset.edition==='atlas' && !second.includes(b))};
    } finally { Element.prototype.animate = animate; }
  });
  const {back,face,...reuse}=result;
  assert.deepEqual(reuse,{hand:9,first:9,second:18,changed:9,reused:9,clean:true,fresh:true});
  assert.deepEqual(face,[[false,1],[true,1],[true,1],[false,1]]);
  assert.deepEqual([back[0],back[1],back[3]],[[false,1],[true,1],[false,1]]);
  assert.ok(back[2][0] && back[2][1]>=.079 && back[2][1]<1,'a back fades only before landing');
});

test('pickup reuses matching prints and respects a deck reprinted in place', {timeout:25000}, async t => {
  const page = await openTable(t, {});
  const result = await page.evaluate(async () => {
    let n = 16361;
    state = JokerGame.create(500, () => (n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296,
      'solo', ['Аня','Борис','Вера','Глеб'], 'novice', 'default');
    JokerGame.next(state);
    JokerGame.next(state);
    for (let i=0; i<4; i++) JokerGame.bid(state,0,state.turn);
    JokerGame.takeTimeline(state);
    playingFrames = true;
    enterGame();
    paint(state);
    await TableCards.ready();
    await TableMotion.run([],()=>{});
    const animate = Element.prototype.animate, played = new Map(), pickups = [];
    Element.prototype.animate = function(keys, options) {
      if (this.matches('.card-flight')) {
        const print = this.querySelector('.card'), id = print.dataset.cardId;
        if (options.duration === 375) played.set(id, print);
        if (options.duration === 400) {
          pickups.push({same:played.get(id)===print, deck:print.dataset.edition,
            flat:this.querySelector('.flat-flight')?.childElementCount, pose:print.style.transform});
        }
      }
      return animate.call(this,keys,options);
    };
    try {
      for (let i=0; i<4; i++) {
        const card = JokerGame.legalCards(state).find(c=>c.suit!==-1);
        JokerGame.play(state,card.id,null,null,state.turn);
        await TableMotion.run(JokerGame.takeTimeline(state),e=>paint(e.state,e));
      }
      // Retain the same slot elements and independently change one print.
      const face = document.querySelector('#seats .slot .card');
      const card = state.trick.find(e=>e.card.id===face.dataset.cardId).card;
      const reprint = TableCards.create(card,{deck:'atlas'});
      face.dataset.edition = reprint.dataset.edition;
      face.replaceChildren(...reprint.childNodes);
      await TableMotion.run([],()=>{},{collectSeat:state.winner});
      return {plays:played.size,pickups,left:document.querySelectorAll('.card-flight').length};
    } finally { Element.prototype.animate = animate; }
  });
  assert.equal(result.plays,4);
  assert.equal(result.pickups.length,4);
  assert.equal(result.pickups.filter(c=>c.same).length,3);
  assert.equal(result.pickups.find(c=>!c.same).deck,'atlas');
  assert.ok(result.pickups.every(c=>c.flat===1 && c.pose==='none'));
  assert.equal(result.left,0);
});

// A slow capture listener (for example, the first audio unlock in a WebView)
// must not turn a brief contact into a long press. Exercise the browser's
// pointer + touch event sequence and a real restored, locally controlled hand.
async function openTouchTable(t) {
  const page = await browser.newPage({viewport:{width:320,height:568}, isMobile:true,
    hasTouch:true, deviceScaleFactor:2, offline:true, serviceWorkers:'block'});
  const errors=[];
  t.after(async()=>{await page.close();assert.deepEqual(errors,[])});
  page.on('pageerror',e=>errors.push(e.message));
  await page.routeWebSocket('**/*',ws=>ws.close());
  await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin || !u.pathname.startsWith('/iron-joker/') ||
       route.request().method()!=='GET')return route.abort();
    const file=resolve(root,'.'+u.pathname.slice('/iron-joker'.length));
    return file.startsWith(root+sep) && statSync(file,{throwIfNoEntry:false})?.isFile()
      ? route.fulfill({path:file}):route.abort();
  });
  await page.addInitScript(()=>{
    localStorage.setItem('ij-club-070:guest:iron-joker.muted','1');
    document.addEventListener('DOMContentLoaded',()=>{
      let n=11;
      const game=JokerGame.create(500,()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296),
        'solo',['Аня','Борис','Вера','Глеб'],'novice','default');
      JokerGame.next(game);
      JokerGame.next(game);
      for(let i=0;i<4;i++)JokerGame.bid(game,0,game.turn);
      JokerGame.takeTimeline(game);
      state=game;
    },{capture:true,once:true});
  });
  await page.goto(origin+'/iron-joker/game/index.html?club=solo&motion=full');
  await page.waitForFunction(()=>TableMotion.canSeek() && document.querySelectorAll('#hand .available').length===9,
    null,{timeout:4500});
  const target=await page.evaluate(async()=>{
    await document.fonts.ready;
    await TableCards.ready();
    const button=[...document.querySelectorAll('#hand .available')].find((el,i)=>
      i>=2 && !el.classList.contains('joker'));
    const r=button.getBoundingClientRect(),y=Math.round(r.top+.48*r.height),points=[];
    for(let x=Math.ceil(r.left);x<r.right;x++){
      if(document.elementFromPoint(x,y)?.closest('.card')===button)points.push(x);
    }
    if(!points.length)throw Error('Card must be reachable');
    return {id:button.dataset.cardId,x:points[Math.floor(points.length/2)],y};
  });
  const client=await page.context().newCDPSession(page);
  const start=()=>client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:target.x,y:target.y,id:1}]});
  const end=()=>client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const move=(dx,dy)=>client.send('Input.dispatchTouchEvent',{type:'touchMove',
    touchPoints:[{x:target.x+dx,y:target.y+dy,id:1}]});
  return {page,target,client,start,move,end};
}

// The input test selects the fast path independently of the time taken
// by assertions and CDP round trips. Do not change the animation timeline,
// event timestamps, timers or frame measurements.
async function burst(page) {
  await page.evaluate(()=>{
    const now=performance.now();
    if(cardGesture)cardGesture.lastDraw=now;
    performance.now=()=>now;
  });
  return ()=>page.evaluate(()=>{ delete performance.now; });
}

test('320×568 · trusted tap survives a delayed touchend, hold still inspects', {timeout:20000}, async t => {
  const {page,target,client,start,move,end}=await openTouchTable(t);
  // Start vertically, add the other axis and return to the starting X.
  // Cancel the drag without a move or a residual scroll before the hold.
  await start();
  const resume=await burst(page);
  await move(0,-42);
  await page.waitForFunction(()=>cardGesture?.drawnY===-42);
  // Web Animations converts the millisecond clock to seconds and back.
  const axes=()=>page.evaluate(()=>[0,1].map(i=>{
    const t=cardGesture.axes[i]?.currentTime;
    return t==null?null:+t.toFixed(6);
  }));
  assert.deepEqual(await axes(),[null,8192-42]);
  await move(13,-66);
  await page.waitForFunction(()=>cardGesture?.drawnX===13);
  assert.deepEqual(await axes(),[8192+13,8192-66]);
  await move(0,-80);
  await page.waitForFunction(()=>cardGesture?.drawnY===-80);
  assert.deepEqual(await axes(),[8192,8192-80]);
  await resume();
  await client.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  await page.waitForFunction(()=>!cardGesture&&!document.querySelector('#hand .dragging'));
  await page.evaluate(()=>Promise.allSettled(document.querySelector('#hand')
    .getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations===1).map(a=>a.finished)).then(()=>{}));
  assert.deepEqual(await page.evaluate(()=>[state.trick.length,scrollX,scrollY]),[0,0,0]);
  await start();
  await page.locator('#hand .inspecting').waitFor({timeout:2000});
  await end();
  assert.equal(await page.evaluate(()=>state.trick.length),0);
  await page.waitForFunction(()=>!cardGesture&&!document.querySelector('#hand .dragging'));
  await page.evaluate(async id=>{
    await Promise.allSettled(document.querySelector('#hand').getAnimations({subtree:true})
      .filter(a=>a instanceof CSSTransition).map(a=>a.finished));
    // Check the real first transform, including the duration of the
    // complete tap flight. The card must not drop to the resting fan.
    const card=document.querySelector('#hand [data-card-id="'+id+'"]');
    const r=card.getBoundingClientRect();
    const rest=r.top+r.height/2;
    const animate=Element.prototype.animate;
    window.takeoffs=[];
    Element.prototype.animate=function(keys,timing) {
      const result=animate.call(this,keys,timing);
      if(this.matches('.card-flight') && this.querySelector('[data-card-id="'+id+'"]')) {
        const pose=new DOMMatrix(keys[0].transform);
        const start=pose.m42+parseFloat(this.style.height)/2;
        takeoffs.push({rise:rest-start,tilt:pose.b,duration:timing.duration});
      }
      return result;
    };
    window.addEventListener('touchend',()=>{
      const until=performance.now()+265;
      while(performance.now()<until){} // Stall this one event, with no intervening timer.
    },{capture:true,once:true});
  },target.id);
  await page.touchscreen.tap(target.x,target.y);
  await page.waitForFunction(()=>!playingFrames && state.trick.length===1,null,{timeout:4500});
  assert.deepEqual(await page.evaluate(()=>state.trick.map(e=>e.card.id)),[target.id]);
  assert.equal(await page.locator('#hand button').count(),8);
  const flights=await page.evaluate(()=>takeoffs);
  assert.equal(flights.length,1);
  assert.equal(flights[0].duration,375);
  assert.ok(flights[0].rise>5,'the card must leave from its lifted position');
  assert.ok(Math.abs(flights[0].tilt)<.001,'the button is straight at takeoff');
});

test('sound notice and early Joker preserve space for the status line', async t => {
  const page=await openTable(t,{});
  for(const [width,height] of [[320,568],[568,320]]){
    await page.setViewportSize({width,height});
    const result=await page.evaluate(()=>{
      $('rules-open').click();
      $('sound-open').click();
      const panel=$('rules').querySelector('[data-menu-page=sound]');
      const status=panel.querySelector('.musicStatus');
      status.textContent='Изменения сохранены';
      status.hidden=false;
      const margins=[...panel.children].map(el=>getComputedStyle(el).marginBlock);
      $('menu-back').click();
      $('display-open').click();
      const orientation=$('rules').querySelector('.orientation-setting');
      const title=orientation.querySelector(':scope > span');
      const note=orientation.querySelector('.orientation-note');
      const captions=[true,false].map(hidden=>{
        note.hidden=hidden;
        return getComputedStyle(title).display!=='none';
      });
      $('rules').close();
      const button=document.createElement('button');
      button.className='slam-action';
      button.textContent='Джокер сверху';
      $('dock-actions').replaceChildren(button);
      const label=$('status').parentElement;
      const wrap=getComputedStyle(label).overflowWrap;
      button.remove();
      return {margins,captions,wrap};
    });
    assert.deepEqual(result.margins,Array(5).fill('0px'));
    assert.deepEqual(result.captions,[true,width<480]);
    assert.equal(result.wrap,'anywhere');
  }
});

test('sparse touch samples · settle on the finger before a diagonal release', {timeout:24000}, async t=>{
  const {page,target,client,start,move,end}=await openTouchTable(t);
  async function stroke(){
    await start();
    for(let i=0;i<8;i++){
      const x=i*3, y=-24-i*13;
      if(i) await page.waitForTimeout(45);
      await move(x,y);
      await page.waitForFunction(([x,y])=>cardGesture?.drawnX===x && cardGesture.drawnY===y,[x,y]);
    }
  }
  await stroke();
  // A fast burst after a slow diagonal must restore both independent
  // tracks even if the horizontal coordinate has stopped changing.
  const pose=()=>page.evaluate(()=>TableMotion.releasePose(cardGesture.node).pose);
  await page.evaluate(()=>cardGesture.glide.finish());
  const before=await pose();
  const resume=await burst(page);
  for(let i=1;i<=5;i++){
    const dy=-115-i;
    await move(21,dy);
    await page.waitForFunction(y=>cardGesture?.drawnY===y,dy);
  }
  const after=await pose();
  await resume();
  assert.ok(Math.abs(after.x-before.x)<.05 && Math.abs(after.y-before.y+5)<.05);
  await client.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  await page.waitForFunction(()=>!cardGesture && !document.querySelector('#hand .dragging'));
  await page.evaluate(()=>Promise.allSettled(document.querySelector('#hand')
    .getAnimations({subtree:true}).map(a=>a.finished)).then(()=>{}));
  assert.deepEqual(await page.evaluate(()=>[state.trick.length,scrollX,scrollY]),[0,0,0]);
  await stroke();
  const grip=await page.evaluate(id=>{
    const button=document.querySelector('#hand [data-card-id="'+id+'"]');
    const step=button.getAnimations().find(a=>a.effect.getKeyframes()
      .at(-1).transform?.startsWith('translate3d('));
    if(!step)throw Error('Missing intermediate motion on a sparse stroke');
    const pose=()=>TableMotion.releasePose(button).pose;
    step.pause();
    step.currentTime=step.effect.getTiming().duration;
    const final=pose();
    step.currentTime=0;
    const first=pose();
    // Freeze the compositor at the start of its last step. A release
    // here still needs to reach the actual finger on both axes.
    window.starts=[];
    const animate=Element.prototype.animate;
    Element.prototype.animate=function(keys,timing){
      const anim=animate.call(this,keys,timing);
      if(this.matches('.card-flight') && this.querySelector('[data-card-id="'+id+'"]')){
        const m=new DOMMatrix(keys[0].transform);
        starts.push({x:m.m41+parseFloat(this.style.width)/2,
          y:m.m42+parseFloat(this.style.height)/2,ms:timing.duration});
      }
      return anim;
    };
    window.held=button;
    return {final,first};
  },target.id);
  assert.ok(grip.first.x<grip.final.x && grip.first.y>grip.final.y);
  await end();
  await page.waitForFunction(()=>!playingFrames && state.trick.length===1,null,{timeout:5000});
  const [ids,poses,residue]=await page.evaluate(()=>[state.trick.map(v=>v.card.id),starts,
    [held.style.transform,held.classList.contains('dragging'),held.getAnimations().length]]);
  assert.deepEqual(ids,[target.id]);
  assert.deepEqual(residue,['',false,0]);
  assert.equal(poses.length,1);
  assert.ok(poses[0].ms>0 && poses[0].ms<375);
  assert.ok(Math.hypot(poses[0].x-grip.final.x,poses[0].y-grip.final.y)<.05,'drag left its release point');
});

test('320×568 · a touch at the lower edge must play the same card', {timeout:20000}, async t=>{
  const {page,client,end}=await openTouchTable(t);
  // Chromium may hit-test again for the click following a touch. If the
  // button leaves the grip too early the click can play its neighbour.
  const point=await page.evaluate(()=>{
    const cards=[...document.querySelectorAll('#hand button.available')];
    for (const card of cards.slice(2,-2)) {
      if (card.classList.contains('joker')) continue;
      const rect=card.getBoundingClientRect(),xs=[];
      const y=Math.min(innerHeight-3,Math.floor(rect.bottom)-3);
      for(let x=Math.ceil(rect.left);x<rect.right;x++){
        if(document.elementFromPoint(x,y)?.closest('.card')===card)xs.push(x);
      }
      if(xs.length<9)continue;
      window.edgePress=[];
      for (const type of ['touchstart','touchend','click']) {
        window.addEventListener(type,e=>edgePress.push({
          type,at:e.timeStamp,id:e.target.closest('.card')?.dataset.cardId,trusted:e.isTrusted
        }),{capture:true,passive:true,once:true});
      }
      return {id:card.dataset.cardId,x:xs[Math.floor(xs.length/2)],y};
    }
    throw Error('No exposed lower edge in the restored fan');
  });
  const down=client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y,id:1}]});
  // Give a 120 ms lift enough time to finish while staying below the hold.
  await page.waitForTimeout(132);
  await Promise.all([down,end()]);
  await page.waitForFunction(()=>edgePress.length===3);
  const events=await page.evaluate(()=>edgePress);
  assert.deepEqual(events.map(e=>e.type),['touchstart','touchend','click']);
  assert.ok(events.every(e=>e.trusted&&e.id===point.id),JSON.stringify(events));
  const duration=events[1].at-events[0].at;
  assert.ok(duration>0&&duration<220,'this contact must be a tap');
  await page.waitForFunction(()=>!playingFrames&&state.trick.length===1,null,{timeout:5000});
  assert.deepEqual(await page.evaluate(()=>state.trick.map(e=>e.card.id)),[point.id]);
});

test('score sheet · keep the scroll position when reversing a high refresh dismissal', {timeout:19000}, async t=>{
  const {page}=await openTouchTable(t);
  const outcomes=await page.evaluate(async()=>{
    const scroller=document.querySelector('#sheet-scroll'), sheet=document.querySelector('#sheet');
    const frames=window.TableFrames;
    const wait=()=>Promise.allSettled(sheet.getAnimations().map(a=>a.finished));
    const records=[];
    for(const [high,gutter,quiet] of [[false,false,false],[true,false,false],[true,true,false],[true,false,true]]){
      window.TableFrames={...frames,highRefresh:high};
      document.documentElement.dataset.motion=quiet?'reduced':'full';
      scroller.style.borderRight=gutter?'2px solid transparent':'';
      document.querySelector("#sheet-open").focus();
      document.querySelector('#sheet-open').click();
      await wait();
      const pos=()=>[scroller.scrollTop,scroller.clientWidth,scroller.clientHeight];
      scroller.scrollTop=78;
      const open=getComputedStyle(scroller).overflowY, before=pos();
      sheet.close();
      const closed=getComputedStyle(scroller).overflowY, during=pos();
      const focused=document.activeElement.id==='sheet-open';
      document.querySelector('#sheet-open').click();
      await wait();
      const after=getComputedStyle(scroller).overflowY;
      scroller.scrollTop=78;
      records.push({high,gutter,quiet,attr:scroller.hasAttribute("data-overlay-scroll"),motion:document.documentElement.dataset.motion,open,closed,after,before,during,again:pos(),focused});
      sheet.close();
      await wait();
    }
    window.TableFrames=frames;
    return records;
  });
  for(const [index,item] of outcomes.entries()){
    assert.equal(item.open,'auto');
    assert.equal(item.closed,index===1?'hidden':'auto',JSON.stringify(outcomes));
    assert.equal(item.after,'auto');
    assert.ok(item.focused);
    assert.equal(item.before[0],78);
    assert.deepEqual(item.during,item.before);
    assert.deepEqual(item.again,item.before);
  }
});
