const assert = require("node:assert/strict");
const {chromium, webkit} = require("playwright");
const gameURL = process.env.GAME_URL || "http://127.0.0.1:8080/trick-table/";

async function exercise(page) {
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(gameURL);
  const playerName = page.locator("#player-nick");
  const start = page.locator("#start");
  for (const invalid of ["  ", "ж".repeat(25)]) {
    await playerName.fill(invalid);
    await start.tap();
    assert.ok(await page.locator("#game").isHidden());
  }
  await playerName.fill("  Владимир  ");
  await page.locator("#friends-open").tap();
  assert.equal((await page.inputValue("#room-nick")).trim(), "Владимир");
  await page.locator("#room-back").tap();
  await start.tap();
  await page.locator("#game").waitFor({state:"visible"});
  const me = page.locator('[data-seat="0"] .plaque strong');
  assert.equal(await me.textContent(), "Владимир");
  await page.reload();
  assert.equal(await playerName.inputValue(), "Владимир");
  await page.locator("#continue").tap();
  await page.locator("#sheet-open").tap();
  assert.match(await page.textContent("#history thead"), /Владимир/);
  await page.locator("#sheet [data-close]").tap();
  await page.locator("#sheet").waitFor({state:"hidden"});

  // The guest sits second in the host's score sheet but is at the bottom of their own table.
  await page.evaluate(() => {
    stopTableAnimations();
    window.fixture = (names = ["Ваня", "Катя", "Саша", "Валера"]) => {
      const s = TableNetGame.create({format:"pairs", penalty:500, seats:names});
      JokerGame.next(s);
      JokerGame.next(s);
      s.round = 1;
      s.phase = "play";
      s.turn = 1;
      s.players.forEach((v, i) => { v.bid = [3,4,2,1][i]; v.won = 0; });
      s.history = [{set:1, round:0, dealer:1, indicator:null, trump:1, tricks:[],
        players:[{bid:0, won:0, delta:50, points:50}, {bid:4, won:4, delta:250, points:250},
                 {bid:2, won:3, delta:30, points:30}, {bid:2, won:2, delta:150, points:150}]}];
      state = TableNetGame.view(s, 1);
      enterGame();
      paint(state);
      say("Ваш ход · Сверху · Высший козырь ♠", "Масти нет. Можно сыграть любой картой.");
    };
    fixture();
  });
  const balance = page.locator("#bid-balance");
  const star = i => page.locator('[data-seat="' + i + '"] .premium-chip');
  assert.equal(await balance.textContent(), "Успеть добрать · не хватит 1 взятки");
  assert.equal(await me.textContent(), "Катя");
  assert.equal(await page.locator(".premium-chip:visible").count(), 3);
  assert.ok(await star(1).isHidden());
  assert.ok(await star(3).isVisible()); // correct pass
  await star(0).tap();
  assert.equal(await page.textContent("#sheet-contenders"), "✦ На премию · Ваня, Катя, Валера");
  await page.locator("#sheet [data-close]").tap();
  await page.locator("#sheet").waitFor({state:"hidden"});
  const update = patch => page.evaluate(patch => { Object.assign(state.players[0], patch); paint(state); }, patch);
  await update({bid:2});
  assert.equal(await balance.textContent(), "На кушанье · 1 лишняя взятка");
  await update({bid:0});
  assert.equal(await balance.textContent(), "На кушанье · 3 лишние взятки");
  await update({won:1});
  assert.ok(await star(0).isHidden());
  await update({bid:null});
  assert.ok(await balance.isHidden());
  await update({bid:3});
  assert.equal(await balance.textContent(), "Поровну · заказано 9 из 9");
  await page.evaluate(() => { state.players[3].won = 7; paint(state); });
  assert.ok(await star(0).isHidden()); // no longer enough tricks
  await page.evaluate(() => { state.set = 2; state.round = 4; state.players.forEach(p => p.bid = null); paint(state); });
  assert.equal(await page.locator(".premium-chip:visible").count(), 0);
  await page.evaluate(() => { state.set = 3; state.players.forEach(p => p.bid = 3); paint(state); });
  assert.equal(await balance.textContent(), "Успеть добрать · не хватит 3 взяток");
  for (const [width, height] of [[390,844],[320,568],[844,390],[1280,820]]) {
    await page.setViewportSize({width, height});
    const clipped = await page.evaluate(async () => {
      window.fixture(Array(4).fill("Я".repeat(24)));
      const clock = document.getElementById("turn-clock");
      clock.hidden = false;
      clock.textContent = "10 с";
      await document.fonts.ready;
      const items = document.querySelectorAll(".premium-chip:not([hidden]), .plaque strong, #bid-balance");
      return [...items].filter(el => {
        const r = el.getBoundingClientRect();
        return r.left < 0 || r.right > innerWidth || r.top < 0;
      }).map(el => el.className || el.id);
    });
    assert.deepEqual(clipped, [], "Offscreen elements at " + width + "px: " + clipped);
    const overflow = await page.evaluate(() => {
      if (document.documentElement.scrollWidth <= innerWidth + 1) return null;
      const outside = [...document.querySelectorAll("body *")].filter(el=>
        el.matches(".brand,.nav-group") || el.getBoundingClientRect().right > innerWidth+1);
      return {innerWidth, scrollWidth: document.documentElement.scrollWidth,
        outside:outside.slice(0,20).map(el=>[el.id||el.className,el.getBoundingClientRect().toJSON()])};
    });
    assert.equal(overflow,null,"Overflow at " + width + "x" + height + ": " + JSON.stringify(overflow));
  }
  assert.deepEqual(errors, []);
}

(async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({viewport:{width:390,height:844}, hasTouch:true, isMobile:true});
      page.setDefaultTimeout(7500);
      await exercise(page);
      console.log(engine.name(), "nickname, saved match, guest view, premium and bid displays passed");
    } finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
