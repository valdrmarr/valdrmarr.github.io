// node --test qa/game.test.mjs
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../trick-table/engine.js", import.meta.url), "utf8");
const game = vm.runInNewContext(source + "\nJokerGame", {}, {filename:"engine.js"});
const humanSeats = ["Влад", "Алан", "Ирина", "Георгий"];
function rng(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

test("the first card is for the table, even when it is an ace", () => {
  const random = rng(127);
  let state;
  for (let attempt = 0; attempt < 200; attempt++) {
    state = game.create(500, random, "solo", humanSeats);
    if (state.lottery[0].card.rank === 14) break;
  }
  const timeline = game.takeTimeline(state);
  assert.equal(timeline[0].card.rank, 14);
  assert.equal(timeline[0].seat, null);
  assert.equal(timeline.at(-1).card.rank, 14);
  assert.equal(timeline.at(-1).seat, state.dealer);
  assert.equal(state.firstDealer, (timeline.length - 2) % 4);
  for (const [i, event] of timeline.entries()) {
    assert.equal(event.type, "lottery");
    assert.equal(event.state.lottery.length, i + 1);
    if (i) assert.equal(event.seat, (i - 1) % 4);
    if (i < timeline.length - 1) assert.equal(event.state.dealer, null);
  }
});

test("the dealer cannot equalise orders, including with a pass", () => {
  const state = game.create(500, rng(18), "solo", humanSeats);
  game.next(state);
  assert.equal(state.phase, "reveal");
  assert.ok(state.players.every(player => player.hand.length === 3));
  const index = state.remaining.findIndex(card => card.id === state.indicator.id);
  assert.ok(index >= 8 && index < 16);
  game.next(state);
  for (const bid of [3, 4, 2]) game.bid(state, bid, state.turn);
  assert.equal(state.turn, state.dealer);
  assert.equal(game.legalBids(state).includes(0), false);
  assert.throws(() => game.bid(state, 0, state.turn), /Invalid bid/);
  game.bid(state, 1, state.turn);
  assert.equal(state.phase, "play");
});

test("all four penalty schemes are applied to scored deals, including Elephant rewards", () => {
  for (const [penalty, base] of [[400, 200], [800, 400], [500, 500], [1000, 500]]) {
    for (let set = 1; set <= 5; set++) {
      const state = game.create(penalty, rng(set), "solo", humanSeats);
      Object.assign(state, {phase:"trick", set, round:(set - 1) * 4});
      const amounts = set === 3 ? [3, 3, 3, 3] : [1, 0, 3, 4];
      state.players.forEach((p, i) => { p.bid = amounts[i]; p.won = [0, 2, 3, 4][i]; });
      game.next(state);
      const scores = Array.from(state.history[0].players, p => p.delta);
      assert.deepEqual(scores, set === 3 ? [-penalty, 40, 400, 80] : [-base, 20, 200, 250]);
    }
  }
  assert.throws(() => game.create(700), /Invalid elephant penalty/);
});

test("old saves keep the penalty and deck fallback without changing a player's name", () => {
  for (const penalty of [500, 1000]) {
    const saved = JSON.parse(JSON.stringify(game.create(penalty, rng(20), "solo", [" Влад ", null, null, null])));
    delete saved.deckId;
    const restored = game.restore(saved);
    assert.equal(restored.players[0].name, "Влад");
    assert.equal(restored.deckId, "default");
    assert.equal(game.penaltyForSet(restored.penalty, 1), 500);
    assert.equal(game.penaltyForSet(restored.penalty, 3), penalty);
  }
});

for (const [format, difficulty, penalty, deck] of [
  ["solo", "novice", 400, "standard"], ["pairs", "amateur", 800, "russian"],
  ["solo", "pro", 500, "bee"], ["pairs", "novice", 1000, "atlas"]
]) {
  test(`20 deals, 720 cards and a stable score sheet: ${format}, ${difficulty}, ${deck}`, () => {
    const state = game.create(penalty, rng(penalty), format, ["Малхаз", null, null, null], difficulty, deck);
    const roster = Array.from(state.players, p => p.name);
    assert.equal(new Set(roster).size, 4);
    let turns = 0;
    while (state.phase !== "end") {
      assert.ok(++turns < 1200, "game must terminate");
      if (state.turn === null) game.next(state);
      else game.autoTurn(state, 0);
    }
    assert.deepEqual(Array.from(state.players, p => p.name), roster);
    assert.equal(state.history.length, 20);
    const totals = [0, 0, 0, 0];
    for (const [i, deal] of state.history.entries()) {
      assert.equal(deal.set, Math.floor(i / 4) + 1);
      assert.equal(deal.dealer, (state.firstDealer + i) % 4);
      assert.equal(deal.tricks.length, 9);
      const cards = deal.tricks.flatMap(t => t.cards.map(p => p.card.id));
      assert.equal(cards.length, 36);
      assert.equal(new Set(cards).size, 36);
      if (deal.set === 1 || deal.set === 3) assert.ok(cards.includes(deal.indicator.id));
      if (deal.set === 2) assert.ok([0, 1, 2, 3].includes(deal.trump));
      if (deal.set === 3) assert.ok(deal.players.every(p => p.bid === 3));
      if (deal.set === 4) assert.equal(deal.trump, null);
      if (deal.set === 5) assert.equal(deal.trump, [1, 2, 3, 0][i % 4]);
      assert.notEqual(deal.players.reduce((n, p) => n + p.bid, 0), 9);
      for (const cut of deal.premium?.cuts || []) totals[cut.seat] -= cut.points;
      deal.players.forEach((p, seat) => {
        totals[seat] += p.delta;
        assert.equal(p.points, totals[seat]);
        assert.equal(p.won, deal.tricks.filter(t => t.winner === seat).length);
      });
    }
    const restored = game.restore(JSON.parse(JSON.stringify(state)));
    assert.equal(restored.deckId, deck);
    assert.equal(restored.penalty, penalty);
    assert.deepEqual(Array.from(restored.players, p => p.points), totals);
  });
}
