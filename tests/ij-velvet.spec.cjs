// node --test tests/ij-velvet.spec.cjs (Playwright Chromium or CHROMIUM=/path/to/browser)
'use strict';
const {after, before, test} = require('node:test');
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {once} = require('node:events');
const {createReadStream, existsSync, realpathSync, statSync} = require('node:fs');
const {resolve, sep, extname} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');

const root = realpathSync(resolve(__dirname, '../iron-joker'));
const mime = {'.html':'text/html; charset=utf-8', '.css':'text/css', '.js':'text/javascript',
  '.woff2':'font/woff2', '.ttf':'font/ttf', '.webp':'image/webp', '.svg':'image/svg+xml',
  '.png':'image/png', '.jpg':'image/jpeg', '.wav':'audio/wav', '.mp3':'audio/mpeg'};
const server = createServer((req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (req.method === 'GET' && pathname.startsWith('/iron-joker/')) {
      const path = realpathSync(resolve(root, pathname.slice('/iron-joker/'.length)));
      if (path.startsWith(root + sep) && statSync(path).isFile()) {
        res.writeHead(200, {'Content-Type': mime[extname(path)] || 'application/octet-stream',
          'Content-Security-Policy': "connect-src 'self'"});
        createReadStream(path).on('error', () => res.destroy()).pipe(res);
        return;
      }
    }
  } catch { /* Missing asset or malformed path. */ }
  res.writeHead(404).end();
});
let browser, origin;
before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  const executablePath = process.env.CHROMIUM || [chromium.executablePath(),
    '/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
  browser = await chromium.launch({executablePath, args:['--disable-webgl']});
});
after(async () => {
  await browser?.close();
  await new Promise(done => server.close(done));
});

const tab = id => '#clubNav [data-a="go:' + id + '"]';
const main = id => '#app [data-a="go:' + id + '"]';
const back = '#app .bar [data-a="back"]';
const slide = 640, rise = 780, curtain = 1360;

async function openMenu(t, width, height, theme, reduced) {
  const page = await browser.newPage({viewport:{width,height}, hasTouch:true, isMobile:true,
    serviceWorkers:'block', reducedMotion:reduced ? 'reduce' : 'no-preference'});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname.startsWith('/iron-joker/') &&
        route.request().method() === 'GET') return route.continue();
    errors.push('Unexpected request: ' + url.origin + url.pathname);
    return route.abort();
  });
  await page.addInitScript(theme => {
    const prefix = 'ij-club-070:guest:iron-joker.';
    localStorage.setItem(prefix + 'club-settings', JSON.stringify({theme}));
    localStorage.setItem(prefix + 'muted', '1');
  }, theme);
  await page.goto(origin + '/iron-joker/index.html');
  await page.locator('#app .lobby.' + theme).waitFor();
  await page.evaluate(async () => {
    await document.fonts.ready;
    // Read active tracks after the game's click handler. Avoid assertions on
    // elapsed wall time which depend on the speed of the browser running CI.
    // Check the two angled leading hems at the top and foot of the stage.
    // Sample the keyframes bracketing the actual opacity change, so even a
    // slow CI runner can check coverage without pausing or seeking the UI.
    function coversSwap(panels) {
      if (panels.length !== 2) return false;
      const fade = document.querySelector('#app').getAnimations()
        .map(a => a.effect.getKeyframes()).find(keys => keys[0]?.opacity != null);
      const swap = fade?.findIndex((key, i) => i > 0 && key.opacity !== fade[i-1].opacity);
      if (!swap || swap < 1) return false;
      const w = panels[0].clientWidth, h = panels[0].clientHeight;
      const edges = panels.map(panel => {
        const hem = panel.lastElementChild;
        const sign = panel.classList.contains('rightwing') ? -1 : 1;
        const width = parseFloat(getComputedStyle(hem).width);
        const frames = hem.getAnimations()[0].effect.getKeyframes();
        return frames.map((key, i) => {
          if (frames[i+1]?.computedOffset < fade[swap-1].computedOffset ||
              frames[i-1]?.computedOffset > fade[swap].computedOffset) return null;
          const m = new DOMMatrix(key.transform);
          return sign * m.e + width * m.a + Math.min(0, sign * m.c * h);
        }).filter(x => x !== null);
      });
      return edges.every(e => e.length) && Math.min(...edges[0]) + Math.min(...edges[1]) >= w;
    }
    window.menuTaps = [];
    document.addEventListener('click', e => {
      const button = e.target.closest('[data-a]');
      if (!button || !e.isTrusted) return;
      const tracks = document.querySelector('#game').getAnimations({subtree:true})
        .filter(a => a.constructor === Animation && !a.effect.target.closest('#clubNav'));
      const moving = tracks.filter(a => a.effect.getKeyframes().some(f => f.transform || f.clipPath));
      const curtains = [...document.querySelectorAll('#game .valve.drape')];
      window.menuTaps.push({
        action:button.dataset.a, moving:moving.length, curtains:curtains.length,
        covered:coversSwap(curtains),
        animated:curtains.filter(el => moving.some(a => el.contains(a.effect.target))).length,
        times:[...new Set(tracks.map(a => a.effect.getTiming().duration / Math.abs(a.playbackRate)))]
      });
    });
  });
  return page;
}

async function settled(page, expected, selected = expected) {
  await page.waitForFunction(id => {
    const game = document.querySelector('#game');
    return game.dataset.page === id && !game.querySelector('.outgoing,.valve.drape') &&
      !game.getAnimations({subtree:true}).some(a => a.constructor === Animation && a.playState === 'running');
  }, expected);
  const active = page.locator('#app :is(.page,.lobby):not([inert])');
  assert.equal(await active.count(), 1);
  assert.ok(await active.isVisible());
  assert.equal(await page.locator('#clubNav [aria-current]').getAttribute('data-a'), 'go:' + selected);
}

for (const [width,height,theme,reduced] of [[390,844,'club',false], [844,390,'fan',false],
    [390,844,'flight',true], [844,390,'trick',true]]) {
  test('menu touch routes · ' + theme + ' ' + width + '×' + height + (reduced ? ' reduced' : ''),
    {timeout:60000}, async t => {
    const page = await openMenu(t, width, height, theme, reduced);
    async function tap(selector, target, duration, selected) {
      const button = page.locator(selector);
      const action = await button.getAttribute('data-a');
      await button.tap();
      const record = await page.evaluate(() => window.menuTaps.at(-1));
      const context = selector + ' → ' + target + ': ' + JSON.stringify(record);
      assert.equal(record?.action, action, context);
      const panels = !reduced && duration === curtain ? 2 : 0;
      assert.equal(record.curtains, panels, context);
      assert.equal(record.animated, panels, context);
      if (panels) assert.equal(record.covered, true, context);
      if (reduced) {
        assert.equal(record.moving, 0, context);
        assert.ok(record.times.every(ms => ms <= 200), context);
      } else {
        assert.ok(record.moving > 0, context);
        assert.ok(record.times.includes(duration), context);
      }
      await settled(page, target, selected);
    }
    // Opening the same profile from the rail and avatar must look different.
    await tap(tab('rank'), 'rank', slide);
    await tap(tab('profile'), 'profile', slide);
    await tap(tab('home'), 'home', slide);
    await tap(main('profile'), 'profile', rise);
    await tap(main('settings'), 'settings', rise, 'profile');
    await tap(back, 'profile', rise);
    await tap(back, 'home', rise);
    await tap(main('rules'), 'rules', rise, 'home');
    await tap(back, 'home', rise);
    await tap(main('play'), 'play', curtain, 'home');
    await tap(back, 'home', curtain);
    // Visit the friends section only. The online table button is never pressed.
    await tap(tab('friends'), 'friends', curtain);
    await tap(tab('home'), 'home', slide);

    // The fixed navigation remains usable even when the curtains are closing.
    const sequence = ['friends','home','rank','friends','profile'];
    const points = {};
    for (const id of new Set(sequence)) {
      const box = await page.locator(tab(id)).boundingBox();
      points[id] = [box.x + box.width / 2, box.y + box.height / 2];
    }
    for (const id of sequence) {
      await page.touchscreen.tap(...points[id]);
      await delay(65);
    }
    await settled(page, sequence.at(-1));
    const actions = await page.evaluate(n => window.menuTaps.slice(-n).map(r => r.action), sequence.length);
    assert.deepEqual(actions, sequence.map(id => 'go:' + id));
    await tap(tab('home'), 'home', slide);
  });
}
