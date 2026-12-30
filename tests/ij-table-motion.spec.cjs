// Run with Node, Playwright and Chromium: node --test tests/ij-table-motion.spec.cjs
// Exercise the real table, renderer and rule engine. All requests stay local.
const {before, after, test} = require('node:test');
const assert = require('node:assert/strict');
const {existsSync, statSync} = require('node:fs');
const {resolve} = require('node:path');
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
