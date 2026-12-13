// node qa/decks.cjs [chromium|webkit] [optional proof sheet path]
const assert = require("node:assert/strict");
const {chromium, webkit} = require("playwright");

async function check() {
  const engine = {chromium, webkit}[process.argv[2] || "chromium"];
  const executablePath = process.env.BROWSER_EXECUTABLE || undefined;
  const browser = await engine.launch({executablePath});
  try {
    const page = await browser.newPage({viewport:{width:920, height:640}});
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(process.env.GAME_URL || "http://127.0.0.1:8080/trick-table/");
    const result = await page.evaluate(async () => {
      const ensure = (ok, message) => { if (!ok) throw Error(message); };
      const game = JokerGame.create();
      JokerGame.next(game);
      const cards = [...game.remaining, ...game.players.flatMap(p => p.hand)];
      const find = id => cards.find(c => c.id === id);
      ensure(new Set(cards.map(c => c.id)).size === 36, "Expected 36 unique cards");
      const sources = new Set();
      const proof = document.createElement("section");
      proof.id = "deck-proof";
      proof.style.cssText = "position:absolute;inset:0 auto auto 0;z-index:5000;background:#123b32;padding:8px;display:grid;gap:8px;width:916px";
      const button = TableCards.create(find("0-14"), {interactive:true});
      const back = TableCards.back();
      document.body.append(proof, button, back);
      let clicks = 0;
      button.onclick = () => clicks++;
      for (const deck of JokerGame.deckIds) {
        TableCards.setDeck(deck);
        button.click();
        ensure(button.dataset.edition === deck && back.dataset.edition === deck, "Live deck switch");
        const row = document.createElement("div");
        row.dataset.deck = deck;
        row.style.cssText = "display:flex;gap:5px";
        const sample = TableCards.back({deck});
        row.append(sample);
        proof.append(row);
        const faces = new Map();
        for (const card of cards) {
          const face = TableCards.create(card, {deck});
          faces.set(card.id, face);
          const detail = deck + " " + card.id;
          ensure(face.dataset.edition === deck && face.dataset.cardId === card.id, detail);
          ensure(face.querySelector(".rank-index,.joker-index"), "Missing offline mark: " + detail);
          const sprite = face.querySelector(".deck-illustration");
          const scanned = deck === "russian" && card.suit !== -1 && card.rank >= 11;
          if (deck === "default" || (deck === "russian" && !scanned)) {
            ensure(!sprite, "Unexpected artwork: " + detail);
          } else {
            ensure(sprite, "Missing sprite: " + detail);
            if (card.suit !== -1) {
              const start = scanned ? 11 : 6;
              const expected = (card.rank - start) * 100 / (14 - start);
              ensure(Math.abs(parseFloat(sprite.style.backgroundPositionY) - expected) < .001, "Sprite row: " + detail);
              ensure(sprite.style.backgroundImage.includes(["spades","hearts","clubs","diamonds"][card.suit] + ".webp"), "Suit: " + detail);
              if (scanned) ensure(face.lastElementChild.matches("svg"), "Missing large mark: " + detail);
            } else {
              ensure(sprite.style.backgroundImage.includes(card.id === "2-6" ? "-black." : "-red."), "Joker: " + detail);
            }
          }
          if (sprite) sources.add(sprite.style.backgroundImage);
        }
        for (const id of ["1-6","3-10","0-11","1-12","2-13","3-14","1-14","0-14","2-14","0-6","2-6"]) row.append(faces.get(id));
        if (deck !== "default") sources.add(sample.firstElementChild.style.backgroundImage);
      }
      ensure(clicks === JokerGame.deckIds.length, "Switching broke the hand controls");
      for (const sample of proof.querySelectorAll(".card")) {
        ensure(sample.dataset.edition === sample.parentElement.dataset.deck, "Preview edition changed");
      }
      sources.add(getComputedStyle(proof.querySelector(".court-picture")).backgroundImage);
      await Promise.all([...sources].map(async css => {
        const img = new Image();
        img.src = css.replace(/^url\(["']?|["']?\)$/g, "");
        await img.decode();
        if (img.src.endsWith(".webp")) ensure(img.naturalWidth > 0 && img.naturalHeight > 0, "Empty image " + css);
      }));
      return {cards:cards.length * JokerGame.deckIds.length, sources:sources.size};
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(result, {cards:180, sources:21});
    if (process.argv[3]) await page.locator("#deck-proof").screenshot({path:process.argv[3]});
    console.log(engine.name(), result, "deck rendering, local artwork and live switching passed");
  } finally { await browser.close(); }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
