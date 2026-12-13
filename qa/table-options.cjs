const assert = require("node:assert/strict");
const {chromium, webkit} = require("playwright");
const gameURL = process.env.GAME_URL || "http://127.0.0.1:8080/trick-table/";

async function exercise(page) {
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => { if (r.status() >= 400) errors.push(r.url() + " " + r.status()); });
  await page.goto(gameURL);
  await page.fill("#player-nick", "Миша");
  await page.locator("#table-settings summary").tap();
  await page.waitForSelector("#table-settings[open]:not(.is-sliding)");
  assert.equal(await page.locator("#penalty-picker input").count(), 4);
  await page.locator("#penalty-picker label").nth(1).tap();
  assert.equal(await page.locator("input[name=penalty]:checked").inputValue(), "800");
  assert.equal(await page.locator("input[name=room-penalty]:checked").inputValue(), "800");
  await page.locator("#deck-picker").tap();
  assert.equal(await page.locator("#deck-choices .card").count(), 15);
  assert.ok(await page.locator("#deck-choices").evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.locator('button[data-deck-id="atlas"]').tap();
  assert.equal(await page.locator("#lobby-deck [data-edition=atlas]").count(), 3);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.locator("#friends-open").tap();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await page.locator("#room-deck-picker [data-edition=atlas]").count(), 3);
  await page.locator("#room-deck-picker").tap();
  await page.locator('button[data-deck-id="russian"]').tap();
  await page.locator("#room-back").tap();
  await page.locator("#start").tap();
  await page.waitForFunction(() => state && state.phase !== "end");
  assert.ok(await page.evaluate(() => state.deckId === "russian" && state.penalty === 800));
  assert.match(await page.textContent("#penalty-note"), /−400.+−800.+Русский стиль/);
  await page.reload();
  await page.locator("#table-settings summary").tap();
  await page.waitForSelector("#table-settings[open]:not(.is-sliding)");
  assert.equal(await page.locator("input[name=penalty]:checked").inputValue(), "800");
  assert.equal(await page.locator("#lobby-deck .card[data-edition=russian]").count(), 3);
  await page.locator("#deck-picker").tap();
  await page.locator('button[data-deck-id="bee"]').tap();
  await page.locator("#continue").tap();
  await page.locator("#game").waitFor({state:"visible"});
  assert.ok(await page.evaluate(() => state.deckId === "russian" && state.penalty === 800));
  assert.equal(await page.locator("#game .card[data-edition=bee]").count(), 0);
  assert.deepEqual(errors, []);
}

(async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const [width, height] of [[320,568], [390,844], [844,390], [1200,820]]) {
        const page = await browser.newPage({viewport:{width,height}, hasTouch:true, isMobile:true});
        page.setDefaultTimeout(7500);
        await exercise(page);
        console.log(engine.name(), width, "penalty, deck chooser, room, resume passed");
        await page.close();
      }
    } finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
