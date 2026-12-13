const assert = require("node:assert/strict");
const { chromium } = require("playwright");

async function check(browser, width, height, viewer) {
  const page = await browser.newPage({ viewport:{ width, height }, isMobile:true, hasTouch:true });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(process.argv[2] || "http://127.0.0.1:8080/trick-table/");
  const result = await page.evaluate(async viewer => {
    let seed = 127;
    const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    let game;
    // Two full turns, an ace for the table and an ace for the dealer.
    for (let i = 0; i < 5000; i++) {
      game = JokerGame.create(500, rng, "solo", ["Алан", "Борис", "Влад", "Георгий"]);
      if (game.lottery.length === 9 && game.lottery[0].card.rank === 14) break;
    }
    const frames = JokerGame.takeTimeline(game).map(e => TableNetGame.event(e, viewer));
    state = TableNetGame.view(game, viewer);
    enterGame();
    paint({...frames[0].state, lottery:[]});
    const snapshots = [];
    const nodes = [];
    let flights = 0;
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const n of record.addedNodes) if (n.classList?.contains("card-flight")) flights++;
      }
    });
    observer.observe(document.body, { childList:true, subtree:true });
    await TableMotion.run(frames, event => {
      paint(event.state, event);
      const pile = [...document.querySelectorAll("#seats .lottery-card")];
      const card = pile.find(n => n.dataset.cardId === event.card.id);
      const table = document.querySelector("#lottery-table .card").getBoundingClientRect();
      const area = document.querySelector("#seats").getBoundingClientRect();
      snapshots.push({
        count:pile.length, player:event.seat, z:Number(card.style.zIndex),
        kept:nodes.every(node => pile.includes(node)),
        offset:Math.hypot((table.left + table.right - area.left - area.right) / 2,
          (table.top + table.bottom - area.top - area.bottom) / 2),
        dealers:document.querySelectorAll(".dealer-chip:not([hidden])").length
      });
      nodes.push(card);
    });
    observer.disconnect();
    scoreSheet();
    const first = document.getElementById("lottery-record").firstChild.textContent;
    state.phase = "bid";
    state.players[0].hand = [[0,13],[0,11],[0,10],[3,14],[3,10],[3,7],[2,11],[1,8],[-1,15]]
      .map(([suit,rank]) => ({ suit, rank, id:suit + "-" + rank }));
    state.trump = 1;
    paint(state);
    return {
      snapshots, flights, first, cleared:!document.querySelector("#lottery-table .card"),
      ids:[...document.querySelectorAll("#hand .card")].map(e => e.dataset.cardId)
    };
  }, viewer);
  assert.deepEqual(errors, []);
  assert.match(result.first, /^Столу · туз/);
  assert.equal(result.flights, 9);
  assert.equal(result.snapshots.length, 9);
  result.snapshots.forEach((s, i) => {
    assert.equal(s.count, i + 1);
    assert.equal(s.z, i + 1);
    assert.equal(s.dealers, i === 8 ? 1 : 0);
    assert.equal(s.player, i === 0 ? null : (i - 1 + 4 - viewer) % 4);
    assert.ok(s.kept && s.offset < 1);
  });
  assert.ok(result.cleared);
  assert.deepEqual(result.ids, ["-1-15","1-8","3-14","3-10","3-7","0-13","0-11","0-10","2-11"]);
  console.log("Dealer draw, placement and fan passed", width, height, viewer);
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await check(browser, 360, 760, 3);
    await check(browser, 844, 390, 0);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
