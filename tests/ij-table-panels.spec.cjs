// The same modal must own every page, even while a transition reverses.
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

for (const [theme, width, height, reduced] of [
  ['club', 390, 844], ['trick', 640, 320], ['flight', 320, 568, 'os'], ['fan', 844, 390, 'player']
]) {
  test(theme + ' · table menu and reading position · ' + (reduced || 'full'), {timeout:30000}, async t => {
    const page = await browser.newPage({viewport:{width,height}, hasTouch:true,
      reducedMotion:reduced === 'os' ? 'reduce' : 'no-preference', serviceWorkers:'block'});
    const errors = [];
    page.setDefaultTimeout(7000);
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
    await page.addInitScript(theme => {
      localStorage.setItem('ij-club-070:guest:iron-joker.club-settings', JSON.stringify({theme}));
    }, theme);
    await page.goto(origin + '/iron-joker/game/index.html?club=bots&motion=' + (reduced === 'player' ? 'reduced' : 'full'));
    await page.evaluate(async () => {
      stopTableAnimations();
      // Closing a dialog resumes the lottery timer. Test focus restoration
      // at a real bid, where the set intro cannot take focus mid-reversal.
      if (state.phase === 'lottery') JokerGame.next(state);
      if (state.phase === 'reveal') JokerGame.next(state);
      present();
      await document.fonts.ready;
      window.panelState = async () => {
        const menu = $('rules');
        const active = menu.querySelector('[data-menu-page]:not([inert])');
        const props = node => node.getAnimations().filter(a => !a.effect.pseudoElement).map(a => a.transitionProperty);
        const entry = props(menu), body = props(active);
        await Promise.all(menu.getAnimations({subtree:true}).map(a => a.finished.catch(()=>{})));
        const close = menu.querySelector('[data-close]').getBoundingClientRect();
        return {entry, body, open:menu.open, page:menu.dataset.page, focus:document.activeElement.id,
          overflow:active.scrollWidth - active.clientWidth, crop:active.scrollHeight - active.clientHeight,
          rect:[menu.offsetWidth, menu.offsetHeight, close.x, close.y]};
      };
      $('rules-open').focus();
    });
    const check = (props, moving) => {
      assert.ok(props.includes('opacity'), 'missing fade: ' + props);
      assert.equal(props.includes('transform'), moving, 'unexpected motion: ' + props);
    };
    const first = await page.evaluate(() => { $('rules-open').click(); return panelState(); });
    check(first.entry, !reduced);
    assert.ok(first.rect[0] <= width && first.rect[1] <= height);
    for (const id of ['display', 'sound', 'book']) {
      await page.evaluate(id => {
        $(id + '-open').addEventListener('click', () => { window.opened = panelState(); }, {once:true});
      }, id);
      await page.locator('#' + id + '-open').tap();
      const panel = await page.evaluate(() => window.opened);
      check(panel.body, !reduced);
      assert.equal(panel.page, id);
      assert.equal(panel.overflow, 0, id);
      if (id !== 'book') assert.equal(panel.crop, 0, id);
      assert.deepEqual(panel.rect, first.rect);
      assert.equal(panel.focus, 'rules-title');
      if (id === 'book') {
        const topic = page.locator('#rules summary').filter({hasText:'Джокер'});
        await topic.tap();
        await page.waitForFunction(() => {
          const book = $('rules').querySelector('.rule-copy');
          return book.scrollTop > 0 && Math.abs(book.scrollTop - book.querySelector('details[open]').offsetTop) <= 1;
        });
      }
      await page.keyboard.press('Escape');
      const main = await page.evaluate(() => panelState());
      assert.equal(main.open, true, id);
      assert.equal(main.page, 'main');
      assert.equal(main.focus, id + '-open');
      assert.deepEqual(main.rect, first.rect);
    }
    const reversed = await page.evaluate(async () => {
      $('sound-open').click();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      $('menu-back').click();
      $('book-open').click();
      await panelState();
      const menu = $('rules');
      const book = menu.querySelector('.rule-copy');
      return {page:menu.dataset.page, active:menu.querySelectorAll('[data-menu-page]:not([inert])').length,
        reopened:!!book.querySelector('details[open]'), scrolled:book.scrollTop > 0,
        blocked:[...menu.querySelectorAll('[inert]')].every(node => getComputedStyle(node).visibility === 'hidden')};
    });
    assert.deepEqual(reversed, {page:'book',active:1,reopened:true,scrolled:true,blocked:true});
    const closed = await page.evaluate(async () => {
      const menu = $('rules');
      menu.querySelector('[data-close]').click();
      const active = document.activeElement.id;
      const props = (await panelState()).entry;
      return {props, active, hidden:getComputedStyle(menu).display === 'none'};
    });
    check(closed.props, !reduced);
    assert.equal(closed.active, 'rules-open');
    assert.equal(closed.hidden, true);
    if (!reduced) {
      for (const id of ['rules','sheet']) {
        const reversal=await page.evaluate(async id=>{
          const dialog=$(id), opener=$(id+'-open');
          const done=()=>Promise.all(dialog.getAnimations().map(a=>a.finished.catch(()=>{})));
          opener.focus();
          opener.click();
          await done();
          dialog.close();
          const exit=dialog.getAnimations();
          const duration=exit.find(a=>a.transitionProperty==='transform').effect.getTiming().duration;
          for (const a of exit) a.currentTime=duration/2;
          const rendered=getComputedStyle(dialog);
          const mid=Number(rendered.opacity);
          const visible=rendered.display!=='none' && mid>0 && mid<1;
          const focused=document.activeElement===opener;
          opener.click();
          await done();
          const reopened=dialog.open && getComputedStyle(dialog).opacity==='1';
          dialog.close();
          await done();
          return {visible,focused,reopened,closed:getComputedStyle(dialog).display==='none'};
        },id);
        assert.deepEqual(reversal,{visible:true,focused:true,reopened:true,closed:true},id);
      }
    }
  });
}
