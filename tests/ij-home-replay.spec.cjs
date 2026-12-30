// CHROMIUM=/path/to/chrome [IJ_DIRECT_ROOT=/path/to/assets/www] node --test tests/ij-home-replay.spec.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {existsSync, readFileSync, statSync} = require('node:fs');
const {resolve, sep} = require('node:path');
const {chromium} = require('playwright');

const direct = process.env.IJ_DIRECT_ROOT;
const root = resolve(direct || resolve(__dirname, '../iron-joker'));
const prefix = direct ? '/' : '/iron-joker/';
const origin = 'https://club.test';
const executablePath = process.env.CHROMIUM || [chromium.executablePath(),
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);

async function prepare(t) {
  const browser = await chromium.launch({executablePath,
    args:['--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  const errors = [];
  t.after(async () => {
    await browser.close();
    assert.deepEqual(errors, []);
  });
  const page = await browser.newPage({viewport:{width:360,height:800},
    deviceScaleFactor:1, reducedMotion:'no-preference', serviceWorkers:'block'});
  page.setDefaultTimeout(18000);
  page.on('pageerror', e => {
    // A cross-document transition may be declined before the new document's
    // stylesheet arrives. Chromium then reports a stackless native exception
    // and the game must wait for its CSS veil instead (also checked below).
    if (e.name === 'InvalidStateError' && !e.stack &&
        e.message === 'Transition was aborted because of invalid state. ViewTransition opt-in disabled') {
      t.diagnostic('Chromium declined a cross-document transition, using CSS reveal');
      return;
    }
    errors.push(e.message);
  });

  // Observe time inside the actual WebGL render pass, without changing its clock,
  // shader work, document navigation or the bytes of the production bundle.
  const depthPath = resolve(root, 'themes/depth.js');
  const depth = readFileSync(depthPath, 'utf8');
  const probe = 'const scene=layout(mesh,theme,time,x,y,drift,control,scratch);';
  assert.equal(depth.split(probe).length, 2, 'Expected one WebGL layout call');
  const traced = depth.replace(probe, `
    const poster = time===0 && document.querySelector('#app .depthStage.pending img');
    if(poster) window.__posterAtStart.push(getComputedStyle(poster).visibility);
    window.__introFrames.push({theme,time,
      crossing:document.getElementById('game').hasAttribute('data-crossing'),
      revealing:window.__introRevealing || performance.now() < window.__introVeilUntil});
    ${probe}`);
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !url.pathname.startsWith(prefix)) return route.abort();
    const file = resolve(root, url.pathname.slice(prefix.length) +
        (url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(root + sep)) return route.abort();
    if (file === depthPath) return route.fulfill({contentType:'application/javascript', body:traced});
    return statSync(file,{throwIfNoEntry:false})?.isFile()
      ? route.fulfill({path:file}) : route.fulfill({status:404});
  });
  await page.addInitScript(key => {
    localStorage.setItem(key+'iron-joker.nickname','Test');
    window.__introFrames = [];
    window.__posterAtStart = [];
    window.__introRevealing = false;
    window.__introVeilUntil = 0;
    addEventListener('DOMContentLoaded', () => {
      if (document.documentElement.dataset.arrival === 'home') {
        window.__introVeilUntil = performance.now() + 250;
      }
    }, {once:true});
    addEventListener('pagereveal', e => {
      if (!e.viewTransition) return;
      window.__introVeilUntil = 0;
      window.__introRevealing = true;
      const done = () => { window.__introRevealing = false; };
      e.viewTransition.finished.then(done, done);
    });
  }, direct ? '' : 'ij-club-070:guest:');
  await page.goto(origin + prefix);
  return page;
}

async function checkIntro(page, theme) {
  await page.locator('#app .lobby.' + theme + ' .depthStage canvas:not([hidden])').waitFor();
  await page.waitForFunction(() => window.__introFrames.some(f => f.time > .09 && !f.crossing && !f.revealing));
  const frames = await page.evaluate(() => window.__introFrames);
  const posters = await page.evaluate(() => window.__posterAtStart.splice(0));
  assert.deepEqual(posters,['hidden'], 'No finished poster while mounting ' + theme);
  assert.equal(frames[0].time, 0, theme + ' must begin at zero');
  assert.ok(frames.every(f => f.theme === theme), 'Only the selected theme can draw');
  // A static first frame can be drawn behind an incoming page. The timeline
  // must stay at zero until the player can see the complete intro.
  assert.deepEqual(frames.find(f => f.time > 0 && (f.crossing || f.revealing)), undefined);
  const firstMotion = frames.find(f => f.time > 0);
  assert.ok(firstMotion.time < .1, theme + ' skipped its opening frames');
  assert.ok(frames.at(-1).time > firstMotion.time, theme + ' must keep moving');
}

test('WebGL starts at zero on each theme selection and after leaving a bot game', {timeout:120000}, async t => {
  const page = await prepare(t);
  const act = action => page.locator('#app [data-a="' + action + '"]').click();
  await checkIntro(page, 'club');
  for (const theme of ['fan', 'fan', 'trick', 'club', 'flight']) {
    await act('go:settings');
    await act('themes');
    await page.evaluate(() => { window.__introFrames.length = 0; });
    await page.locator('#overlay [data-a="theme:' + theme + '"]').click();
    await checkIntro(page, theme);
  }
  await act('go:play');
  await act('launch:bots');
  const menu = page.locator('body[data-screen=game] #rules-open');
  await menu.waitFor();
  await page.waitForFunction(() => !window.__introRevealing);
  await menu.click();
  await page.locator('#restart').click();
  await page.locator('#solo-leave-confirm').click();
  await page.waitForURL(origin + prefix);
  await checkIntro(page, 'flight');
});
