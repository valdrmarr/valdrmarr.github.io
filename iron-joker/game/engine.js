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
  const deckIds = Object.freeze(["default", "bee", "atlas", "russian"]);
  function normalizeDeck(id, fallback = "default") {
    return id === "standard" ? "bee" : deckIds.includes(id) ? id : fallback;
  }

  function penaltyForSet(penalty, set) {
    return set === 3 || penalty === 500 ? penalty : penalty / 2;
  }
  const randomSources = new WeakMap();
  const timelines = new WeakMap();

  // The deck never changes a card's identity, suit or rank. Keep one immutable
  // presentation copy, while every frame retains its own hand and deck order.
  const visualCards = new WeakMap();
  function visualCard(card) {
    let copy = visualCards.get(card);
    if (!copy) {
      copy = Object.freeze({...card});
      visualCards.set(card,copy);
    }
    return copy;
  }

  function copyEntry(entry) {
    return {...entry, card: visualCard(entry.card)};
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
      players: state.players.map(player => ({...player, hand: player.hand.map(visualCard)})),
      remaining: state.remaining.map(visualCard),
      indicator: state.indicator && visualCard(state.indicator),
      trick: state.trick.map(copyEntry),
      lottery: state.lottery.map(copyEntry),
      history: [...state.history],
      roundTricks: [...state.roundTricks]
    };
    const event = {type, ...details, state: snapshot};
    if (details.card) event.card = visualCard(details.card);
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
    // At selection time only our own three cards are visible.
    const hand = state.players[seat].hand;
    // With no long suit, preserve the value of high cards in separate
    // suits by taking away the opponents' chance to trump them.
    if (state.set === 2 && new Set(hand.map(card => card.suit)).size === 3 &&
        hand.filter(card => card.suit >= 0 && card.rank >= 13).length >= 2) return null;
    const weights = [0, 0, 0, 0];
    for (const card of hand) {
      if (card.suit < 0) continue;
      weights[card.suit] += difficulty === "novice" ? card.rank - 5 : 10 + (card.rank - 6) * .9;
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
    // Only an explicit null means no trump. A missing suit is still invalid.
    if (state.set !== 2 || state.phase !== "trump" || state.chooser !== seat || state.turn !== seat ||
        !state.humanSeats.includes(seat) || ![0, 1, 2, 3, null].includes(suit)) {
      throw new RangeError("The first player must choose a suit or no trump");
    }
    state.trump = suit;
    state.turn = null;
    state.phase = "reveal";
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
    const highest = trick[0].card.suit === -1 && trick[0].mode === "high";
    // One scan, preserving the original order of jokers then ordinary cards.
    // Called for every hypothetical player in each rollout.
    let matches, trumps, jokers;
    for (const card of hand) {
      if (card.suit === -1) (jokers ??= []).push(card);
      else if (card.suit === suit) {
        if (!matches) matches = [card];
        else if (!highest) matches.push(card);
        else if (card.rank > matches[0].rank) matches[0] = card;
      } else if (!matches && card.suit === trump) (trumps ??= []).push(card);
    }
    const forced = matches || trumps;
    if (!forced) return [...hand];
    return jokers ? jokers.concat(forced) : forced;
  }

  function strength(card, mode, index, suit, trump) {
    if (card.suit === -1) {
      if (mode === "low") return index === 0 ? 1 : -1;
      // A high joker leading a side suit ranks just below an actual trump.
      if (index === 0 && suit !== trump) return 50;
      // A second high joker beats the first high joker.
      return 100 + index;
    }
    if (card.suit === trump) return 60 + card.rank;
    if (card.suit === suit) return 20 + card.rank;
    return 0;
  }

  function winningIndex(trick, suit, trump) {
    let bestIndex = 0, best = -Infinity;
    for (let i = 0; i < trick.length; i++) {
      const entry = trick[i];
      const value = strength(entry.card, entry.mode, i, suit, trump);
      if (value > best) { best = value; bestIndex = i; }
    }
    return bestIndex;
  }

  function winningEntry(trick, trump) {
    return trick[winningIndex(trick, leadSuit(trick), trump)];
  }

  function recordPlay(state, entry, show = true) {
    const hand = state.players[state.turn].hand;
    hand.splice(hand.indexOf(entry.card), 1);
    state.trick.push(entry);
    if (show && !state.sweep) frame(state, "play", {seat: entry.seat, card: entry.card});
    if (state.trick.length === seats) {
      state.winner = winningEntry(state.trick, state.trump).seat;
      state.players[state.winner].won++;
      state.phase = "trick";
      state.turn = null;
      state.lastTrick = freezeRecord({
        round: state.round, winner: state.winner, cards: state.trick.map(copyEntry)
      });
      state.roundTricks.push(state.lastTrick);
      if (state.finishHigh && (!state.finishHigh.all || !state.players[state.finishHigh.seat].hand.length)) {
        delete state.finishHigh;
      }
      if (!state.sweep) frame(state, "trick", {seat: state.winner});
      return;
    }
    state.turn = clockwise(state, state.turn);
  }

  function estimateBid(hand, trump) {
    // Count controls rather than face values. A king in a short side suit
    // is much less secure than a king in a no-trump deal.
    let estimate = 0;
    for (const card of hand) {
      if (card.suit < 0) estimate += .93;
      else if (card.suit === trump) estimate += .2 + (card.rank - 6) ** 2 * .012;
      else if (trump === null) estimate += [0,0,.01,.03,.08,.17,.35,.58,.86][card.rank-6];
      else estimate += [0,0,0,0,.01,.06,.16,.3,.62][card.rank-6];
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

  // The policy only needs the cheapest card, strongest two, or cheapest ace.
  // Lower ties keep the first card and higher ties keep the last, as in a
  // stable sort. Never reorder the actual hand (including sampled hands).
  function chooseLead(hand, trump, take, style) {
    if (!take) {
      let low = hand[0];
      for (let i = 1; i < hand.length; i++) {
        if (priority(hand[i], trump) < priority(low, trump)) low = hand[i];
      }
      return low;
    }
    let high = hand[0], second = null, ace = high.rank === 14 ? high : null;
    for (let i = 1; i < hand.length; i++) {
      const card = hand[i];
      const value = priority(card, trump);
      if (style === 1 && card.rank === 14 && (!ace || value < priority(ace, trump))) ace = card;
      if (value >= priority(high, trump)) {
        second = high;
        high = card;
      } else if (!second || value >= priority(second, trump)) second = card;
    }
    if (style === 1) return ace || high;
    return style === 2 ? second : high;
  }

  // Simple, legal play for the novice and for the one-turn AFK replacement.
  // Rollouts also use this policy with varied leads and conservation of honors.
  function straightforwardPlay(seat, hand, trick, trump, bids, won, pairs, style = 0) {
    const suit = trick.length ? leadSuit(trick) : null;
    const best = trick.length ? winningIndex(trick, suit, trump) : -1;
    const top = best < 0 ? null : trick[best].seat;
    const support = pairs && top === (seat + 2) % seats && won[top] < bids[top];
    const take = !support && won[seat] < bids[seat];
    if (hand.length === 1) return entryFor(seat, hand[0], hand, trick, trump, take);
    if (!trick.length) return entryFor(seat, chooseLead(hand, trump, take, style), hand, trick, trump, take);
    const choices = legalFrom(hand, trick, trump);
    if (choices.length === 1) return entryFor(seat, choices[0], hand, trick, trump, take);

    // Every candidate competes with the same current winner. Only build
    // an entry for the chosen card, keeping comparisons identical to a play.
    const threshold = strength(trick[best].card, trick[best].mode, best, suit, trump);
    const highWin = !take || (style === 2 && trick.length < 3);
    const shedHigh = !take && style !== 1;
    let win, loss;
    for (const card of choices) {
      const value = priority(card, trump);
      if (strength(card, take ? "high" : "low", trick.length, suit, trump) > threshold) {
        if (!win || (highWin ? value >= priority(win, trump) : value < priority(win, trump))) win = card;
      } else if (!loss) loss = card;
      else if (shedHigh) {
        // Keep a joker if an ordinary high card can be discarded instead.
        if (card.suit >= 0 && (loss.suit < 0 || value >= priority(loss, trump))) loss = card;
      } else if (value < priority(loss, trump)) loss = card;
    }
    return entryFor(seat, take ? win || loss : loss || win, hand, trick, trump, take);
  }

  function policyRandom(state, seat) {
    // Independent of the actual shuffle. Trial count and bot level can never
    // determine the next deck, and loading a game repeats the same decision.
    let seed = 5381 + state.round * 31 + seat;
    for (const card of state.players[seat].hand) {
      seed = (Math.imul(seed, 33) + card.suit * 16 + card.rank) >>> 0;
    }
    return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  }

  // Both planning levels only infer opponents' cards from public evidence.
  // A discard off the led suit proves a void; discarding off trump too proves both.
  function tableKnowledge(state, seat, hand, rng) {
    const seen = new Set(hand.map(card => card.id));
    const voidSuits = startingOrder.map(() => new Set());
    // On a high joker the highest ordinary card of the requested suit
    // is mandatory. A joker or an off-suit trump reveals no rank ceiling.
    const ceilings = startingOrder.map(() => [14,14,14,14]);
    const tricks = [...state.roundTricks.map(trick => trick.cards), state.trick];
    for (const trick of tricks) {
      if (!trick.length) continue;
      const suit = leadSuit(trick);
      for (const play of trick) {
        seen.add(play.card.id);
        if (play.card.suit < 0) continue;
        if (play.card.suit === suit) {
          if (trick[0].card.suit < 0 && trick[0].mode === "high") {
            ceilings[play.seat][suit] = Math.min(ceilings[play.seat][suit], play.card.rank);
          }
          continue;
        }
        voidSuits[play.seat].add(suit);
        if (play.card.suit !== state.trump) voidSuits[play.seat].add(state.trump);
      }
    }
    const opponents = startingOrder.filter(s => s !== seat);
    // In the third set the exposed top card is dealt to the original leader.
    // In set one it goes back into a blind cut, so its owner remains unknown.
    const fixed = state.set === 3 ? state.indicator?.id : null;
    const capacity = [0,0,0,0];
    const pool = [];
    for (const card of deckFaces) {
      if (seen.has(card.id)) continue;
      const owner = card.id === state.earlyHigh?.card.id ? state.earlyHigh.seat
        : card.id === fixed ? clockwise(state, state.dealer) : null;
      const possible = opponents.filter(s => (owner === null || owner === s) &&
        !voidSuits[s].has(card.suit) && (card.suit < 0 || card.rank <= ceilings[s][card.suit]));
      for (const s of possible) capacity[s]++;
      pool.push({card, possible});
    }
    const sizes = startingOrder.map(s => hand.length - Number(state.trick.some(play => play.seat === s)));
    return {pool, sizes, capacity, rng};
  }

  function sampleHands(knowledge, seat, hand) {
    const {pool, sizes, rng} = knowledge;
    const available = knowledge.capacity.slice();
    const hands = startingOrder.map(() => []);
    hands[seat] = hand;
    const order = shuffle([...pool], rng).sort((a, b) => a.possible.length - b.possible.length);
    for (const {card, possible} of order) {
      let slots = 0;
      // Single-owner cards go first. For the remaining two/three-owner
      // cards, reserve each seat's last possible choices before drawing.
      // With three opponents a pair can use every remaining card, so
      // these one-seat checks are sufficient after the forced assignments.
      let required = null;
      for (const s of possible) {
        const left = sizes[s] - hands[s].length;
        if (left > available[s]) return null;
        if (left && left === available[s]) required = s;
        available[s]--;
        slots += left;
      }
      if (!slots) return null;
      if (required !== null) {
        hands[required].push(card);
        continue;
      }
      let pick = Math.floor(rng() * slots);
      for (const s of possible) {
        pick -= sizes[s] - hands[s].length;
        if (pick < 0) { hands[s].push(card); break; }
      }
    }
    return hands;
  }

  // Evaluate the same legal branches as a human, including the suit and
  // high/low call of a leading joker. Either physical joker has the same value.
  function playOptions(seat, hand, trick, trump, early) {
    if (early?.seat === seat) {
      const card = hand.find(c => c.id === early.card.id);
      if (card) return [entryFor(seat, card, hand, trick, trump, true)];
    }
    const options = [];
    let joker = false;
    for (const card of legalFrom(hand, trick, trump)) {
      if (card.suit >= 0) options.push({seat, card, mode:null, suit:null});
      else if (!joker) {
        joker = true;
        for (const mode of ["high", "low"]) {
          for (const suit of trick.length ? [null] : [0,1,2,3]) options.push({seat, card, mode, suit});
        }
      }
    }
    return options;
  }

  function contractValues(state, pro) {
    const prior = state.history.filter(record => record.set === state.set);
    // Keep a narrow, reliable bid preferable to a spectacular but unlikely one.
    // Also value keeping a premium alive, especially on the last deal in a set.
    const exact = pro ? 100 : 24;
    return startingOrder.map(seat => {
      if (!prior.length || prior.some(d => d.players[seat].bid !== d.players[seat].won)) return exact;
      const best = Math.max(...prior.map(d => d.players[seat].delta));
      return exact + (prior.length === 3 ? best : best * (prior.length === 2 ? .35 : .12));
    });
  }

  // Scores are planning values only. Real points and premium cuts are still
  // computed by finishDeal. A partner's contract matters as much as our own.
  function utilities(state, won, bids, bonuses) {
    const values = startingOrder.map(s => {
      const points = dealPoints(won[s], bids[s], state.set, state.penalty, state.count);
      return points + (won[s] === bids[s] ? bonuses[s] : 0);
    });
    const total = values[0] + values[1] + values[2] + values[3];
    if (state.format === "pairs") {
      const a = values[0] + values[2], b = total - a;
      return [a-b, b-a, a-b, b-a];
    }
    return values.map(value => value - .10 * (total - value));
  }

  // Max^n on ONE hypothetical deal. Score every candidate before selecting
  // a move across all samples. The solver never receives a true rival hand.
  function solveEnd(state, options, bonuses, sample, budget) {
    const hands = sample.map(cards => cards.slice());
    const bids = state.players.map(p => p.bid);
    const won = state.players.map(p => p.won);
    const next = startingOrder.map(s => clockwise(state, s));
    const memo = new Map();
    const initialTrick = state.trick.slice();
    // At most two cards per hand. Since cards never switch hands in
    // search, a bit per remaining card identifies all four ordered subsets.
    const bits = new Map();
    for (const hand of hands) for (const card of hand) bits.set(card, 1 << bits.size);
    let remaining = (1 << bits.size) - 1;
    function evaluate(turn, trick, entry) {
      const hand = hands[turn];
      const index = hand.indexOf(entry.card);
      hand.splice(index, 1);
      const bit = bits.get(entry.card);
      remaining ^= bit;
      trick.push(entry);
      let values;
      if (trick.length < seats) values = search(next[turn], trick);
      else {
        const winner = winningEntry(trick, state.trump).seat;
        won[winner]++;
        if (!hand.length) values = utilities(state, won, bids, bonuses);
        else {
          // Each seat wins at most nine tricks. Pack the four counts as
          // four decimal digits instead of constructing nested hand strings.
          const score = ((won[0] * 10 + won[1]) * 10 + won[2]) * 10 + won[3];
          const key = (remaining * seats + winner) * 10000 + score;
          values = memo.get(key);
          if (!values) {
            values = search(winner, []);
            if (values) memo.set(key, values);
          }
        }
        won[winner]--;
      }
      trick.pop();
      remaining ^= bit;
      hand.splice(index, 0, entry.card);
      return values;
    }
    function search(turn, trick) {
      if (--budget.nodes < 0) return null;
      let best = null;
      for (const entry of playOptions(turn, hands[turn], trick, state.trump, state.earlyHigh)) {
        const values = evaluate(turn, trick, entry);
        if (!values) return null;
        if (!best || values[turn] > best[turn]) best = values;
      }
      return best;
    }
    const scores = [];
    for (const move of options) {
      const result = evaluate(state.turn, initialTrick, move);
      if (!result) return null;
      scores.push(result[state.turn]);
    }
    return scores;
  }

  function simulatedScore(state, hands, initialBids, move, wonBefore, nextSeat, bonuses, styles) {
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
      const announced = state.earlyHigh?.seat === turn && cards[turn].find(c => c.id === state.earlyHigh.card.id);
      const entry = opening || (announced ? entryFor(turn, announced, cards[turn], trick, trump, true)
        : straightforwardPlay(turn, cards[turn], trick, trump, bids, won, pairs, styles[turn]));
      opening = null;
      // Preserve hand order without allocating a removed-card array on
      // every simulated play.
      const hand = cards[turn];
      for (let i = hand.indexOf(entry.card); i < hand.length - 1; i++) hand[i] = hand[i+1];
      hand.pop();
      trick.push(entry);
      if (trick.length === seats) {
        turn = winningEntry(trick, trump).seat;
        won[turn]++;
        trick.length = 0;
      } else turn = nextSeat[turn];
    }
    return utilities(state, won, bids, bonuses)[seat];
  }

  function plan(state, difficulty, options, fallback) {
    if (options.length === 1) return options[0];
    const seat = state.turn, hand = state.players[seat].hand;
    const pro = difficulty === "pro";
    const bonuses = contractValues(state, pro);
    const rng = policyRandom(state, seat);
    const knowledge = tableKnowledge(state, seat, hand, rng);
    const budget = {nodes: pro && state.phase === "play" && hand.length <= 2 ? 1500 : 0};
    const won = state.players.map(player => player.won);
    const nextSeat = startingOrder.map(s => clockwise(state, s));
    const target = pro ? Math.min(20, Math.max(8, Math.floor(100 / options.length))) : 6;
    const estimate = pro && state.phase === "bid" ? estimateBid(hand, state.trump) : null;
    // Regularize the rollout estimate. A hand that only wins seven tricks if
    // everyone makes the same opening mistake should not be bid for seven.
    const sums = options.map(bid => estimate === null ? 0 : -22 * target * Math.abs(bid - estimate));
    let sampled = 0;
    for (let trial = 0; sampled < target && trial < target * 3; trial++) {
      const hands = sampleHands(knowledge, seat, hand);
      if (!hands) continue;
      const solved = budget.nodes > 0 && solveEnd(state, options, bonuses, hands, budget);
      if (solved) {
        for (let i = 0; i < options.length; i++) sums[i] += solved[i];
        sampled++;
        continue;
      }
      const bids = state.players.map((p, s) => p.bid ?? Math.max(0,
        Math.round(estimateBid(hands[s], state.trump) + (rng() - .5) * 1.25)));
      const styles = startingOrder.map(s => !sampled || s === seat ? 0 : Math.floor(rng() * 3));
      for (let i = 0; i < options.length; i++) {
        sums[i] += simulatedScore(state, hands, bids, options[i], won, nextSeat, bonuses, styles);
      }
      sampled++;
    }
    if (!sampled) return fallback;
    return options[sums.indexOf(Math.max(...sums))];
  }

  function botBid(state, difficulty) {
    const hand = state.players[state.turn].hand;
    const estimate = estimateBid(hand, state.trump);
    const legal = legalBids(state);
    if (difficulty === "novice") {
      // Play weak hands conservatively. A joker or an ace of trumps is
      // enough to try for one even without any other likely winners.
      const anchor = hand.some(c => c.suit < 0 || (c.suit === state.trump && c.rank === 14));
      const jitter = (policyRandom(state, state.turn)() - .5) * .875;
      return closestBid(legal, !anchor && estimate < 1.2 ? 0 : Math.max(1, estimate * .93 + jitter));
    }
    const basic = closestBid(legal, estimate);
    const radius = difficulty === "pro" ? 2.5 : 1.5;
    const options = legal.filter(b => Math.abs(b - estimate) <= radius)
      .sort((a,b) => Math.abs(a - estimate) - Math.abs(b - estimate));
    return plan(state, difficulty, options, basic);
  }

  function botPlay(state, difficulty) {
    const seat = state.turn, hand = state.players[seat].hand;
    const basic = straightforwardPlay(seat, hand, state.trick, state.trump,
      state.players.map(p => p.bid), state.players.map(p => p.won), state.format === "pairs");
    if (difficulty === "novice") return basic;
    const options = playOptions(seat, hand, state.trick, state.trump);
    const first = options.findIndex(e => e.card.id === basic.card.id && e.mode === basic.mode && e.suit === basic.suit);
    if (first > 0) options.unshift(...options.splice(first, 1));
    return plan(state, difficulty, options, basic);
  }

  // Only cards in the caller's own hand and public plays determine eligibility.
  // A single joker must never stand in for two, even on a delayed network command.
  function slamSize(state, seat = 0) {
    if (state.finishHigh || !state.humanSeats.includes(seat)) return 0;
    // A settled trick is still visible during collection, but the remaining
    // hand can already claim the next one before the first bot leads.
    if (state.phase === "play") {
      if (state.trick.some(entry => entry.seat === seat)) return 0;
    } else if (state.phase !== "trick" || !startingOrder.includes(state.winner)) return 0;
    const hand = state.players[seat].hand;
    return (hand.length === 1 || hand.length === 2) && hand.every(c => c?.suit === -1) ? hand.length : 0;
  }

  function slam(state, cardId, all = false, seat = 0) {
    const size = slamSize(state, seat);
    if (!size || typeof all !== "boolean" || (all && size !== 2)) throw new RangeError("Недоступный ход джокером");
    const card = state.players[seat].hand.find(c => c.id === cardId);
    if (!card) throw new RangeError("Джокера нет в руке");
    if (state.phase === "trick") startTrick(state);
    state.finishHigh = {seat, all};
    if (all) {
      // Both jokers belong to this player. Resolve the two guaranteed tricks
      // through normal legal play, but publish only their combined result.
      const other = state.players[seat].hand.find(c => c.id !== cardId);
      state.sweep = freezeRecord({seat, cards:[{...card}, {...other}]});
    }
    if (seat !== state.turn) {
      // Announce now. Keep the actual trick in clockwise order so the leader
      // still chooses the suit and a second high joker still beats the first.
      state.earlyHigh = {seat, card, mode:"high", suit:null};
      if (!all) frame(state, "play", {seat, card});
    } else {
      recordPlay(state, entryFor(seat, card, [card], state.trick, state.trump, true));
    }
    runBots(state);
    if (all) {
      next(state);
      frame(state, "sweep", {seat});
    }
  }

  function runBots(state) {
    while (state.phase === "bid" || state.phase === "play") {
      const seat = state.turn;
      const claim = state.finishHigh;
      if (state.phase === "play" && claim) {
        const hand = state.players[seat].hand;
        if (seat === claim.seat) {
          const announced = state.earlyHigh;
          const card = announced ? hand.find(c => c.id === announced.card.id) : hand[0];
          delete state.earlyHigh;
          recordPlay(state, entryFor(seat, card, hand, state.trick, state.trump, true), !announced);
          continue;
        }
        // Only skip choices that cannot affect anyone's score. If a player
        // holds the other joker they still have their full high/low decision.
        if (claim.all || (hand.length === 1 && hand[0].suit !== -1)) {
          const card = legalFrom(hand, state.trick, state.trump)[0];
          recordPlay(state, {seat, card, mode:null, suit:null}, false);
          continue;
        }
      }
      if (state.humanSeats.includes(seat)) break;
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

  // Only scored deals have a history row. Count the seat that played
  // each joker, including both plays of a double, never the trick winner.
  function jokerCounts(deal) {
    if (deal.jokerCounts) return deal.jokerCounts;
    const counts = Array(seats).fill(0);
    for (const trick of deal.tricks || []) {
      for (const {seat, card} of trick.cards) if (card?.suit === -1) counts[seat]++;
    }
    return counts;
  }

  function finishDeal(state) {
    delete state.sweep;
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

  function startTrick(state) {
    state.trick = [];
    state.turn = state.leader = state.winner;
    state.winner = null;
    state.phase = "play";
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
      startTrick(state);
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
    if (state.format == null) state.format = "solo";
    state.deckId = normalizeDeck(state.deckId);
    if (state.difficulty == null) state.difficulty = "amateur";
    if (!difficulties.includes(state.difficulty)) throw new RangeError("Invalid bot difficulty");
    if (state.humanSeats == null) state.humanSeats = [0];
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
      if (player.name == null) player.name = legacyNames[seat];
      if (!state.humanSeats.includes(seat) && !player.takenOver && player.name === "Пыцык") player.name = "Пцык";
    });
    restorePremiumCuts(state);
    state.history.forEach(freezeRecord);
    state.roundTricks.forEach(freezeRecord);
    freezeRecord(state.lastTrick);
    freezeRecord(state.sweep);
    return state;
  }

  return {
    create, restore, takeTimeline, legalBids, legalCards, rotatingTrumps, elephantReward, seatOrder, difficulties, jokerCounts,
    penalties, penaltyForSet, deckIds, normalizeDeck, slamSize, slam: command(slam),
    chooseTrump: command(chooseTrump), bid: command(bid), play: command(play), next: command(next),
    replaceWithBot: command(replaceWithBot), autoTurn: command(autoTurn)
  };
})();
