// CHROMIUM=/usr/bin/chromium node tests/ij-frame-pacing.cjs --cpu=9 --size=320x568x2
// Optional --scene=play|deal|whole|opening|jokers|menu|panels|scores, --theme=club, IJ_WEB_ROOT.
// --cold applies the slowdown before navigation. --trace includes presentation times.
// --headed uses the selected display's clock. 12.5 ms is 1.5 refresh
// periods at 120 Hz, just as 25 ms is 1.5 periods at 60 Hz.
// With --scene=drag use --card-pixels=free --trace to follow the top edge during a swipe.
// With --scene=tap use --card-pixels=free to check the lift and start of the flight.
// With --scene=whole or --scene=deal use --card-pixels=busy or --card-pixels=free separately for visual checks.
// Use --scene=entry for a cold start from the club through the four-seat entrance.
// Use --scene=tap or --scene=drag separately for a cold solo turn with real card effects.
// Only count Chromium display events inside actual motion. The graphics stack,
// display clock and user input of a physical phone still require device tests.
// fps = presentations / active seconds. A 375 ms track covers 22.5 refresh
// periods at 60 Hz, so even a perfect trace can count 22 or 23 frames.
'use strict';
const assert = require('node:assert/strict');
const {existsSync,realpathSync,statSync} = require('node:fs');
const {resolve,sep} = require('node:path');
const {parseArgs} = require('node:util');
const {chromium} = require(process.env.IJ_PLAYWRIGHT || 'playwright');
const {values} = parseArgs({options:{
  cpu:{type:'string',default:'9'}, size:{type:'string',default:'320x568x2'},
  theme:{type:'string',default:'club'}, scene:{type:'string',default:'all'},
  'card-pixels':{type:'string'},cold:{type:'boolean'}, trace:{type:'boolean'}, headed:{type:'boolean'}
}});
const [width,height,deviceScaleFactor] = values.size.split('x').map(Number);
const rate = Number(values.cpu);
const scenes = ['deal','play','opening','jokers','menu','panels','scores','whole'];
const touch = ['tap','drag'].includes(values.scene);
const pixels = values['card-pixels'];
if (pixels!=null) {
  assert.ok(['busy','free'].includes(pixels));
  if (touch) assert.equal(pixels,'free');
  else assert.ok(['whole','deal'].includes(values.scene));
  assert.equal(values.theme,'club');
  assert.equal(values.size,'320x568x2');
}
const entry = values.scene==='entry';
if (touch || entry) scenes.push(values.scene);
assert.ok(values.scene === 'all' || scenes.includes(values.scene));
assert.ok(rate >= 1 && rate <= 20 && Number.isFinite(rate));
assert.match(values.size,/^\d+x\d+x\d+(?:\.\d+)?$/);
assert.ok(width > 0 && height > 0 && deviceScaleFactor > 0);
assert.ok(['club','trick','fan','flight'].includes(values.theme));

const root = realpathSync(process.env.IJ_WEB_ROOT || resolve(__dirname,'../iron-joker'));
const origin = 'https://club.test';
const effects = new Set(['game/audio/card-play.mp3','game/audio/card-foley.wav','game/audio/joker-hit.mp3']);
function local(route) {
  const request = route.request(), url = new URL(request.url());
  if (request.method() === 'GET' && url.origin === origin && url.pathname.startsWith('/iron-joker/')) {
    const relative = decodeURIComponent(url.pathname.slice('/iron-joker/'.length)) +
      (url.pathname.endsWith('/') ? 'index.html' : '');
    const file = resolve(root, relative);
    if (file.startsWith(root+sep) && statSync(file,{throwIfNoEntry:false})?.isFile() &&
        realpathSync(file).startsWith(root+sep) &&
        (!/\.(mp3|wav|ogg|flac|m4a|aac)$/i.test(relative) ||
          effects.has(relative))) {
      return route.fulfill({path:file});
    }
  }
  return route.abort();
}

// Four local human seats give the same input order without any network or bot delays.
function seed({theme,scene}) {
  const prefix = 'ij-club-070:guest:iron-joker.';
  localStorage.setItem(prefix+'muted','1');
  localStorage.setItem(prefix+'club-settings',JSON.stringify({theme}));
  if (scene === 'menu') return;
  if (scene === 'entry') {
    localStorage.setItem(prefix+'nickname','Тест');
    localStorage.setItem(prefix+'music','0');
    localStorage.setItem(prefix+'volume.music','0');
    if (!location.pathname.includes('/game/')) return;
    let n=16361;
    Math.random = ()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
    const sample = window.entrySample = {tracks:[],finished:false};
    window.addEventListener('animationstart',e=>{
      if (e.animationName!=='ij-dive') return;
      const list = e.target.getAnimations({subtree:true});
      const main = list.find(a=>a.animationName==='ij-dive');
      const seats = list.filter(a=>a.animationName==='ij-dive-seat');
      const {delay,duration} = main.effect.getTiming();
      sample.tracks.push({name:'dive',duration,start:main.startTime+delay,players:seats.length,
        clocks:seats.map(a=>a.startTime),screen:document.body.dataset.screen});
    });
    window.addEventListener('animationend',e=>{
      if (e.animationName==='ij-dive') sample.finished=true;
    });
    return;
  }
  if (scene === 'tap' || scene === 'drag') {
    localStorage.setItem(prefix+'music','0');
    localStorage.setItem(prefix+'volume.music','0');
    localStorage.setItem(prefix+'muted','0');
    document.addEventListener('DOMContentLoaded',()=>{
      let n=11;
      const game = JokerGame.create(500,()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296),
        'solo',['Я',null,null,null],'pro','default');
      JokerGame.next(game);
      JokerGame.next(game);
      JokerGame.bid(game,0,0);
      JokerGame.takeTimeline(game);
      game.players[0].avatar = 'face0';
      state = game;
    },{capture:true,once:true});
    return;
  }
  document.addEventListener('DOMContentLoaded',()=>{
    let n = scene === 'jokers' ? 9 : scene === 'panels' ? 5 : 16361;
    const random = () => (n = (Math.imul(n,1664525)+1013904223)>>>0)/4294967296;
    const game = JokerGame.create(500,random,'solo',['Аня','Борис','Вера','Глеб'],'novice','default');
    game.players.forEach((p,i)=>p.avatar = 'face'+i);
    const draw = JokerGame.takeTimeline(game);
    if (scene === 'whole') {
      // A real, scored third set. The next deal has no indicator or break
      // after twelve cards, and can reuse the idle animation reserve.
      let turns=0;
      while (game.round!==11 || game.phase!=='round') {
        if (++turns>1000) throw Error('Cannot reach the fourth set');
        if (['bid','play','trump'].includes(game.phase)) JokerGame.autoTurn(game,game.turn);
        else JokerGame.next(game);
        JokerGame.takeTimeline(game);
      }
      playingFrames = true;
      state = game;
      window.fixture = {game};
      return;
    }
    if (scene !== 'opening') JokerGame.next(game);
    const packet = scene === 'opening' ? draw : JokerGame.takeTimeline(game);
    const first = packet[0].state;
    state = scene === 'opening' ? game : {...first,players:first.players.map(p=>({...p,hand:[]}))};
    // The saved lottery already has its winner. On a cold start the
    // 240 ms auto-advance can run before fonts or the load event, starting
    // a second deal in the middle of the isolated opening replay.
    if (scene === 'opening') playingFrames = true;
    window.fixture = {game,packet};
  },{capture:true,once:true});
}

async function prepare(scene) {
  await document.fonts.ready;
  if (scene === 'menu') {
    await new Promise(r=>setTimeout(r,2000));
    return;
  }
  if (scene === 'tap' || scene === 'drag') {
    await TableCards.ready();
    await new Promise(r=>setTimeout(r,650));
    return;
  }
  playingFrames = true;
  menu();
  clearTimeout(advanceTimer);
  await TableCards.ready();
  await new Promise(r=>setTimeout(r,650));
  await TableMotion.run([],()=>{});
  if (scene === 'opening') {
    if (window.fixture.game.phase !== 'lottery') throw Error('Opening advanced before the replay');
    paint({...window.fixture.packet[0].state,lottery:[],firstDealer:null,dealer:null,leader:null,chooser:null});
  }
  if (!TableMotion.canSeek()) throw Error('Native clock missing. Cannot infer flight times from WAAPI.');
}

// Each interval uses the animation's actual startTime and delay, never the
// instant that the action was requested. No measurement loop runs on each frame.
async function exercise(scene) {
  const windows = [];
  const pause = ms=>new Promise(r=>setTimeout(r,ms));
  function watch(anim,name) {
    const {delay,duration} = anim.effect.getTiming();
    const row = {name,duration};
    windows.push(row);
    const read = ()=>{ if (Number.isFinite(anim.startTime)) row.start = anim.startTime+delay; };
    anim.ready.then(read,()=>{});
    anim.finished.then(read,()=>{});
    return row;
  }
  if (scene === 'menu') {
    const steps = ['rank','profile','/medals','/back','home','/rules','/settings','home','/play','/back','friends','home'];
    const game = document.getElementById('game');
    const click = el=>el.dispatchEvent(new MouseEvent('click',{detail:1,bubbles:true,cancelable:true}));
    async function dialog(action) {
      const button = game.querySelector('#app [data-a="'+action+'"]');
      if (!button) throw Error('Missing dialog button '+action);
      click(button);
      const panel = game.querySelector('#overlay .pop');
      for (const phase of ['In','Out']) {
        if (phase==='Out') click(panel.querySelector('.bar [data-a="close"]'));
        const track = panel.getAnimations().find(a=>a.constructor===Animation);
        if (!track) throw Error('Missing dialog animation '+action+phase);
        watch(track,action+phase);
        await track.finished;
        await pause(160);
      }
      if (panel.isConnected) throw Error('Stale dialog '+action);
    }
    for (const step of steps) {
      const id = step.replace('/','');
      const action = id === 'back' ? id : 'go:'+id;
      const button = document.querySelector((step.startsWith('/')?'#app':'#clubNav')+' [data-a="'+action+'"]');
      if (!button) throw Error('Missing action '+action);
      click(button);
      const tracks = game.getAnimations({subtree:true}).filter(a=>a.constructor===Animation &&
        !a.effect.target.closest('#clubNav'));
      const first = tracks[0], duration = first?.effect.getTiming().duration;
      const name = {640:'slide',780:'rise',1360:'curtain'}[duration];
      if (!name || !game.querySelector('.outgoing')) throw Error('Missing full motion for '+step);
      // In earlier releases the drapes were explicitly paused and scrubbed by JS.
      // Their later native startTime covers only the remainder of the transition.
      const manual = first.playState === 'paused';
      const at = performance.now();
      if (!manual) {
        const row = watch(first,name);
        if (name === 'rise') {
          // A header and a panel can settle before the shared clock ends.
          // Exclude a constant tail after the last moving element stops.
          let last = 0;
          for (const a of tracks) {
            const keys = a.effect.getKeyframes();
            for (const property of ['opacity','transform']) {
              const path = keys.filter(key=>property in key);
              for (let k=1;k<path.length;k++) {
                if (path[k][property]!==path[k-1][property]) last = Math.max(last,path[k].computedOffset);
              }
            }
          }
          if (last>0) row.duration *= last;
        }
      }
      await new Promise((resolve,reject)=>{
        const alarm = setTimeout(()=>reject(Error('Unfinished transition '+step)),7000);
        const observer = new MutationObserver(()=>{
          if (!game.querySelector('.outgoing')) {
            clearTimeout(alarm);
            observer.disconnect();
            resolve();
          }
        });
        observer.observe(game,{subtree:true,attributes:true,attributeFilter:['class'],childList:true});
      });
      if (manual) windows.push({name,start:at,duration:performance.now()-at});
      await pause(200);
      if (step==='profile') await dialog('edit');
      if (step==='/settings') {
        await dialog('deckList');
        await dialog('about');
      }
      if (step==='/play') await dialog('setup');
    }
    return windows;
  }
  const {game,packet} = window.fixture;
  state = game;
  if (scene === 'scores') {
    JokerGame.next(game);
    for (let i=0;i<4;i++) JokerGame.bid(game,0,game.turn);
    for (let i=0;i<4;i++) JokerGame.autoTurn(game,game.turn);
    JokerGame.next(game);
    JokerGame.takeTimeline(game);
    paint(game);
    await pause(300);
    // Both buttons are now available. Exercise the actual score sheet and
    // the previous trick, including the first, uncached render of each.
    for (const [id,open,close] of [['sheet','sheet-open','sheetOut'],['last-dialog','last-open',null]]) {
      const dialog = $(id);
      const motion = async name=>{
        const a = dialog.getAnimations().find(a=>!a.effect.pseudoElement &&
          (a.transitionProperty==='transform' || a.animationName==='ij-dialog-in'));
        if (!a) throw Error('No motion for '+name);
        watch(a,name);
        await a.finished;
      };
      $(open).click();
      await motion(id==='sheet'?'sheetIn':'lastTrick');
      await pause(140);
      dialog.querySelector('[data-close]').click();
      if (close) await motion(close);
      await pause(140);
      if (dialog.open) throw Error('Dialog still open: '+id);
    }
    return windows;
  }
  if (scene === 'panels') {
    const dialog = $('rules');
    for (const id of ['rules-open','display-open','menu-back','sound-open','menu-back','book-open','menu-back','close']) {
      (id === 'close'?dialog.querySelector('[data-close]'):$(id)).click();
      const tracks = dialog.getAnimations({subtree:true}).filter(a=>a.transitionProperty === 'transform');
      if (!tracks.length) throw Error('No panel animation for '+id);
      for (const a of tracks) watch(a, a.effect.target===dialog?'dialog':'pages');
      await Promise.all(tracks.map(a=>a.finished));
      await pause(140);
    }
    // The seeded player leads with a joker in hand. Open the real bid
    // and joker controls without including idle time for a decision.
    const paper=async name=>{
      const panel=$('decision');
      const track=panel.getAnimations().find(a=>a.animationName==='ij-paper-in');
      if (panel.hidden || !track) throw Error('Missing action panel '+name);
      watch(track,name);
      await track.finished;
      await pause(140);
    };
    JokerGame.next(game);
    if (game.phase!=='bid' || game.turn!==0) throw Error('Expected the first bid');
    playingFrames=false;
    present();
    await paper('bid');
    for (let i=0;i<4;i++) JokerGame.bid(game,0,game.turn);
    JokerGame.takeTimeline(game);
    present();
    await pause(180);
    const joker=document.querySelector('#hand .available.joker');
    if (!joker || game.turn!==0) throw Error('Expected a playable joker');
    joker.click();
    await paper('jokerChoice');
    return windows;
  }
  const native = Element.prototype.animate, play = Animation.prototype.play;
  let active;
  const seen = new WeakSet();
  function flight(node, a) {
    if (!node?.classList?.contains('card-flight') || seen.has(a)) return;
    seen.add(a);
    const cut = scene==='deal' && a.effect.getTiming().duration!==375;
    const row=watch(a,cut ? 'trump' : active);
    window.ijProof?.watch(a,row);
  }
  Element.prototype.animate = function(...args) {
    const a = native.apply(this,args);
    flight(this,a);
    return a;
  };
  // Previously compiled tracks launch via Animation.play(), bypassing
  // Element.animate(). Never count compilation as the start of a flight.
  if (scene==='whole') Animation.prototype.play = function(...args) {
    const result = play.apply(this,args);
    flight(this.effect?.target,this);
    return result;
  };
  const run = (name,events,options)=>{
    active = name;
    return TableMotion.run(events,e=>paint(e.state,e),options);
  };
  try {
    if (scene === 'opening') {
      await run('opening',packet,{stageLottery});
    } else if (scene === 'whole') {
      if (game.phase!=='round' || game.history.length!==12) throw Error('Expected 12 completed deals');
      JokerGame.next(game);
      await run('whole36',JokerGame.takeTimeline(game));
      if (game.set!==4 || document.querySelectorAll('#hand button').length!==9) throw Error('Incomplete full deal');
    } else if (scene === 'deal') {
      await run('first12',packet);
      await pause(TableMotion.gameDuration(TableMotion.revealPause(game)));
      JokerGame.next(game);
      await run('next24',JokerGame.takeTimeline(game));
      if (document.querySelectorAll('#hand button').length!==9) throw Error('Incomplete deal');
    } else {
      JokerGame.next(game);
      for (let i=0;i<4;i++) JokerGame.bid(game,0,game.turn);
      JokerGame.takeTimeline(game);
      paint(game);
      await pause(300);
      for (let r=0;r<(scene==='play'?2:1);r++) {
        for (let j=0;j<4;j++) {
          const seat = game.turn, choices = JokerGame.legalCards(game);
          const joker = scene==='jokers' && choices.find(c=>c.suit===-1);
          const mode = joker ? (j===0?'high':'low') : null;
          const card = joker || choices.find(c=>c.suit!==-1);
          JokerGame.play(game,card.id,mode,mode && !j ? 1 : null,seat);
          await run(mode || (seat===0?'own':'opponent'),JokerGame.takeTimeline(game));
          paint(game);
        }
        const collectSeat = game.winner;
        JokerGame.next(game);
        await run('pickup',JokerGame.takeTimeline(game),{collectSeat});
        paint(game);
      }
    }
    return windows;
  } finally {
    Element.prototype.animate = native;
    if (scene==='whole') Animation.prototype.play = play;
  }
}

// A saved lead with the actual solo worker, first audio unlock and touch path.
// Do not call TableMotion.run here. The application owns the first move.
async function gesture(page,client,scene) {
  const target = await page.evaluate(traceFinger=>{
    const button = document.querySelector('#hand .available[data-card-id="0-10"]');
    if (!button) throw Error('The recorded lead is not playable');
    const r = button.getBoundingClientRect(), y = Math.round(r.top+.48*r.height), xs = [];
    for (let x=Math.ceil(r.left);x<r.right;x++) {
      if (document.elementFromPoint(x,y)?.closest('.card')===button) xs.push(x);
    }
    if (!xs.length) throw Error('No reachable point on the card');
    const native = Element.prototype.animate;
    const test = window.turnSample = {flights:[],collected:0,contact:0,inputs:0,poses:[],offsets:[]};
    if (traceFinger) test.contacts=[];
    function writeY(offset) {
      if (offset===(test.offsets.at(-1)??0)) return;
      test.poses.push(performance.now());
      test.offsets.push(offset);
    }
    window.addEventListener('touchstart',e=>{
      if(e.isTrusted){ test.contact++; test.pressed=e.timeStamp; }
    },{capture:true,once:true,passive:true});
    window.addEventListener('touchend',e=>{
      if(e.isTrusted) test.heldMs=e.timeStamp-test.pressed;
    },{capture:true,once:true,passive:true});
    // Exclude the initial press, audio unlock and the time until release.
    // Record only the continuous stroke delivered to this card, separately
    // from its subsequent free flight and the bots' replies.
    button.addEventListener('touchmove',e=>{
      if (e.isTrusted && button.classList.contains('dragging')) {
        test.inputs++;
        if (traceFinger) test.contacts.push([e.timeStamp,e.changedTouches[0].clientY-y]);
      }
    },{passive:true});
    Element.prototype.animate = function(...args) {
      const a = native.apply(this,args);
      // A displayed frame can still contain the previous pose. Observe the
      // game's actual Y seeks without reading computed styles on every frame.
      if (this===button && args[1]?.composite==='add' && args[0][0]?.transform?.startsWith('translateY(')) {
        const time = Object.getOwnPropertyDescriptor(Animation.prototype,'currentTime');
        // Older versions seek to the neutral midpoint when attaching the
        // track, then seek to the first real offset in the same task. Neither
        // that setup write nor a repeated position is a change in the grip.
        const neutral = args[1].duration/2;
        Object.defineProperty(a,'currentTime',{...time,set(value) {
          time.set.call(this,value);
          writeY(value-neutral);
        }});
      }
      // Count the target once, not the intermediate pixels the compositor
      // produces. Capture the visible grip separately in the screenshot run.
      if (this===button && this.classList.contains('dragging') &&
          args[0]?.length===2 && args[0][1].transform?.startsWith('translate3d(')) {
        writeY(parseFloat(args[0][1].transform.split(',')[1]));
        test.interpolated=(test.interpolated||0)+1;
      }
      if (!this.classList.contains('card-flight')) return a;
      const {delay,duration} = a.effect.getTiming();
      const id = this.querySelector('.card')?.dataset.cardId;
      const name = duration===400 ? 'pickup' : id==='0-10' ? 'own' : 'opponent';
      const row = {name,duration,id};
      test.flights.push(row);
      a.ready.then(()=>{ if (Number.isFinite(a.startTime)) row.start=a.startTime+delay; },()=>{});
      if (name==='pickup') a.finished.then(()=>{test.collected++;},()=>{});
      return a;
    };
    return {x:xs[Math.floor(xs.length/2)],y};
  },!!pixels && scene==='drag');
  const send = (type,dy=0)=>client.send('Input.dispatchTouchEvent',{type,
    touchPoints:type==='touchEnd'?[]:[{x:target.x,y:target.y+dy,id:1,radiusX:4,radiusY:4}]});
  const down = send('touchStart');
  if (scene==='tap') {
    // A cold CPU-throttled renderer may take over 220 ms to acknowledge
    // touchStart. Waiting for that reply before lifting the finger turns
    // the intended tap into a genuine inspection. Dispatch on our clock.
    await Promise.all([down,new Promise(resolve=>setTimeout(resolve,60)).then(()=>send('touchEnd'))]);
  } else {
    await down;
    // One second of 120 Hz input. Never block the next input sample on
    // a browser round trip. Chromium may coalesce samples on a busy CPU.
    const pending=[], start=performance.now();
    for (let i=1;i<=120;i++) {
      const delay=start+i*1000/120-performance.now();
      if (delay>0) await new Promise(done=>setTimeout(done,delay));
      pending.push(send('touchMove',-108*i/120));
    }
    await Promise.all(pending);
    await send('touchEnd');
  }
  await page.waitForFunction(tap=>turnSample.collected>=4 || (tap && turnSample.heldMs>=220),
    scene==='tap',{timeout:22000,polling:150});
  const turn = await page.evaluate(()=>({...turnSample,left:state.players[0].hand.length}));
  assert.equal(turn.contact,1);
  if(scene==='tap') assert.ok(turn.heldMs>0 && turn.heldMs<220,'Expected a tap, got '+turn.heldMs+' ms');
  assert.equal(turn.left,8);
  const last = turn.flights.findLastIndex(t=>t.name==='pickup');
  const tracks = turn.flights.slice(0,last+1);
  if(scene==='tap') {
    tracks[0].heldMs=turn.heldMs;
    if (pixels) tracks[0].pressed=turn.pressed;
  }
  assert.equal(tracks[0].name,'own','First flight missing or rendered by the fallback clock');
  assert.ok(tracks[0].duration>0 && (scene==='drag' ? tracks[0].duration<375 : tracks[0].duration===375));
  const cards = tracks.filter(t=>t.name==='pickup').map(t=>t.id);
  assert.equal(new Set(cards).size,4);
  assert.ok(cards.includes('0-10'));
  assert.equal(new Set(tracks.filter(t=>t.name==='opponent').map(t=>t.id)).size,3);
  if (scene==='drag') {
    const {poses,inputs,offsets}=turn, start=poses[0], duration=poses.at(-1)-start;
    assert.ok(inputs>1 && duration>0,'No continuous Y samples for the selected card');
    assert.equal(poses.length,offsets.length);
    assert.ok(offsets.every((y,i)=>Number.isFinite(y) && y!==(i?offsets[i-1]:0)),
      'Position trace includes a stationary seek');
    tracks.unshift({name:'finger',start,duration,inputs,poses,offsets,
      interpolated:turn.interpolated||0,contacts:turn.contacts});
  }
  return tracks;
}

function summarize(frames,tracks) {
  const rows = [];
  for (const name of new Set(tracks.map(t=>t.name))) {
    const all = tracks.filter(t=>t.name===name).sort((a,b)=>a.start-b.start);
    const periods = [];
    for (const {start,duration} of all) {
      assert.ok(Number.isFinite(start) && duration>0, 'Missing animation clock for '+name);
      const end = start+duration, last = periods.at(-1);
      if (last && last.end>=start) last.end = Math.max(last.end,end);
      else periods.push({start,end});
    }
    let count=0, ms=0;
    const gaps = [];
    for (const {start,end} of periods) {
      const inside = frames.filter(t=>t>=start && t<end);
      ms += end-start;
      count += inside.length;
      // Bound gaps at either edge by the portion inside the flight.
      const stamps = [start,...inside,end];
      for (let i=1;i<stamps.length;i++) gaps.push(stamps[i]-stamps[i-1]);
    }
    gaps.sort((a,b)=>a-b);
    rows.push({name,tracks:all.length,segments:periods.length,ms:Math.round(ms),frames:count,
      fps:+(1000*count/ms).toFixed(2),p95ms:+gaps[Math.ceil(gaps.length*.95)-1].toFixed(2),
      maxMs:+gaps.at(-1).toFixed(2),over12_5:gaps.filter(d=>d>12.5).length,
      over25:gaps.filter(d=>d>25).length,over50:gaps.filter(d=>d>50).length});
  }
  return rows;
}

// The navigation resets the document clock. Resolve NavigationStart on
// the destination and keep only the table entrance, never the loading gap.
async function enterTable(page) {
  await page.locator('#app [data-a="launch:bots"]').tap({timeout:60000});
  await page.waitForFunction(()=>window.entrySample?.finished,null,{timeout:65000,polling:120});
  const {tracks,theme} = await page.evaluate(()=>({
    tracks:entrySample.tracks,theme:document.documentElement.dataset.theme
  }));
  assert.equal(theme,values.theme);
  assert.equal(tracks.length,1);
  const [table]=tracks;
  assert.equal(table.players,4);
  assert.equal(table.screen,'game');
  assert.equal(table.duration,560);
  assert.ok(Number.isFinite(table.start) && table.start>0);
  assert.ok(table.clocks.every(t=>Math.abs(t-table.start)<.1));
  return tracks;
}

async function measure(browser,scene) {
  const ctx = await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width,height},
    deviceScaleFactor,isMobile:true,hasTouch:true});
  try {
    await ctx.routeWebSocket('**/*',ws=>ws.close());
    await ctx.route('**/*',local);
    await ctx.addInitScript(seed,{theme:values.theme,scene});
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror',err=>{
      // Cross-document transitions are optional on WebViews. The actual
      // table and its four seats must animate even if the snapshot is skipped.
      if (entry && err.name==='InvalidStateError' && !err.stack && err.message.includes('ViewTransition opt-in disabled')) return;
      errors.push(err.message);
    });
    const client = await ctx.newCDPSession(page);
    // A Chrome window includes its toolbar, even in new headless mode. If
    // only the outer bounds match the phone, Viz can discard frames whose
    // only damage is near the bottom edge (e.g. a trick won by seat zero).
    // Keep Playwright's mobile viewport, DPR and all flight geometry intact.
    const {windowId} = await client.send('Browser.getWindowForTarget');
    await client.send('Browser.setContentsSize',{windowId,width,height});
    const cold = !!values.cold || touch || entry;
    if (cold) await client.send('Emulation.setCPUThrottlingRate',{rate});
    const assets = new Set();
    if (touch) page.on('response',r=>{
      const name = new URL(r.url()).pathname.split('/').pop();
      if (r.ok() && ['foley.js','card-play.mp3','joker-hit.mp3'].includes(name)) assets.add(name);
    });
    if (entry) {
      await page.goto(origin+'/iron-joker/',{timeout:75000});
      await page.evaluate(()=>document.fonts.ready);
      await page.locator('#app [data-a="go:play"]').tap({timeout:25000});
      await page.locator('#app [data-a="launch:bots"]').waitFor({timeout:25000});
      await page.waitForFunction(()=>!document.querySelector('#game .outgoing'),null,{timeout:25000});
    } else {
      await page.goto(origin+'/iron-joker/'+(scene==='menu'?'index.html':'game/index.html?club=solo&motion=full'));
      await page.evaluate(prepare,scene);
    }
    const viewport = await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]);
    assert.deepEqual(viewport,[width,height,deviceScaleFactor],'Changed mobile viewport');
    const version = await page.locator('meta[name=application-version]').getAttribute('content');
    if (!cold) await client.send('Emulation.setCPUThrottlingRate',{rate});
    await client.send('Performance.enable');
    const {metrics} = await client.send('Performance.getMetrics');
    let start = metrics.find(m=>m.name==='NavigationStart').value*1000;
    const frames = [], shots = [];
    const probe = pixels && require(touch ? './ij-touch-pixels.cjs' : './ij-deal-pixels.cjs');
    if (probe) await page.evaluate(probe.setup,pixels);
    client.on('Tracing.dataCollected',({value})=>{
      for (const e of value) {
        if (e.name==='Display::FrameDisplayed') frames.push(e.ts/1000);
        if (probe && e.name==='Screenshot' && e.args?.snapshot) shots.push([e.ts/1000,e.args.snapshot]);
      }
    });
    await client.send('Tracing.start',{categories:'-*,benchmark,disabled-by-default-devtools.timeline.frame'+
      (probe?',disabled-by-default-devtools.screenshot':''),
      transferMode:'ReportEvents'});
    const tracks = entry ? await enterTable(page) : touch ? await gesture(page,client,scene) : await page.evaluate(exercise,scene);
    if (entry) {
      const {metrics} = await client.send('Performance.getMetrics');
      start = metrics.find(m=>m.name==='NavigationStart').value*1000;
      assert.equal(await page.locator('meta[name=application-version]').getAttribute('content'),version);
      assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]),viewport);
    }
    if (touch) assert.equal(assets.size,3,'Missing packed card sounds or one of the two MP3 effects');
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const complete = new Promise(done=>client.once('Tracing.tracingComplete',done));
    await client.send('Tracing.end');
    await complete;
    let used=0;
    for (const timestamp of frames) if (timestamp>=start) frames[used++]=timestamp-start;
    frames.length=used;
    assert.deepEqual(errors,[]);
    assert.ok(tracks.length && frames.length,'Missing animations or display trace');
    if (probe) {
      await client.send('Emulation.setCPUThrottlingRate',{rate:1});
      return await probe.verify({page,tracks,shots,frames,start,mode:pixels,trace:values.trace,
        scene,version,chromium:browser.version(),size:values.size,cpu:rate});
    }
    // The shade reaches zero at 94.5%. By then all ten folds are
    // outside the clipped stage. Preserve the full reversible clock for
    // inspection, but never count its stationary tail as a missed frame.
    if (scene==='menu') for (const track of tracks) {
      if (track.name!=='curtain' || track.duration!==1360) continue;
      track.timelineMs=track.duration;
      track.duration*=.945;
    }
    const rows = summarize(frames.sort((a,b)=>a-b),tracks);
    if (scene==='drag') {
      const {inputs,poses,duration}=tracks[0];
      const gaps=poses.slice(1).map((t,i)=>t-poses[i]).sort((a,b)=>a-b);
      Object.assign(rows[0],{inputs,poses:poses.length,updatesHz:+(1000*gaps.length/duration).toFixed(2),
        poseP95ms:+gaps[Math.ceil(gaps.length*.95)-1].toFixed(2),poseMaxMs:+gaps.at(-1).toFixed(2)});
    }
    if (entry) assert.ok(frames.at(-1)>=tracks[0].start+tracks[0].duration,'Incomplete display clock');
    const expected = {entry:{dive:1},deal:{first12:12,next24:24,trump:4},whole:{whole36:36},play:{own:2,opponent:6,pickup:8},
      tap:{own:1,pickup:4},drag:{finger:1,own:1,pickup:4},opening:{opening:11},jokers:{low:2,high:1},
      menu:{slide:5,rise:4,curtain:3,editIn:1,editOut:1,deckListIn:1,deckListOut:1,
        aboutIn:1,aboutOut:1,setupIn:1,setupOut:1},
      panels:{dialog:2,pages:12,bid:1,jokerChoice:1},scores:{sheetIn:1,sheetOut:1,lastTrick:1}};
    for (const [name,n] of Object.entries(expected[scene])) {
      assert.equal(rows.find(row=>row.name===name)?.tracks,n,scene+' / '+name);
    }
    console.log(JSON.stringify({scene,version,chromium:browser.version(),size:values.size,cpu:rate,cold,headed:!!values.headed,
      theme:values.theme,rows,...(values.trace ? {frames,tracks} : {})}));
  } finally { await ctx.close(); }
}

(async()=>{
  const executablePath = process.env.CHROMIUM || process.env.IJ_HEADLESS ||
    [chromium.executablePath(),'/usr/bin/chromium','/usr/bin/google-chrome'].find(existsSync);
  const browser = await chromium.launch({executablePath,headless:!values.headed,args:['--disable-background-networking',
    '--no-pings','--disable-sync','--enable-gpu','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    for (const scene of scenes) if (values.scene==='all' || values.scene===scene) await measure(browser,scene);
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
