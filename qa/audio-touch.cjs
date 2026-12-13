const assert = require("node:assert/strict");
const { chromium, webkit, devices } = require("playwright");
const engine = process.argv[2] || "chromium";
const url = process.argv[3] || "http://127.0.0.1:8080/trick-table/";

async function fixture(page) {
  await page.goto(url);
  return page.evaluate(() => {
    let seed = 62940;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let deal = 0; deal < 40; deal++) {
      const match = JokerGame.create(500, random, "solo", ["Тест", null, null, null]);
      JokerGame.next(match);
      if (match.phase === "reveal") JokerGame.next(match);
      if (match.phase === "bid") JokerGame.bid(match, JokerGame.legalBids(match)[0]);
      if (match.phase === "play" && match.turn === 0 && JokerGame.legalCards(match).some(card => card.suit !== -1)) {
        return JSON.stringify(match);
      }
    }
    throw new Error("No suitable hand");
  });
}

async function resume(page, serialized) {
  await page.evaluate(saved => localStorage.setItem("trick-table.match.v1", saved), serialized);
  await page.reload();
  await page.locator("#continue").tap();
  await page.waitForFunction(() => TableFeedback.audible());
  await page.waitForFunction(() => document.getElementById("hand").querySelector("button.available"));
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => {
    const hand = document.getElementById("hand");
    for (const card of JokerGame.legalCards(state).filter(card => card.suit !== -1)) {
      const node = hand.querySelector('[data-card-id="' + card.id + '"]');
      if (!node || node.disabled) continue;
      const r = node.getBoundingClientRect();
      const y = Math.round(r.top + r.height * .63);
      for (let x = Math.ceil(r.left + 5); x < r.right - 4; x += 2) {
        if (document.elementFromPoint(x,y)?.closest("button") === node) {
          return {id:card.id, x, y, targetY:Math.round(hand.getBoundingClientRect().top - 35), count:state.players[0].hand.length};
        }
      }
    }
    throw new Error("No exposed legal card");
  });
}

async function assertPlayed(page, card) {
  await page.waitForFunction(({id, count}) => {
    const hand = JSON.parse(localStorage.getItem("trick-table.match.v1")).players[0].hand;
    return hand.length === count - 1 && hand.every(card => card.id !== id);
  }, card);
  await page.waitForFunction(() => window.soundingSlides > 0, null, {timeout:8000});
}

async function run() {
  const browser = await ({chromium, webkit}[engine]).launch();
  try {
    const context = await browser.newContext({...devices["iPhone 13"],defaultBrowserType:undefined});
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.addInitScript(() => {
      window.soundingSlides = 0;
      const proto = AudioBufferSourceNode.prototype;
      const play = proto.start;
      proto.start = function(...args) {
        window.testContext = this.context;
        const buffer = this.buffer;
        if (buffer?.duration > 1.9 && buffer.duration < 2 && [.762,1.576,.785].includes(args[1])) {
          const start = Math.round(args[1] * buffer.sampleRate);
          const data = buffer.getChannelData(0).subarray(start, start + buffer.sampleRate * .1);
          if (data.some(value => Math.abs(value) > .01)) window.soundingSlides++;
        }
        return play.apply(this,args);
      };
    });
    const data = await fixture(page);
    let card = await resume(page,data);
    const cdp = engine === "chromium" ? await context.newCDPSession(page) : null;
    async function gesture(type, y) {
      if (cdp) {
        const touchPoints = ["touchEnd","touchCancel"].includes(type) ? [] : [{x: card.x,y,id: 33}];
        await cdp.send("Input.dispatchTouchEvent", {type,touchPoints});
      } else {
        // Playwright exposes native tap on WebKit but no native swipe.
        await page.evaluate(({type,card,y}) => {
          const node = document.querySelector('#hand [data-card-id="' + card.id + '"]');
          const t = {identifier:33, target:node, clientX:card.x, clientY:y};
          const ev = new Event(type.toLowerCase(),{bubbles:true,cancelable:true});
          Object.assign(ev,{touches:["touchEnd","touchCancel"].includes(type)?[]:[t],changedTouches:[t]});
          node.dispatchEvent(ev);
        },{type,card,y});
      }
    }
    await gesture("touchStart",card.y);
    await gesture("touchMove",card.targetY);
    await page.waitForSelector("#hand .dragging");
    await gesture("touchCancel",card.targetY);
    assert.equal(await page.locator("#hand .dragging").count(),0);
    assert.equal(await page.locator("#hand .card").count(),card.count);
    await gesture("touchStart",card.y);
    await gesture("touchMove",card.y+20);
    await gesture("touchEnd",card.y+20);
    assert.equal(await page.locator("#hand .dragging").count(),0);
    assert.equal(await page.evaluate(()=>state.players[0].hand.length),card.count);
    await gesture("touchStart",card.y);
    await gesture("touchMove",card.targetY);
    await page.waitForSelector("#hand .dragging");
    await gesture("touchEnd",card.targetY);
    await assertPlayed(page,card);
    card = await resume(page,data);
    await page.touchscreen.tap(card.x,card.y);
    await assertPlayed(page,card);
    await page.locator("#sound-toggle").tap();
    assert.equal(await page.evaluate(() => TableFeedback.audible()),false);
    await page.locator("#sound-toggle").tap();
    await page.waitForFunction(() => TableFeedback.audible());
    await page.evaluate(() => window.testContext.suspend());
    assert.equal(await page.evaluate(() => TableFeedback.audible()),false);
    await page.touchscreen.tap(8,8);
    await page.waitForFunction(() => TableFeedback.audible());
    assert.deepEqual(errors,[]);
    console.log(engine, "passed mobile drag, cancel, downward swipe, tap, recorded card playback, mute/unmute");
  } finally {await browser.close();}
}
run().catch(error => {console.error(error);process.exitCode = 1;});
