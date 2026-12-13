// Rules and local opponents for a four-player trick-taking game.
// Five sets of four nine-card deals, with a rotating dealer.
const JokerGame = (() => {
  "use strict";

  const seats = 4;
  const startingOrder = Object.freeze([0, 1, 2, 3]);
  const legacyNames = ["Вы", "Диод", "Айрон", "Тостер"];
  const botNames = ["Малхаз", "Вазген", "Доменти", "Кока", "Сандро", "Цупик", "Пцык", "Сос",
    "Вало", "Шапир", "Эбу", "Бубу", "Попо", "Робе", "Хох", "Чико"];
  const rotatingTrumps = Object.freeze([1, 2, 3, 0]);
  const difficulties = Object.freeze(["novice", "amateur", "pro"]);
  // Saved games and room settings store the amount paid during the third set.
  const penalties = Object.freeze([400, 800, 500, 1000]);
  const deckIds = Object.freeze(["default", "bee", "standard", "atlas", "russian"]);

  function penaltyForSet(penalty, set) {
    return set === 3 || penalty === 500 ? penalty : penalty / 2;
  }
  const randomSources = new WeakMap();
  const timelines = new WeakMap();

  function copyEntry(entry) {
    return {...entry, card: {...entry.card}};
  }

  // Completed rows and tricks never change. Frames can share them without
  // copying a full match's score sheet for each card animation.
  function freezeRecord(value) {
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
      Object.values(value).forEach(freezeRecord);
      Object.freeze(value);
    }
    return value;
  }

  function frame(state, type, details = {}) {
    const snapshot = {
      ...state,
      players: state.players.map(player => ({...player, hand: player.hand.map(card => ({...card}))})),
      remaining: state.remaining.map(card => ({...card})),
      indicator: state.indicator && {...state.indicator},
      trick: state.trick.map(copyEntry),
      lottery: state.lottery.map(copyEntry),
      history: [...state.history],
      roundTricks: [...state.roundTricks]
    };
    const event = {type, ...details, state: snapshot};
    if (details.card) event.card = {...details.card};
    timelines.get(state).push(event);
  }

  function takeTimeline(state) {
    const frames = timelines.get(state) || [];
    timelines.delete(state);
    return frames;
  }

  function command(action) {
    return (state, ...args) => {
      const previous = timelines.get(state);
      timelines.set(state, []);
      try {
        action(state, ...args);
      } catch (error) {
        if (previous) timelines.set(state, previous);
        else timelines.delete(state);
        throw error;
      }
      return state;
    };
  }

  function makeCards() {
    const cards = [];
    for (let suit = 0; suit < 4; suit++) {
      for (let rank = 6; rank <= 14; rank++) {
        const id = suit + "-" + rank;
        const joker = rank === 6 && (suit === 0 || suit === 2);
        cards.push({id, suit: joker ? -1 : suit, rank: joker ? 15 : rank});
      }
    }
    return cards;
  }

  const deckFaces = makeCards();

  function shuffle(cards, rng) {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  }

  function shuffledDeck(rng) {
    return shuffle(makeCards(), rng);
  }

  // New games use player IDs in table order. Keep the saved layout of older games.
  function seatOrder(state) {
    return state.seatOrder ?? startingOrder;
  }

  function clockwise(state, player, steps = 1) {
    const order = seatOrder(state);
    return order[(order.indexOf(player) + steps) % seats];
  }

  function create(penalty = 500, rng = Math.random, format = "solo", seatNames = ["Вы", null, null, null], difficulty = "amateur", deckId = "default") {
    if (!penalties.includes(penalty)) throw new RangeError("Invalid elephant penalty");
    if (!deckIds.includes(deckId)) throw new RangeError("Invalid deck");
    if (!["solo", "pairs"].includes(format)) throw new RangeError("Invalid game format");
    if (!difficulties.includes(difficulty)) throw new RangeError("Invalid bot difficulty");
    if (!Array.isArray(seatNames) || seatNames.length !== seats || typeof seatNames[0] !== "string" ||
        !Array.from(seatNames).every(name => name === null || typeof name === "string" && name.trim())) {
      throw new RangeError("Invalid seat assignments");
    }
    const humanSeats = [0, 1, 2, 3].filter(seat => seatNames[seat] !== null);
    const reserved = new Set(humanSeats.map(seat => seatNames[seat].trim().toLowerCase()));
    const availableNames = botNames.filter(name => !reserved.has(name.toLowerCase()));
    const deck = shuffledDeck(rng);
    const state = {
      version: 1, penalty, format, difficulty, deckId, humanSeats, firstDealer: null, dealer: null, lottery: [], phase: "lottery",
      totalRounds: 20, count: 9, round: 0, set: 1, trick: [], winner: null,
      leader: null, chooser: null, turn: null, trump: null, indicator: null, remaining: [],
      history: [], roundTricks: [], lastTrick: null,
      players: Array.from({length: seats}, (_, seat) => ({
        name: seatNames[seat]?.trim() ?? availableNames.splice(Math.floor(rng() * availableNames.length), 1)[0],
        points: 0, hand: [], bid: null, won: 0, delta: 0, bonus: 0
      }))
    };
    timelines.set(state, []);
    randomSources.set(state, rng);
    for (let i = 0; i < deck.length; i++) {
      const card = deck[i];
      // The table takes the first card, even an ace, before seat zero draws.
      const seat = i === 0 ? null : (i - 1) % seats;
      state.lottery.push({seat, card});
      if (seat !== null && card.rank === 14) {
        state.firstDealer = state.dealer = seat;
        state.leader = state.chooser = (seat + 1) % seats;
      }
      frame(state, "lottery", {seat, card});
      if (state.firstDealer !== null) break;
    }
    return state;
  }

  function distribute(state, amount) {
    state.phase = "dealing";
    state.turn = null;
    for (let i = 0; i < amount; i++) {
      const seat = clockwise(state, state.leader, i);
      const card = state.remaining.shift();
      const hand = state.players[seat].hand;
      hand.push(card);
      hand.sort((a, b) => a.suit - b.suit || a.rank - b.rank);
      frame(state, "deal", {seat, card});
    }
  }

  function completeDeal(state) {
    if (state.set === 1 && state.phase === "reveal" && state.indicator) {
      // Old saves may still have the shown card on top. Slip the actual card back
      // into a blind cut before dealing, including when a saved reveal resumes.
      const pack = state.remaining;
      const index = pack.findIndex(card => card.id === state.indicator.id);
      if (index >= 0) {
        const depth = middleOfPack(state);
        const [card] = pack.splice(index, 1);
        pack.splice(depth, 0, card);
      }
    }
    distribute(state, state.remaining.length);
    state.turn = state.leader;
    state.phase = state.set === 3 ? "play" : "bid";
  }

  function middleOfPack(state) {
    const span = Math.floor(state.remaining.length / 3);
    const rng = randomSources.get(state) || Math.random;
    return span + Math.floor(rng() * span);
  }

  function botTrump(state, seat, difficulty) {
    // At selection time the deciding player holds exactly three cards.
    const hand = state.players[seat].hand;
    const weights = [0, 0, 0, 0];
    for (const card of hand) {
      if (card.suit !== -1) weights[card.suit] += difficulty === "pro"
        ? 12 + (14 - card.rank) * 1.5 : 15 + card.rank;
    }
    if (difficulty === "novice") {
      const rng = randomSources.get(state) || Math.random;
      const suits = hand.filter(card => card.suit !== -1);
      if (suits.length && rng() < .4) return suits[Math.floor(rng() * suits.length)].suit;
    }
    return weights.indexOf(Math.max(...weights));
  }

  function deal(state) {
    state.set = Math.floor(state.round / 4) + 1;
    state.dealer = (state.firstDealer + state.round) % seats;
    state.leader = state.chooser = clockwise(state, state.dealer);
    state.turn = null;
    state.trick = [];
    state.roundTricks = [];
    state.winner = null;
    state.indicator = null;
    state.trump = null;
    for (const player of state.players) {
      player.hand = [];
      player.won = 0;
      player.bid = state.set === 3 ? 3 : null;
      player.delta = 0;
      player.bonus = 0;
    }
    state.remaining = shuffledDeck(randomSources.get(state) || Math.random);
    if (state.set <= 3) {
      distribute(state, 3 * seats);
      state.phase = "reveal";
      if (state.set === 1 || state.set === 3) {
        state.indicator = state.remaining[state.set === 1 ? middleOfPack(state) : 0];
        state.trump = state.indicator.suit === -1 ? null : state.indicator.suit;
        frame(state, "trump", {suit: state.trump, card: state.indicator});
      } else if (state.humanSeats.includes(state.chooser)) {
        state.phase = "trump";
        state.turn = state.chooser;
      } else {
        state.trump = botTrump(state, state.chooser, state.difficulty);
        frame(state, "trump", {seat: state.chooser, suit: state.trump});
      }
    } else {
      if (state.set === 5) state.trump = rotatingTrumps[state.round % 4];
      state.phase = "dealing";
      frame(state, "trump", {suit: state.trump});
      completeDeal(state);
    }
  }

  function chooseTrump(state, suit, seat = 0) {
    if (state.phase !== "trump" || state.chooser !== seat || state.turn !== seat ||
        !state.humanSeats.includes(seat) || ![0, 1, 2, 3].includes(suit)) {
      throw new RangeError("A suit must be selected by the first player");
    }
    state.trump = suit;
    frame(state, "trump", {seat, suit});
    completeDeal(state);
    runBots(state);
  }

  function legalBids(state) {
    if (state.phase !== "bid" || state.online && state.turn !== 0) return [];
    const amounts = Array.from({length: state.count + 1}, (_, bid) => bid);
    if (state.turn !== state.dealer) return amounts;
    const total = state.players.reduce((sum, p) => sum + (p.bid || 0), 0);
    return amounts.filter(bid => bid + total !== state.count);
  }

  function recordBid(state, bid) {
    const seat = state.turn;
    state.players[seat].bid = bid;
    if (state.turn === state.dealer) state.phase = "play";
    state.turn = clockwise(state, state.turn);
    frame(state, "bid", {seat, bid});
  }

  function leadSuit(trick) {
    const lead = trick[0];
    return lead.card.suit === -1 ? lead.suit : lead.card.suit;
  }

  function legalCards(state) {
    if (state.phase !== "play" || state.online && state.turn !== 0) return [];
    return legalFrom(state.players[state.turn].hand, state.trick, state.trump);
  }

  function legalFrom(hand, trick, trump) {
    if (!trick.length) return [...hand];
    const suit = leadSuit(trick);
    const jokers = hand.filter(card => card.suit === -1);
    const matches = hand.filter(card => card.suit === suit);
    if (matches.length) {
      const first = trick[0];
      if (first.card.suit === -1 && first.mode === "high") {
        const highest = matches.reduce((a, b) => a.rank > b.rank ? a : b);
        return [...jokers, highest];
      }
      return [...jokers, ...matches];
    }
    const trumps = hand.filter(card => card.suit === trump);
    return trumps.length ? [...jokers, ...trumps] : [...hand];
  }

  function winningEntry(trick, trump) {
    const suit = leadSuit(trick);
    function strength(entry, index) {
      const card = entry.card;
      if (card.suit === -1) {
        if (entry.mode === "low") return index === 0 ? 1 : -1;
        // A high joker leading a side suit ranks just below an actual trump.
        if (index === 0 && suit !== trump) return 50;
        // A second high joker beats the first high joker.
        return 100 + index;
      }
      if (card.suit === trump) return 60 + card.rank;
      if (card.suit === suit) return 20 + card.rank;
      return 0;
    }
    let bestIndex = 0;
    for (let i = 1; i < trick.length; i++) {
      if (strength(trick[i], i) > strength(trick[bestIndex], bestIndex)) bestIndex = i;
    }
    return trick[bestIndex];
  }

  function recordPlay(state, entry) {
    const hand = state.players[state.turn].hand;
    hand.splice(hand.indexOf(entry.card), 1);
    state.trick.push(entry);
    frame(state, "play", {seat: entry.seat, card: entry.card});
    if (state.trick.length === seats) {
      state.winner = winningEntry(state.trick, state.trump).seat;
      state.players[state.winner].won++;
      state.phase = "trick";
      state.turn = null;
      state.lastTrick = freezeRecord({
        round: state.round, winner: state.winner, cards: state.trick.map(copyEntry)
      });
      state.roundTricks.push(state.lastTrick);
      frame(state, "trick", {seat: state.winner});
      return;
    }
    state.turn = clockwise(state, state.turn);
  }

  function estimateBid(hand, trump) {
    let estimate = 0;
    for (const card of hand) {
      if (card.suit === -1) estimate += 0.9;
      else if (card.suit === trump) estimate += card.rank / 21;
      else if (card.rank > 11) estimate += (card.rank - 11) / 5;
    }
    return estimate;
  }

  function closestBid(legal, estimate) {
    return legal.reduce((a, b) => Math.abs(b - estimate) < Math.abs(a - estimate) ? b : a);
  }

  function priority(card, trump) {
    if (card.suit === -1) return 100;
    return card.rank + (card.suit === trump ? 20 : 0);
  }

  function wantsTrick(seat, trick, trump, bids, won, pairs) {
    const partner = (seat + 2) % seats;
    if (pairs && trick.length && won[partner] < bids[partner] && winningEntry(trick, trump).seat === partner) {
      return false;
    }
    return won[seat] < bids[seat];
  }

  function entryFor(seat, card, hand, trick, trump, take) {
    const entry = {seat, card, mode:null, suit:null};
    if (card.suit !== -1) return entry;
    entry.mode = take ? "high" : "low";
    if (!trick.length) {
      const length = [0, 0, 0, 0];
      for (const c of hand) if (c.suit >= 0) length[c.suit]++;
      entry.suit = take && trump !== null ? trump : length.indexOf(Math.max(...length));
    }
    return entry;
  }

  function straightforwardPlay(seat, hand, trick, trump, bids, won, pairs, noviceRng) {
    const choices = legalFrom(hand, trick, trump);
    const take = wantsTrick(seat, trick, trump, bids, won, pairs);
    const declare = card => entryFor(seat, card, hand, trick, trump, take);
    if (noviceRng && choices.length > 1 && noviceRng() < .46) {
      return declare(choices[Math.floor(noviceRng() * choices.length)]);
    }
    choices.sort((a, b) => priority(a, trump) - priority(b, trump));
    if (!trick.length) return declare(take ? choices[choices.length - 1] : choices[0]);
    const options = choices.map(declare);
    return options.find(entry =>
      (winningEntry([...trick, entry], trump) === entry) === take) || options[0];
  }

  // Sample possible hands from this player's own cards and the public record.
  // A discard off the led suit proves a void; discarding off trump too proves both.
  // Never read the server's undealt pack or an opponent's hand, even in solo play.
  function tableKnowledge(state, seat, hand) {
    const seen = new Set(hand.map(card => card.id));
    const voidSuits = startingOrder.map(() => new Set());
    const tricks = [...state.roundTricks.map(trick => trick.cards), state.trick];
    for (const trick of tricks) {
      if (!trick.length) continue;
      const suit = leadSuit(trick);
      for (const play of trick) {
        seen.add(play.card.id);
        if (play.card.suit < 0 || play.card.suit === suit) continue;
        voidSuits[play.seat].add(suit);
        if (play.card.suit !== state.trump) voidSuits[play.seat].add(state.trump);
      }
    }
    const opponents = startingOrder.filter(s => s !== seat);
    const pool = deckFaces.filter(card => !seen.has(card.id)).map(card => ({
      card, possible:opponents.filter(s => !voidSuits[s].has(card.suit))
    }));
    const sizes = startingOrder.map(s => hand.length - Number(state.trick.some(play => play.seat === s)));
    let seed = 5381 + state.round * 31 + seat;
    for (const id of seen) for (const ch of id) seed = (Math.imul(seed, 33) + ch.charCodeAt(0)) >>> 0;
    const rng = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
    return {pool, sizes, rng};
  }

  function sampleHands(knowledge, seat, hand) {
    const {pool, sizes, rng} = knowledge;
    const hands = startingOrder.map(() => []);
    hands[seat] = hand;
    const order = shuffle([...pool], rng).sort((a, b) => a.possible.length - b.possible.length);
    for (const {card, possible} of order) {
      let slots = 0;
      for (const s of possible) slots += sizes[s] - hands[s].length;
      if (!slots) return null;
      let pick = Math.floor(rng() * slots);
      for (const s of possible) {
        pick -= sizes[s] - hands[s].length;
        if (pick < 0) { hands[s].push(card); break; }
      }
    }
    return hands;
  }

  // Compare all legal choices on the same possible deals. Complete each sample
  // using the ordinary policy, scoring exact orders, bars and the partner's result.
  function simulatedScore(state, hands, initialBids, move, wonBefore, nextSeat) {
    const seat = state.turn, pairs = state.format === "pairs", trump = state.trump;
    const bids = initialBids.slice(), won = wonBefore.slice(), trick = state.trick.slice();
    const cards = hands.map(hand => hand.slice());
    let turn = seat, opening = null;
    if (state.phase === "bid") {
      bids[seat] = move;
      if (seat !== state.dealer && state.players[state.dealer].bid === null &&
          bids.reduce((sum, n) => sum + n, 0) === state.count) {
        bids[state.dealer] += bids[state.dealer] === state.count ? -1 : 1;
      }
      turn = state.leader;
    } else opening = move;
    while (cards[turn].length) {
      const entry = opening || straightforwardPlay(turn, cards[turn], trick, trump, bids, won, pairs);
      opening = null;
      cards[turn].splice(cards[turn].indexOf(entry.card), 1);
      trick.push(entry);
      if (trick.length === seats) {
        turn = winningEntry(trick, trump).seat;
        won[turn]++;
        trick.length = 0;
      } else turn = nextSeat[turn];
    }
    let value = 0;
    for (let s = 0; s < seats; s++) {
      const team = s === seat || (pairs && s === (seat + 2) % seats);
      const points = dealPoints(won[s], bids[s], state.set, state.penalty, state.count);
      value += team ? points : -points * (pairs ? .35 : .08);
    }
    return value;
  }

  function proChoice(state, options, fallback) {
    if (options.length === 1) return options[0];
    const seat = state.turn, hand = state.players[seat].hand;
    const knowledge = tableKnowledge(state, seat, hand);
    const won = state.players.map(player => player.won);
    const nextSeat = startingOrder.map(s => clockwise(state, s));
    const sums = options.map(() => 0);
    const target = hand.length === 1 ? 8 : 20;
    let sampled = 0;
    for (let trial = 0; sampled < target && trial < target * 3; trial++) {
      const hands = sampleHands(knowledge, seat, hand);
      if (!hands) continue;
      const bids = state.players.map((p, s) => p.bid ?? Math.round(estimateBid(hands[s], state.trump)));
      for (let i = 0; i < options.length; i++) {
        sums[i] += simulatedScore(state, hands, bids, options[i], won, nextSeat);
      }
      sampled++;
    }
    if (!sampled) return fallback;
    return options[sums.indexOf(Math.max(...sums))];
  }

  function botBid(state, difficulty) {
    const hand = state.players[state.turn].hand;
    let estimate = estimateBid(hand, state.trump);
    const legal = legalBids(state);
    if (difficulty === "novice") {
      const rng = randomSources.get(state) || Math.random;
      estimate += (rng() - .5) * 2.8;
    }
    const basic = closestBid(legal, estimate);
    if (difficulty !== "pro") return basic;
    const options = legal.slice().sort((a,b) => Math.abs(a - estimate) - Math.abs(b - estimate));
    return proChoice(state, options, basic);
  }

  function botPlay(state, difficulty) {
    const seat = state.turn, hand = state.players[seat].hand;
    const basic = straightforwardPlay(seat, hand, state.trick, state.trump,
      state.players.map(p => p.bid), state.players.map(p => p.won), state.format === "pairs",
      difficulty === "novice" ? randomSources.get(state) || Math.random : null);
    if (difficulty !== "pro") return basic;
    const options = [basic];
    const add = entry => {
      if (!options.some(e => e.card.suit === entry.card.suit && e.card.rank === entry.card.rank &&
          e.mode === entry.mode && e.suit === entry.suit)) options.push(entry);
    };
    for (const card of legalCards(state)) {
      if (card.suit >= 0) { add({seat, card, mode:null, suit:null}); continue; }
      for (const mode of ["high", "low"]) {
        for (const suit of state.trick.length ? [null] : [0,1,2,3]) add({seat, card, mode, suit});
      }
    }
    return proChoice(state, options, basic);
  }

  function runBots(state) {
    while ((state.phase === "bid" || state.phase === "play") && !state.humanSeats.includes(state.turn)) {
      if (state.phase === "bid") recordBid(state, botBid(state, state.difficulty));
      else recordPlay(state, botPlay(state, state.difficulty));
    }
  }

  function replaceWithBot(state, seat) {
    if (seat === 0 || !state.humanSeats.includes(seat)) throw new RangeError("Invalid replacement seat");
    // Keep the score column and the nickname that its owner chose.
    state.players[seat].takenOver = true;
    state.humanSeats = state.humanSeats.filter(human => human !== seat);
    if (state.phase === "trump" && state.chooser === seat) {
      state.trump = botTrump(state, seat, state.difficulty);
      state.turn = null;
      state.phase = "reveal";
      frame(state, "trump", {seat, suit: state.trump});
    }
    runBots(state);
  }

  function bid(state, amount, seat = 0) {
    if (state.turn !== seat || !state.humanSeats.includes(seat) || !legalBids(state).includes(amount)) throw new RangeError("Invalid bid");
    recordBid(state, amount);
    runBots(state);
  }

  function play(state, cardId, mode, declaredSuit, seat = 0) {
    const card = legalCards(state).find(card => card.id === cardId);
    if (state.turn !== seat || !state.humanSeats.includes(seat) || !card) throw new RangeError("Invalid card");
    const joker = card.suit === -1;
    if (joker && mode !== "high" && mode !== "low") throw new RangeError("Declare the joker");
    if (joker && !state.trick.length && ![0, 1, 2, 3].includes(declaredSuit)) {
      throw new RangeError("Declare the suit");
    }
    recordPlay(state, {
      seat, card, mode: joker ? mode : null,
      suit: joker && !state.trick.length ? declaredSuit : null
    });
    runBots(state);
  }

  function autoTurn(state, seat) {
    if (state.turn !== seat || !state.humanSeats.includes(seat)) throw new RangeError("No waiting player");
    if (state.phase === "trump") return chooseTrump(state, botTrump(state, seat, "novice"), seat);
    if (state.phase === "bid") return bid(state, botBid(state, "novice"), seat);
    if (state.phase !== "play") throw new RangeError("No automatic action in this phase");
    const entry = botPlay(state, "novice");
    play(state, entry.card.id, entry.mode, entry.suit, seat);
  }

  function elephantReward() {
    return 400;
  }

  function premiumCuts(deals, protectedSeats, cutter, format) {
    const cuts = [];
    for (let seat = 0; seat < seats; seat++) {
      if (protectedSeats.includes(seat) || (format === "pairs" && seat === (cutter + 2) % seats)) continue;
      let best = null;
      for (const deal of deals) {
        const {bid, won, delta} = deal.players[seat];
        if (bid > 0 && won === bid && delta > (best?.points ?? 0)) {
          best = {seat, round: deal.round, points: delta};
        }
      }
      if (best) cuts.push(best);
    }
    return cuts;
  }

  // The cut belongs to the end of the set. Earlier immutable deal records keep
  // their original scores so the sheet can display exactly which one was lost.
  function settlePremium(state, lastDeal) {
    if (lastDeal.round % 4 !== 3) return;
    const deals = [...state.history.slice(-3), lastDeal];
    if (deals.length !== 4 || deals.some(deal => deal.set !== lastDeal.set)) return;
    // The host's score-sheet columns define priority even when a guest views a rotated table.
    const qualifiers = startingOrder.filter(seat =>
      deals.every(deal => deal.players[seat].bid === deal.players[seat].won));
    if (!qualifiers.length) return;

    const [winner, cutter = winner] = qualifiers;
    const bonus = Math.max(...deals.map(deal => deal.players[winner].delta));
    const cuts = premiumCuts(deals.slice(0, -1), qualifiers, cutter, state.format);
    const player = state.players[winner];
    player.bonus = bonus;
    player.delta += bonus;
    player.points += bonus;
    lastDeal.players[winner].delta = player.delta;
    lastDeal.players[winner].points = player.points;
    for (const {seat, points} of cuts) {
      state.players[seat].points -= points;
      lastDeal.players[seat].points = state.players[seat].points;
    }
    lastDeal.premium = {winner, cutter, qualifiers, bonus, cuts};
  }

  function restorePremiumCuts(state) {
    // Keep the historical correction for pre-bonus saves. New settlements are
    // already final; loading them must not repeat a bonus or replace its cuts.
    const legacy = deal => deal.premium && deal.premium.bonus === undefined;
    if (!state.history.some(legacy)) return;
    const corrections = Array(seats).fill(0);
    state.history = state.history.map((deal, index, history) => {
      if (legacy(deal)) {
        const {winner, cuts: oldCuts} = deal.premium;
        const cuts = premiumCuts(history.slice(index - 3, index + 1), [winner], winner, state.format);
        for (const cut of oldCuts) corrections[cut.seat] += cut.points;
        for (const cut of cuts) corrections[cut.seat] -= cut.points;
        deal = {...deal, premium: {winner, cuts}};
      }
      if (!corrections.some(Boolean)) return deal;
      const players = deal.players.map((player, seat) => ({
        ...player, points: player.points + corrections[seat]
      }));
      return {...deal, players};
    });
    state.players.forEach((player, seat) => { player.points += corrections[seat]; });
  }

  function dealPoints(won, bid, set, penalty, count) {
    if (bid > 0 && !won) return -penaltyForSet(penalty, set);
    if (won !== bid) return won * (set === 3 ? 20 : 10);
    if (set === 3) return elephantReward();
    return won === count ? won * 100 : (won + 1) * 50;
  }

  function finishDeal(state) {
    for (const player of state.players) {
      player.delta = dealPoints(player.won, player.bid, state.set, state.penalty, state.count);
      player.points += player.delta;
    }
    state.phase = state.round === state.totalRounds - 1 ? "end" : "round";
    const lastDeal = {
      round: state.round, set: state.set, dealer: state.dealer, trump: state.trump,
      indicator: state.indicator && {...state.indicator},
      players: state.players.map(({bid, won, delta, points}) => ({bid, won, delta, points})),
      tricks: [...state.roundTricks]
    };
    settlePremium(state, lastDeal);
    state.history.push(freezeRecord(lastDeal));
    frame(state, "score");
  }

  function next(state) {
    if (state.phase === "lottery") {
      deal(state);
    } else if (state.phase === "reveal") {
      completeDeal(state);
    } else if (state.phase === "trick") {
      if (state.players[0].hand.length === 0) {
        finishDeal(state);
        return;
      }
      state.trick = [];
      state.turn = state.leader = state.winner;
      state.winner = null;
      state.phase = "play";
    } else if (state.phase === "round") {
      state.round++;
      deal(state);
    } else {
      throw new RangeError("Cannot advance during this phase");
    }
    runBots(state);
  }

  function restore(state) {
    const phases = ["lottery", "reveal", "trump", "bid", "play", "trick", "round", "end"];
    if (!state || state.online || state.version !== 1 || !phases.includes(state.phase) ||
        !penalties.includes(state.penalty) || ![undefined, "solo", "pairs"].includes(state.format) ||
        !Array.isArray(state.players) ||
        state.players.length !== seats || !state.players.every(player => Array.isArray(player.hand)) ||
        !Array.isArray(state.lottery) || !Array.isArray(state.remaining) ||
        !Array.isArray(state.roundTricks) || !Array.isArray(state.trick) ||
        !Array.isArray(state.history) || !Number.isInteger(state.round) ||
        state.round < 0 || state.round >= 20) {
      throw new RangeError("Invalid saved game");
    }
    state.format ??= "solo";
    if (!deckIds.includes(state.deckId)) state.deckId = "default";
    state.difficulty ??= "amateur";
    if (!difficulties.includes(state.difficulty)) throw new RangeError("Invalid bot difficulty");
    state.humanSeats ??= [0];
    if (!Array.isArray(state.humanSeats) || !state.humanSeats.includes(0) ||
        new Set(state.humanSeats).size !== state.humanSeats.length ||
        !state.humanSeats.every(seat => Number.isInteger(seat) && seat >= 0 && seat < seats)) {
      throw new RangeError("Invalid human seats");
    }
    const order = seatOrder(state);
    if (!Array.isArray(order) || order.length !== seats || !startingOrder.every(player => order.includes(player)) ||
        state.humanSeats.some(player => order[player] !== player) ||
        (state.format === "pairs" && order.some((player, position) => player % 2 !== position % 2))) {
      throw new RangeError("Invalid seating order");
    }
    state.players.forEach((player, seat) => {
      player.name ??= legacyNames[seat];
      if (!state.humanSeats.includes(seat) && !player.takenOver && player.name === "Пыцык") player.name = "Пцык";
    });
    restorePremiumCuts(state);
    state.history.forEach(freezeRecord);
    state.roundTricks.forEach(freezeRecord);
    freezeRecord(state.lastTrick);
    return state;
  }

  return {
    create, restore, takeTimeline, legalBids, legalCards, rotatingTrumps, elephantReward, seatOrder, difficulties,
    penalties, penaltyForSet, deckIds,
    chooseTrump: command(chooseTrump), bid: command(bid), play: command(play), next: command(next),
    replaceWithBot: command(replaceWithBot), autoTurn: command(autoTurn)
  };
})();
