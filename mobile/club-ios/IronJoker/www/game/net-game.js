// Shared by the authoritative server and legacy host. No private hands for watchers.
const TableNetGame = (() => {
  "use strict";
  const seatCount = 4;
  const avatars = new Set([...Array.from({length:19},(_,i)=>"face"+i),"flag", "historic", "modern", "tears", "mountains", "helmet"]);

  function avatarFor(value) {
    return avatars.has(value) ? value : "flag";
  }

  function setAvatars(state, choices) {
    for (const seat of state.humanSeats) state.players[seat].avatar = avatarFor(choices?.[seat]);
    return state;
  }

  function create({format = "solo", penalty = 500, seats, difficulty = "amateur", deckId = "default", avatars} = {}) {
    if (!Array.isArray(seats) || seats.filter(name => typeof name === "string").length < 2) {
      throw new RangeError("Для сетевой партии нужны хотя бы два игрока");
    }
    return setAvatars(JokerGame.create(penalty, Math.random, format, seats, difficulty, deckId), avatars);
  }

  function requireHuman(state, seat) {
    if (!Number.isInteger(seat) || !state.humanSeats.includes(seat)) {
      throw new RangeError("За этим местом нет подключённого игрока");
    }
  }

  function exec(state, seat, action) {
    requireHuman(state, seat);
    if (!action || typeof action !== "object" || Array.isArray(action)) throw new RangeError("Неизвестный ход");
    if (action.type === "next") {
      if (seat !== 0) throw new RangeError("Раздачу продолжает ведущий");
      return JokerGame.next(state);
    }
    if (action.type === "slam") {
      return JokerGame.slam(state, action.cardId, action.all, seat);
    }
    if (seat !== state.turn) throw new RangeError("Сейчас ход другого игрока");
    if (action.type === "trump") return JokerGame.chooseTrump(state, action.suit, seat);
    if (action.type === "bid") return JokerGame.bid(state, action.amount, seat);
    if (action.type === "play") {
      const card = state.players[seat].hand.find(card => card.id === action.cardId);
      if (!card || card.suit !== -1 && (action.mode != null || action.suit != null) ||
          state.trick.length && action.suit != null) throw new RangeError("Недопустимое объявление карты");
      return JokerGame.play(state, action.cardId, action.mode, action.suit, seat);
    }
    throw new RangeError("Неизвестный ход");
  }

  function relative(seat, viewer) {
    return seat == null ? null : (seat - viewer + seatCount) % seatCount;
  }

  function rotate(values, viewer) {
    return [...values.slice(viewer), ...values.slice(0, viewer)];
  }

  function visibleCard(card) {
    return card ? {id: card.id, suit: card.suit, rank: card.rank} : null;
  }

  function entry(play, viewer) {
    return {seat: relative(play.seat, viewer), card: visibleCard(play.card), mode: play.mode, suit: play.suit};
  }

  function finishedTrick(trick, viewer) {
    return trick && {
      round: trick.round, winner: relative(trick.winner, viewer),
      cards: trick.cards.map(play => entry(play, viewer))
    };
  }

  function result(deal, viewer) {
    const record = {
      round: deal.round, set: deal.set, dealer: relative(deal.dealer, viewer),
      trump: deal.trump, indicator: visibleCard(deal.indicator),
      players: rotate(deal.players, viewer).map(({bid, won, delta, points}) => ({bid, won, delta, points})),
      tricks: deal.tricks.map(trick => finishedTrick(trick, viewer))
    };
    if (deal.premium) {
      const {winner, cuts} = deal.premium;
      record.premium = {
        winner: relative(winner, viewer),
        cuts: cuts.map(({seat, round, points}) => ({seat: relative(seat, viewer), round, points}))
      };
      if (deal.premium.bonus !== undefined) {
        record.premium.bonus = deal.premium.bonus;
        record.premium.cutter = relative(deal.premium.cutter, viewer);
        record.premium.qualifiers = deal.premium.qualifiers.map(seat => relative(seat, viewer));
      }
    }
    return record;
  }

  // Only public results travel into the next game. Keep them in host seat
  // order in storage, then rotate the columns just like the live score sheet.
  function scoreSummary(state, viewer = 0) {
    return {
      phase:"end", format:state.format, count:state.count, round:state.round, set:state.set,
      penalty:state.penalty, hostSeat:relative(0,viewer), firstDealer:relative(state.firstDealer,viewer),
      players:rotate(state.players,viewer).map(({name,bid,won,points})=>({name,bid,won,points})),
      history:state.history.map(deal=>({
        ...result({...deal,tricks:[],indicator:null},viewer),
        jokerCounts:rotate(JokerGame.jokerCounts(deal),viewer)
      }))
    };
  }

  function snapshot(state, viewer, compact, historySince = 0, spectator = false) {
    requireHuman(state, viewer);
    const projected = {
      online: true, hostSeat: relative(0, viewer),
      seatOrder: rotate(JokerGame.seatOrder(state), viewer).map(player => relative(player, viewer)),
      humanSeats: state.humanSeats.map(seat => relative(seat, viewer)).sort((a, b) => a - b),
      version: state.version, penalty: state.penalty, deckId: state.deckId, format: state.format, difficulty: state.difficulty || "amateur", phase: state.phase,
      count: state.count, round: state.round, set: state.set, totalRounds: state.totalRounds,
      firstDealer: relative(state.firstDealer, viewer), dealer: relative(state.dealer, viewer),
      leader: relative(state.leader, viewer), chooser: relative(state.chooser, viewer),
      turn: relative(state.turn, viewer), winner: relative(state.winner, viewer),
      ...(state.finishHigh ? {finishHigh:{...state.finishHigh,seat:relative(state.finishHigh.seat,viewer)}} : {}),
      ...(state.earlyHigh ? {earlyHigh:entry(state.earlyHigh, viewer)} : {}),
      ...(state.sweep ? {sweep:{seat:relative(state.sweep.seat,viewer), cards:state.sweep.cards.map(visibleCard)}} : {}),
      trump: state.trump, indicator: visibleCard(state.indicator),
      remaining: Array(state.remaining.length).fill(null),
      players: rotate(state.players, viewer).map(({name, avatar, bid, won, delta, bonus, points, hand, takenOver}, seat) => ({
        name, bid, won, delta, bonus, points,
        ...(takenOver || state.humanSeats.includes((seat + viewer) % seatCount) ? {avatar:avatarFor(avatar)} : {}),
        ...(takenOver ? {takenOver: true} : {}),
        hand: !spectator && seat === 0 ? hand.map(visibleCard) : Array(hand.length).fill(null)
      })),
      trick: state.trick.map(play => entry(play, viewer)),
      // The public lottery grows card by card; never substitute the final list in an early event.
      lottery: state.lottery.map(({seat, card}) => ({seat: relative(seat, viewer), card: visibleCard(card)})),
      lastTrick: finishedTrick(state.lastTrick, viewer)
    };
    if (!compact) {
      projected.history = state.history.slice(historySince).map(deal => result(deal, viewer));
      projected.roundTricks = state.roundTricks.map(trick => finishedTrick(trick, viewer));
    }
    return projected;
  }

  function view(state, seat, {historySince = 0} = {}) {
    if (!Number.isInteger(historySince) || historySince < 0 || historySince > state.history.length) {
      throw new RangeError("Некорректное начало истории партии");
    }
    return snapshot(state, seat, false, historySince);
  }

  function event(frame, seat, {compact = false} = {}) {
    const message = {type: frame.type, state: snapshot(frame.state, seat, compact)};
    if (frame.automatic) message.automatic = true;
    if ("seat" in frame) message.seat = relative(frame.seat, seat);
    if ("card" in frame) message.card = frame.type === "deal" && frame.seat !== seat ? null : visibleCard(frame.card);
    if ("suit" in frame) message.suit = frame.suit;
    if ("bid" in frame) message.bid = frame.bid;
    return message;
  }

  function watch(state, historySince = 0) {
    return snapshot(state, 0, false, historySince, true);
  }
  return {create, exec, view, event, watch, avatarFor, setAvatars, scoreSummary, replaceWithBot: JokerGame.replaceWithBot};
})();
if (typeof window !== "undefined") window.TableNetGame = TableNetGame;
