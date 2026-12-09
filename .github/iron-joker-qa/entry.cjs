'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright-core');
const base = process.env.GAME_URL || 'http://127.0.0.1:8173/trick-table/';
const saveKey = 'trick-table.match.v1';
const roomKey = 'iron-joker.room.v1';
async function shown(page, id) { await page.locator('#' + id).waitFor({state:'visible'}); }
async function hidden(page, id) { assert.equal(await page.locator('#' + id).isVisible(), false, id + ' is visible'); }
async function checkLobby(page) {
  await page.waitForFunction(() => document.body.dataset.screen === 'lobby');
  await shown(page,'setup');await hidden(page,'game');await hidden(page,'friends-room');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'horizontal overflow');
}
async function checkContinue(page) {
  await shown(page,'continue');
  assert.equal((await page.locator('#continue').innerText()).trim(),'Продолжить игру');
}
async function quiet(page) {
  assert.equal(await page.evaluate(() => window.qaPeerCreations),0,'network already started on splash');
  assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some(r => r.name.includes('peerjs'))),false);
}
async function saved(page, key) {return page.evaluate(k => JSON.parse(sessionStorage.getItem(k)),key);}
async function projection(page) {
  return page.evaluate(() => ({ round:state.round,phase:state.phase,seat:online.room.seat,
    code:online.room.code,hand:state.players[0].hand.map(c=>c.id),trick:state.trick,
    players:state.players.map(p=>[p.name,p.points,p.bid,p.won]),history:state.history,revision:online.room.gameRevision }));
}
async function run(browser) {
  const ctx=await browser.newContext({viewport:{width:360,height:740},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  await ctx.addInitScript(installPeerTransport);
  const errors=[];const track=p=>p.on('pageerror',e=>errors.push(e.message));
  const host=await ctx.newPage();track(host);host.setDefaultTimeout(11000);
  await host.goto(base);await checkLobby(host);await hidden(host,'continue');await quiet(host);
  await host.locator('#start').click();await shown(host,'game');
  await host.locator('#restart').click();await checkLobby(host);await checkContinue(host);
  await host.locator('#start').click();await shown(host,'restart-dialog');
  await host.locator('#restart-dialog [data-close]').click();await checkLobby(host);
  const fixture = await host.evaluate(() => {
    let seed=5;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
    const s=JokerGame.create(1000,rng,'pairs');
    for(let i=0;i<800;i++) {
      JokerGame.takeTimeline(s);
      if (s.round >= 1 && s.phase === 'reveal') {localStorage.setItem('trick-table.match.v1',JSON.stringify(s));return JSON.parse(JSON.stringify(s));}
      if (s.phase === 'bid') JokerGame.bid(s,JokerGame.legalBids(s)[0]);
      else if (s.phase === 'trump') JokerGame.chooseTrump(s,0);
      else if (s.phase === 'play') {
        const c=JokerGame.legalCards(s)[0];
        JokerGame.play(s,c.id,c.suit===-1?'high':undefined,c.suit===-1&&!s.trick.length?0:undefined);
      } else JokerGame.next(s);
    }throw Error('No mid-match reveal found');
  });
  assert(fixture.history.length && fixture.players.some(p=>p.points!==0));
  await host.reload();await checkLobby(host);await checkContinue(host);await quiet(host);
  await host.waitForTimeout(3800);
  assert.deepEqual(await host.evaluate(k=>JSON.parse(localStorage.getItem(k)),saveKey),fixture,'save changed behind splash');
  await host.locator('#continue').click();await shown(host,'game');
  const actual = await host.evaluate(()=>JSON.parse(JSON.stringify(state)));
  assert.deepEqual(actual,fixture,'resumed phase, hands, order, scores and history must exactly match');
  await host.locator('#restart').click();await checkLobby(host);
  await host.locator('#start').click();await host.locator('#confirm').click();await shown(host,'game');
  assert.equal(await host.evaluate(()=>state.round),0);
  await host.locator('#restart').click();await checkLobby(host);
  console.log('PASS cold launch, new-game confirmation, reload without hidden auto-turns, exact solo recovery, return to lobby');

  await host.locator('#friends-open').click();
  await host.locator('#room-nick').fill('Хозяин');await host.locator('#room-submit').click();
  await shown(host,'room-wait');const code=(await host.locator('#room-code').innerText()).trim();
  assert.match(code,/^[A-Z2-9]{8}$/);
  const guest=await ctx.newPage();track(guest);guest.setDefaultTimeout(11000);
  await guest.goto(base+'?room='+code);await checkLobby(guest);await quiet(guest);
  assert.match(await guest.locator('#friends-open').innerText(),/приглашению/i);
  await guest.locator('#friends-open').click();
  await shown(guest,'room-code-input');assert.equal(await guest.locator('#room-code-input').inputValue(),code);
  await quiet(guest);await guest.locator('#room-nick').fill('Гость');await guest.locator('#room-submit').click();
  await shown(guest,'room-wait');await host.locator('#room-start').click();
  await shown(host,'game');await shown(guest,'game');
  // Wait for a human decision, where neither browser may advance the game unattended.
  await host.waitForFunction(()=>!playingFrames && ['trump','bid','play'].includes(state?.phase),{},{timeout:32000});
  await guest.waitForFunction(()=>!playingFrames && ['trump','bid','play'].includes(state?.phase),{},{timeout:20000});
  const guestBefore=await projection(guest),hostBefore=await projection(host);
  const guestStored=await saved(guest,roomKey);
  await guest.reload();await checkLobby(guest);await checkContinue(guest);await quiet(guest);
  assert.equal((await saved(guest,roomKey)).credential.id,guestStored.credential.id);
  await guest.locator('#continue').click();await shown(guest,'game');
  assert.deepEqual(await projection(guest),guestBefore,'guest seat, hand or match changed on rejoin');
  const hostStored=await saved(host,roomKey);
  await host.reload();await checkLobby(host);await checkContinue(host);await quiet(host);
  assert.deepEqual((await saved(host,roomKey)).state,hostStored.state,'host state mutated on splash');
  await host.locator('#continue').click();await shown(host,'game');
  assert.deepEqual(await projection(host),hostBefore,'hosting player lost the game state on resume');
  await guest.waitForFunction(()=>online?.status==='ready' && online.room.code === new URL(location.href).searchParams.get('room'),{},{timeout:18000});
  assert.equal((await projection(guest)).revision,hostBefore.revision);
  assert.deepEqual(errors,[],'page exceptions');
  console.log('PASS mobile invite, explicit join, started private room, guest and host reload from splash, seats and hands preserved');
  const offline = await browser.newContext({viewport:{width:360,height:740},reducedMotion:'no-preference'});
  const filePage = await offline.newPage();
  const externalRequests=[];
  filePage.on('request',req=>{if(/^https?:/.test(req.url()))externalRequests.push(req.url());});
  const fileURL=require('node:url').pathToFileURL(require('node:path').resolve('Joker.html')).href;
  await filePage.goto(fileURL);
  await checkLobby(filePage);
  await filePage.evaluate(({key,fixture})=>localStorage.setItem(key,JSON.stringify(fixture)),{key:saveKey,fixture});
  await filePage.reload();await checkLobby(filePage);await checkContinue(filePage);
  const measure=()=>[...document.querySelectorAll('#lobby-deck > .card')].map(card=>{
    const css=getComputedStyle(card);
    return [css.animationName,css.animationIterationCount,Number.parseFloat(css.animationDuration)+Number.parseFloat(css.animationDelay)];
  });
  const motion=await filePage.evaluate(measure);
  assert.equal(motion.length,3);assert(motion.every(([name,count,sec])=>name==='open-card-fan' && count==='1' && sec>0 && sec<1));
  assert.equal(await filePage.locator('#continue').isEnabled(),true);
  await filePage.locator('#continue').click();await shown(filePage,'game');
  assert.deepEqual(await filePage.evaluate(()=>JSON.parse(JSON.stringify(state))),fixture);
  await filePage.emulateMedia({reducedMotion:'reduce'});await filePage.reload();await checkLobby(filePage);
  assert((await filePage.evaluate(measure)).every(([name])=>name==='none'));
  assert.deepEqual(externalRequests,[]);
  console.log('PASS single-file offline build, exact saved hand, one short CSS fan, reduced motion, no external requests');
  await offline.close();
  await ctx.close();
}
function installPeerTransport() {
  window.qaPeerCreations = 0;
  if (!/^https?:$/.test(location.protocol)) return;
  const bus = new BroadcastChannel('iron-joker-test-only');
  const handlers = new Map();
  class Emitter {
    constructor() { this.events = new Map(); }
    on(event, handler) {
      if (!this.events.has(event)) this.events.set(event, []);
      this.events.get(event).push(handler);
      return this;
    }
    emit(event, ...args) { for (const fn of this.events.get(event) || []) fn(...args); }
  }
  bus.onmessage = ({ data }) => handlers.get(data.to)?.process(data);
  class Connection extends Emitter {
    constructor(owner, remote, id, label) {
      super(); Object.assign(this, { owner, peer: remote, id, label, open: false, closed: false });
    }
    write(kind, payload) {
      bus.postMessage({kind, id:this.id, to:this.peer, from:this.owner.id, label:this.label, payload});
    }
    send(data) { if (!this.open) throw Error('send on closed test link'); this.write('data', data); }
    close(notify = true) {
      if (this.closed) return;
      this.closed = true;this.open = false;
      this.owner.links.delete(this.id);clearTimeout(this.deadline);
      if (notify) this.write('close');
      this.emit('close');
    }
  }
  window.Peer = class extends Emitter {
    constructor(id) {
      super();window.qaPeerCreations++;
      this.id = id || crypto.randomUUID();this.links = new Map();this.closed = false;
      handlers.set(this.id, this);
      setTimeout(() => { if (!this.closed) this.emit('open', this.id); }, 0);
    }
    process(packet) {
      let link = this.links.get(packet.id);
      if (packet.kind === 'connect') {
        link = new Connection(this, packet.from, packet.id, packet.label);
        this.links.set(link.id, link);this.emit('connection', link);
        link.open = true;link.write('accept');link.emit('open');
      } else if (link && packet.kind === 'accept') {
        clearTimeout(link.deadline);link.open = true;link.emit('open');
      } else if (link && packet.kind === 'data') link.emit('data', packet.payload);
      else if (link && packet.kind === 'close') link.close(false);
    }
    connect(id, options) {
      const conn = new Connection(this, id, crypto.randomUUID(), options.label);
      this.links.set(conn.id, conn);conn.write('connect');
      conn.deadline = setTimeout(() => { if (!this.closed && !conn.open) this.emit('error', {type:'peer-unavailable'}); }, 900);
      return conn;
    }
    destroy() {
      if (this.closed) return;
      this.closed = true;handlers.delete(this.id);
      for (const link of [...this.links.values()]) link.close();
      this.emit('close');
    }
  };
}
(async()=>{const exe=process.env.QA_CHROME || ['/usr/bin/google-chrome','/opt/google/chrome/chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(f=>fs.existsSync(f));const browser=await chromium.launch({executablePath:exe,headless:true,args:['--disable-dev-shm-usage']});try { await run(browser); }finally{ await browser.close(); }})().catch(err=>{console.error(err);process.exitCode=1;});