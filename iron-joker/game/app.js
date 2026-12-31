"use strict";

const $ = id => document.getElementById(id);
const signs = TableSuits.signs;
const suits = TableSuits.names;
const rankWords = {11:"валет", 12:"дама", 13:"король", 14:"туз"};
const jokerModes = {high:"Сверху", low:"Снизу"};
const sets = ["Показ козыря", "Выбор козыря", "Парад слонов", "Бескозырка", "Козыри по очереди"];
const phases = {
  lottery:"Тянем до первого туза", deal:"Раздача карт", trump:"Открываем козырь",
  bid:"Заказ взяток", play:"Розыгрыш взятки", trick:"Взятка сыграна", score:"Подсчёт очков"
};
const saveKey = "trick-table.match.v1";
const difficultyNames = {novice:"Новичок", amateur:"Любитель", pro:"Профи"};
const difficultyHints = {
  novice:"Играет по простым правилам и иногда берёт лишнюю взятку.",
  amateur:"Оценивает силу руки и старается выполнить свой заказ.",
  pro:"Запоминает сыгранные карты и сравнивает возможные расклады соперников."
};
let state = null;
let displayedState = null;
let pendingJoker = null;
let playingFrames = false;
let generation = 0;
let advanceTimer;
let online = null;
let soloBeforeRoom = null;
let onlineRequest = null;
let clockTick, timedSeat, warnedDecision;
const deferredRoomUpdates = [];
const seatViews = [];
const handViews = new Map();
const fanPositions = new WeakMap();
let dealFan = null;

// Keep input, layout reads and the visual clock on the common browser frame.
// These callbacks have no authority over game deadlines or network polling.
function requestTableFrame(fn) {
  return window.TableFrames?.request ? window.TableFrames.request(fn) : requestAnimationFrame(fn);
}
function measureTableFrame(fn) {
  return window.TableFrames?.measure ? window.TableFrames.measure(fn) : requestTableFrame(fn);
}
function cancelTableFrame(id) {
  if (id == null) return;
  if (window.TableFrames?.cancel) window.TableFrames.cancel(id);
  else cancelAnimationFrame(id);
}

// Reusing the same node is important while a card is held or a label
// is animating. Do not invalidate the table for unchanged text/attributes.
function setText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}
function setAttr(node, name, value) {
  if (node.getAttribute(name) !== value) node.setAttribute(name,value);
}
function setHidden(node, hidden) {
  if (node.hidden !== hidden) node.hidden = hidden;
}

function cardLabel(card) {
  return card.suit === -1 ? "Джокер" : (rankWords[card.rank] || card.rank) + ", " + suits[card.suit];
}
function face(card, interactive = false) {
  return TableCards.create(card, {interactive, label:cardLabel(card)});
}
function countText(n) { return n + (n === 1 ? " карта" : n >= 2 && n <= 4 ? " карты" : " карт"); }
function scoreText(n) { return n > 0 ? "+" + n : String(n).replace("-", "−"); }
function namedSuit(suit) {
  const name = suits[suit];
  return name[0].toUpperCase() + name.slice(1) + " " + signs[suit];
}
function jokerDeclaration(entry, leading, trump) {
  if (!leading || !Number.isInteger(entry.suit)) {
    return {mode:jokerModes[entry.mode], instruction:"Без заказа масти"};
  }
  const suit = entry.suit;
  const isTrump = suit === trump;
  const name = isTrump ? "козырь" : suits[suit];
  if (entry.mode === "high") {
    const highest = isTrump ? "Высший" : ["Высшие", "Высшее", "Высший", "Высший"][suit];
    return {mode:"Сверху", instruction:highest + " " + name + " " + signs[suit]};
  }
  const takes = !isTrump && suit === 0 ? "забирают" : "забирает";
  return {mode:"Заказ", instruction:name[0].toUpperCase() + name.slice(1) + " " + takes + " " + signs[suit]};
}
function suitChoice(container, suit, action, label = suits[suit], trump = null) {
  const control = button(container, "", action, "suit-button suit-" + suit);
  const symbol = make("b","suit-symbol",signs[suit]);
  symbol.setAttribute("aria-hidden", "true");
  if (suit === trump) {
    control.classList.add("is-trump");
    label += " · " + suits[suit];
  }
  control.append(symbol, make("span","suit-name",suit === trump ? "Козырь" : suits[suit]));
  control.setAttribute("aria-label", label);
  control.title = label;
}
function playPrompt(view) {
  const lead = view.trick[0];
  if (!lead) return ["Ваш ход", "Вы открываете взятку"];
  if (lead.card.suit !== -1) return ["Ваш ход", "Масть хода · " + namedSuit(lead.card.suit)];
  const call = jokerDeclaration(lead, true, view.trump);
  const title = "Ваш ход · " + call.mode + " · " + call.instruction;
  const options = JokerGame.legalCards(view);
  const otherJoker = options.some(card => card.suit === -1);
  const suited = options.filter(card => card.suit !== -1);
  if (!suited.length) return [title, "Сыграйте джокером."];
  const alternative = otherJoker ? " или сыграйте джокером." : ".";
  if (suited.some(card => card.suit === lead.suit)) {
    const rank = lead.mode === "high" ? "старшую карту" : "любую карту";
    return [title, "Положите " + rank + " объявленной масти" + alternative];
  }
  if (view.trump !== null && suited.some(card => card.suit === view.trump)) {
    return [title, "Масти нет. Положите козырь (" + namedSuit(view.trump) + ")" + alternative];
  }
  return [title, "Масти нет. Можно сыграть любой картой."];
}
function make(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function say(title, hint = "") {
  if ($("status").textContent !== title) $("status").textContent = title;
  if ($("hint").textContent !== hint) $("hint").textContent = hint;
}
function button(container, title, handle, cls) {
  const b = make("button", cls, title);
  b.type = "button";
  b.onclick = handle;
  container.append(b);
  return b;
}
let lastSoloSave = null;
function readSave() {
  try {
    const saved = ClubStore.getItem(saveKey);
    lastSoloSave = saved;
    return saved ? JokerGame.restore(JSON.parse(saved)) : null;
  } catch { return null; }
}
function storeGame(newId) {
  if (!state || online || state.online) return false;
  const warning = $("solo-save-warning");
  try {
    const raw = JSON.stringify(state);
    ClubStore.setItem(saveKey, raw);
    if (newId) {
      try { ClubStore.setItem("iron-joker.club-solo", newId); }
      catch (error) {
        // Keep the previous match and its identity together.
        if (lastSoloSave === null) ClubStore.removeItem(saveKey);
        else ClubStore.setItem(saveKey, lastSoloSave);
        throw error;
      }
    }
    lastSoloSave = raw;
  } catch {
    if (!warning) {
      const box = make("div","menu-links");
      box.id = "solo-save-warning";
      const message = make("p","","Партия не сохранена. Если закрыть игру, последние ходы могут потеряться.");
      message.setAttribute("role","alert");
      box.append(message);
      button(box,"Повторить сохранение", () => {
        if (storeGame()) $("rules").close();
        else message.textContent = "Партия всё ещё не сохранена. Освободите место и повторите попытку.";
      });
      $("menu-online").after(box);
      if (!$("rules").open) openDialog("rules");
    }
    return false;
  }
  warning?.remove();
  return true;
}
const nicknameKey = "iron-joker.nickname";
function savedPlayerName() {
  try { return ClubStore.getItem(nicknameKey) || ""; } catch { return ""; }
}
function confirmPlayerName(input) {
  const name = input.value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  input.setCustomValidity(!name ? "Введите своё имя." : [...name].length > 24 ? "Имя может содержать до 24 символов." : "");
  if (!input.reportValidity()) return "";
  $("player-nick").value = $("room-nick").value = name;
  try { ClubStore.setItem(nicknameKey, name); } catch {}
  return name;
}
const originalPortraits = new Map([
  ["Попо", "art/seat-1.webp"], ["Шапир", "art/seat-2.webp"], ["Робе", "art/seat-3.webp"]
]);
// Row-major positions in the portrait sheet. The player's name is also its key in old saves.
const portraitTiles = ["Малхаз", "Вазген", "Доменти", "Кока", "Сандро", "Цупик", "Пцык", "Сос",
  "Вало", "Эбу", "Бубу", "Хох", "Чико"];
function showRoster(view) {
  previousScores = null;
  previousHeader = null;
  TableFormat.showPlayers(view);
  paintPresence(view.online ? online?.room : null);
  seatViews.forEach(({profile}, seat) => {
    seatViews[seat].shown = null;
    const player = view.players[seat];
    const human = view.humanSeats.includes(seat) || player.takenOver;
    const portrait = profile.querySelector(".avatar img");
    const tile = human ? -1 : portraitTiles.indexOf(player.name);
    portrait.classList.toggle("portrait-tile", tile >= 0);
    if (tile >= 0) {
      portrait.style.setProperty("--portrait-x", -25 * (tile % 4) + "%");
      portrait.style.setProperty("--portrait-y", -25 * Math.floor(tile / 4) + "%");
      setAttr(portrait,"src","art/bot-portraits.webp");
    } else {
      setAttr(portrait,"src",human ? TableAvatars.url(player.avatar) : originalPortraits.get(player.name) || "art/seat-0.webp");
    }
  });
}
function paintPresence(room) {
  // The DOM position changes with the deal. The player index is always
  // relative to this client, and the room roster is in absolute seat order.
  seatViews.forEach((target, i) => {
    const absent = room?.seats[(room.seat + i) % 4]?.online === false;
    if (target.absent === absent) return;
    target.absent = absent;
    target.seat.classList.toggle("is-offline",absent);
    setHidden(target.offline,!absent);
  });
}
function enterGame() {
  dealFan = null;
  handOrder = null;
  if (!state.online) botTurns.prepare();
  previousHand = null;
  window.TableReactions?.reset();
  window.ScoreExport?.remember(online?.previousSheet || null);
  if (!state.online) window.TableRoomUI?.enteredSolo?.();
  TableCards.setDeck(state.deckId);
  if (!seatViews.length) setupSeats();
  showRoster(state);
  TableMotion.closeLobbyFan();
  document.body.dataset.screen = "game";
  $("setup").hidden = true;
  $("game").hidden = false;
  TableMotion.prepareSurface?.(state.phase);
  if (!state.online) window.TableReactions?.solo(state);
  $("restart").hidden = false;
  $("penalty-note").textContent = TableOptions.penaltyNote(state.penalty) + " Колода «" + TableOptions.name(state.deckId) + "».";
}
function lobby() {
  TableMotion.discardReserve?.();
  resetHandMetrics();
  botTurns.close();
  $("solo-save-warning")?.remove();
  window.TableReactions?.reset();
  window.ScoreExport?.remember(null);
  cardGesture?.cancel();
  generation++;
  deferredRoomUpdates.length = 0;
  window.clearTimeout(advanceTimer);
  TableFormat.cancelIntro();
  TableMotion.cancel();
  playingFrames = false;
  pendingJoker = null;
  document.body.dataset.screen = "lobby";
  hideTurnClock();
  $("game").hidden = true;
  $("restart").hidden = true;
  $("setup").hidden = false;
  TableCards.setDeck(TableOptions.deckId);
  updateTableSettings();
  updateContinueButton();
  TableMotion.openLobbyFan();
}
function updateContinueButton() {
  const solo = !!state && state.phase !== "end";
  const room = window.TableRoomUI?.resumeTarget?.(solo);
  const control = $("continue");
  control.hidden = !solo && !room;
  control.textContent = room ? "Вернуться за стол" : "Продолжить игру";
  control.title = room ? "Вернуться за стол «" + room.name + "»" : "Продолжить игру с ботами";
  $("setup").classList.toggle("has-save", !control.hidden);
}
function leaveTable() {
  cardGesture?.cancel();
  if (online) window.TableRoomUI.leave();
  else if (state && !state.online && state.phase !== "end") openDialog("solo-leave-dialog");
  else lobby();
}
function start() {
  const penalty = Number(document.querySelector('input[name="penalty"]:checked').value);
  const format = document.querySelector('input[name="format"]:checked').value;
  const difficulty = document.querySelector('input[name="difficulty"]:checked').value;
  state = JokerGame.create(penalty, undefined, format, [$("player-nick").value, null, null, null], difficulty, TableOptions.deckId);
  state.players[0].avatar = TableAvatars.selected;
  enterGame();
  runTimeline();
}
function menu() {
  const actions = $("actions"), dock = $("dock-actions"), decision = $("decision");
  if (actions.firstChild) actions.replaceChildren();
  if (dock.firstChild) dock.replaceChildren();
  setHidden(decision,true);
  if (decision.dataset.panel !== undefined) delete decision.dataset.panel;
  if (actions.dataset.call !== undefined) delete actions.dataset.call;
}
function choice(title, hint = "") {
  $("decision-title").textContent = title;
  $("decision-hint").textContent = hint;
  $("decision").hidden = false;
}
function scheduleAdvance() {
  window.clearTimeout(advanceTimer);
  if (!state || $("game").hidden || playingFrames) return;
  if (online) {
    if (online.room.server || !online.room.host || !onlineReady()) return;
  } else if (document.hidden || document.querySelector("dialog[open]")) return;
  const delay = state.phase === "lottery" ? TableMotion.lotteryPause
    : state.phase === "reveal" ? TableMotion.revealPause(state) : state.phase === "trick" ? 490 : 0;
  if (delay) advanceTimer = window.setTimeout(advance, TableMotion.gameDuration(delay));
}
function advance() {
  if (playingFrames || $("game").hidden || (online && (online.room.server || !online.room.host || !onlineReady()))) return;
  takeAction({type:"next"});
}
function onlineReady() {
  return online?.status === "ready" && !online.pending && !onlineRequest;
}
// Animate the player's visible move while waiting for the opponents.
// Neither the preview nor its release pose commits a change to the game.
function previewFrame(action) {
  if ((online && !online.room.server && online.room.host) || state.turn !== 0 || state.phase !== action.type ||
      document.hidden || deferredRoomUpdates.length) return null;
  const me = state.players[0];
  const frame = {type:action.type, seat:0, state:{...state}};
  if (action.type === "trump" && state.set === 2 && [0,1,2,3,null].includes(action.suit)) {
    frame.suit = frame.state.trump = action.suit;
    frame.state.phase = "reveal";
    frame.state.turn = null;
  } else if (action.type === "bid" && JokerGame.legalBids(state).includes(action.amount)) {
    frame.bid = action.amount;
    frame.state.players = [{...me, bid:action.amount}, ...state.players.slice(1)];
  } else if (action.type === "play") {
    const card = JokerGame.legalCards(state).find(c => c.id === action.cardId);
    if (!card) return null;
    const entry = {seat:0, card, mode:action.mode ?? null, suit:action.suit ?? null};
    frame.card = card;
    frame.state.trick = [...state.trick, entry];
    frame.state.players = [{...me, hand:me.hand.filter(c => c.id !== card.id)}, ...state.players.slice(1)];
  } else return null; // An early joker can resolve other seats or two tricks.
  return frame;
}
function samePreview(local, host) {
  if (!host || host.type !== local.type || host.seat !== 0 || host.automatic ||
      host.state.round !== local.state.round) return false;
  if (local.type === "bid") return local.bid === host.bid;
  if (local.type === "trump") return local.suit === host.suit;
  const sent = local.state.trick.at(-1);
  const played = host.state.trick.at(-1);
  return host.card?.id === sent.card.id && played?.seat === 0 &&
    played.mode === sent.mode && played.suit === sent.suit;
}
async function submitOnline(action, release) {
  if (!onlineReady()) return;
  const preview = previewFrame(action);
  const revision = online.room.gameRevision;
  // Keep the drop position local. The host renders its own room update,
  // whereas a guest animates immediately, before the reply arrives.
  const request = {release};
  onlineRequest = request;
  if (!preview) present();
  let message;
  try {
    const sent = TableRooms.act(action, revision);
    if (preview && onlineRequest === request && online?.status === "ready" &&
        online.room.gameRevision === revision && !playingFrames) {
      await animateTable([preview], null, sent, release);
    }
    await sent;
  }
  catch (error) { message = error.message || "Не удалось передать ход"; }
  finally {
    if (onlineRequest === request) {
      onlineRequest = null;
      if (online && !playingFrames) {
        present();
        if (message) say("Ход не принят", message);
      }
    }
  }
}
function applyLocal(action) {
  switch (action.type) {
    case "next": JokerGame.next(state); break;
    case "trump": JokerGame.chooseTrump(state, action.suit); break;
    case "bid": JokerGame.bid(state, action.amount); break;
    case "play": JokerGame.play(state, action.cardId, action.mode, action.suit); break;
    case "slam": JokerGame.slam(state, action.cardId, action.all); break;
  }
}

// The game engine can simulate many candidate hands per bot decision.
// A single warm worker owns only a copy of the active solo deal. The table
// remains authoritative and handles transitions, animation and persistence.
const botTurns = (() => {
  const script = document.currentScript?.src || location.href;
  let worker, ready = false, pending = null, serial = 0;
  function retire() {
    worker?.terminate();
    worker = null;
    ready = false;
  }
  function finish(data) {
    const job = pending;
    if (!job || (data && job.id !== data.id)) return;
    pending = null;
    clearTimeout(job.timer);
    if (job.game !== state || online || state.online) { job.resolve([]); return; }
    let frames;
    if (data?.state && Array.isArray(data.frames)) {
      // Only the scoring step can append a deal. That step always runs
      // locally, so the exact history stays here, including premium cuts.
      const history = state.history;
      for (const key of Object.keys(state)) if (!(key in data.state)) delete state[key];
      Object.assign(state, data.state, {history});
      frames = data.frames;
      for (const frame of frames) frame.state.history = history.slice();
    } else {
      retire();
      applyLocal(job.action);
      frames = JokerGame.takeTimeline(state);
    }
    storeGame();
    job.resolve(frames);
  }
  function prepare() {
    if (worker || state.difficulty === "novice" || typeof Worker !== "function") return;
    try {
      const current = new Worker(new URL("bot-turn.js?v=0.7.23", script));
      worker = current;
      current.onmessage = ({data}) => {
        if (worker !== current) return;
        if (data?.ready) ready = true;
        else finish(data);
      };
      current.onerror = current.onmessageerror = event => {
        if (worker !== current) return;
        event.preventDefault?.();
        retire();
        finish();
      };
    } catch { retire(); }
  }
  function run(action) {
    if (!ready || pending || state.online || state.difficulty === "novice") return null;
    // Keep cheap operations, all scoring, and joker claims synchronous.
    const needsBots = action.type === "play" ? state.trick.length < 3 :
      action.type === "next" ?
        (state.phase === "trick" && state.winner !== 0 && state.players[0].hand.length > 0) ||
        (state.phase === "reveal" && state.leader !== 0) ||
        (state.phase === "round" && state.round >= 11) :
      action.type === "bid";
    if (!needsBots) return null;
    const id = ++serial;
    // Planning reads only bid results from this set, never past tricks.
    // Avoid cloning the entire 20-deal score sheet twice on every turn.
    const history = state.history.filter(row => row.set === state.set)
      .map(({set,players}) => ({set,players}));
    return new Promise(resolve => {
      pending = {game:state, id, action, resolve, timer:setTimeout(() => {
        if (pending?.id === id) finish();
      }, 1200)};
      try { worker.postMessage({id, state:{...state, history}, action}); }
      catch { finish(); }
    });
  }
  // An accepted local move must survive an immediate exit. Complete it once
  // before the page is frozen and ignore late replies from the old worker.
  function close() { retire(); finish(); }
  return {prepare, run, close, get busy() { return !!pending; }};
})();

function takeAction(action, release = null) {
  if (playingFrames || $("game").hidden) return;
  clearTimeout(advanceTimer);
  pendingJoker = null;
  if (online) { submitOnline(action, release); return; }
  const collectSeat = state.phase === "trick" ? state.winner : null;
  const task = botTurns.run(action);
  if (task) {
    // Start the human card flight immediately, including its release pose.
    // The worker computes opponents' replies during that same flight.
    const preview = action.type === "play" ? previewFrame(action) : null;
    animateTable(preview ? [preview] : [], collectSeat, null, release, task);
    return;
  }
  applyLocal(action);
  runTimeline(collectSeat, release);
}
function runTimeline(collectSeat = null, release = null) {
  storeGame();
  return animateTable(JokerGame.takeTimeline(state), collectSeat, null, release);
}
async function animateTable(frames, collectSeat, submission = null, release = null, localTurn = null) {
  const turn = ++generation;
  const confirmed = submission?.then(() => true, () => {
    if (turn === generation) TableMotion.cancel();
    return false;
  });
  playingFrames = true;
  hideTurnClock();
  const guest = online && (online.room.server || !online.room.host);
  menu();
  try {
    if (localTurn && !frames.length) {
      frames = await localTurn;
      localTurn = null;
      if (turn !== generation) return;
    }
    if (frames[0]?.type === "lottery" && frames[0].state.lottery.length === 1) {
      paint({...frames[0].state, lottery:[], firstDealer:null, dealer:null, leader:null, chooser:null});
    }
    // Only a live opening deal has these frames. A saved table resumes without replaying the title.
    const opening = frames[0]?.state;
    if (!document.hidden && opening?.round % 4 === 0 && opening.phase === "dealing" && TableMotion.startsFreshDeck(frames)) {
      if (opening.set === 1) {
        say("Партия началась", TableFormat.dealerLine(opening));
      } else say("Начинается пулька", sets[opening.set - 1]);
      TableFormat.introduce(opening, () => {
        paint({...opening, players:opening.players.map(player => ({...player, hand:[]}))});
        if (turn===generation && opening.set>=4) prepareDealPrints(frames,turn);
      });
    }
    if (TableFormat.activeIntro) {
      await TableFormat.activeIntro;
      if (turn !== generation) return;
    }
    // The animation sees the announced joker immediately. The rules still see
    // the true leader's suit and resolve all cards in clockwise order.
    const visibleFrame = event => event.state.earlyHigh
      ? {...event, state:onFelt(event.state)} : event;
    const paintFrame = event => {
      if (turn !== generation) return;
      paint(event.state, event);
      window.TableReactions?.observe(event);
      if ((event.type === "play" || event.type === "trick") && !event.state.finishHigh) offerSlam(event.state);
      if (event.type === "bidThinking") {
        say("Обдумывает заказ", event.state.players[event.seat].name);
      } else if (event.type === "trump" && event.state.set === 2 && event.seat != null) {
        say(event.suit === null ? "Без козыря" : "Козырь · " + namedSuit(event.suit),
          (event.automatic ? "Автоход · " : "") + event.state.players[event.seat].name);
      } else if (event.type === "sweep") {
        say(sweepResult(event.state), "Сверху оба");
      } else if (event.type === "lottery" && event.seat == null) {
        say("Первая карта — столу", "Сдаёт тот, кто первым получит туза");
      } else if (event.type === "play" && event.card.suit === -1) {
        const trick = event.state.trick;
        const entry = trick.find(play => play.seat === event.seat);
        const call = jokerDeclaration(entry, entry === trick[0], event.state.trump);
        say(event.state.players[event.seat].name + " · Джокер", (event.automatic ? "Автоход · " : "") + call.mode + " · " + call.instruction);
      } else {
        if (event.automatic) say("Автоход · Новичок",event.state.players[event.seat].name);
        else say(phases[event.type], event.type === "play" || event.type === "bid" ? event.state.players[event.seat].name : "");
      }
    };
    await TableMotion.run(frames.map(visibleFrame), paintFrame, {collectSeat, holdOpenTrump:guest, release, stageLottery});
    if (localTurn) {
      const result = await localTurn;
      if (turn !== generation) return;
      const replies = samePreview(frames[0],result[0]) ? result.slice(1) : result;
      if (replies.length) await TableMotion.run(replies.map(visibleFrame), paintFrame);
    }
    if (confirmed) {
      // Keep the card on the felt even if the flight finishes before the
      // response. The host sends its state before acknowledging the command.
      const accepted = await confirmed;
      if (turn !== generation) return;
      const revision = online.room.gameRevision;
      const i = deferredRoomUpdates.findIndex(u => u.room.gameRevision !== revision);
      if (i !== -1) {
        const next = deferredRoomUpdates[i];
        if (accepted && next.room.gameRevision === revision + 1 && samePreview(frames[0], next.events?.[0])) {
          // Consume exactly our own animation, keeping all replies, scoring
          // events and subsequent turns in their original order.
          deferredRoomUpdates[i] = {...next, events:next.events.slice(1)};
        } else paint(state); // Restore the hand before an authoritative auto-play.
      }
    }
  } finally {
    if (turn === generation) {
      playingFrames = false;
      if (deferredRoomUpdates.length) {
        // A faster device may already have bid or played. Finish each visible
        // batch before starting the next one or enabling the local controls.
        while (!playingFrames && deferredRoomUpdates.length) receiveOnline(deferredRoomUpdates.shift());
      } else present();
    }
  }
}
function onFelt(view) {
  const early = view.earlyHigh;
  if (!early || view.trick.some(e => e.seat === early.seat)) return view;
  const players = view.players.slice();
  const player = players[early.seat];
  const hand = player.hand.slice();
  const i = hand.findIndex(c => c?.id === early.card.id);
  hand.splice(Math.max(i,0), 1); // a projected opponent has only face-down cards
  players[early.seat] = {...player, hand};
  return {...view, players, trick:[...view.trick, early]};
}

function slamJoker(card, all) {
  if (botTurns.busy || !state || $("game").hidden || (online && !onlineReady()) || deferredRoomUpdates.length ||
      !JokerGame.slamSize(state) || !state.players[0].hand.some(c => c.id === card.id)) return;
  if (playingFrames) {
    // Local bots may have already decided their plays. Skip only their visual
    // delay, leaving the committed cards and their order intact.
    stopTableAnimations();
    paint(state);
  }
  takeAction({type:"slam", cardId:card.id, all});
}
function offerSlam(view) {
  const size = JokerGame.slamSize(state);
  if (botTurns.busy || !size || pendingJoker || (online && !onlineReady()) || deferredRoomUpdates.length ||
      view.round !== state.round || view.players[0].hand.length !== size ||
      !["play", "trick"].includes(view.phase)) return;
  const dock = $("dock-actions");
  if (dock.querySelector(".slam-action")) return;
  const card = state.players[0].hand[0];
  const control = button(dock, size === 2 ? "Сверху оба" : "Сверху",
    () => slamJoker(card, size === 2), "slam-action");
  control.title = size === 2 ? "Сыграть обоих джокеров сверху" : "Сразу положить джокера сверху";
}
function sweepResult(view) {
  return view.sweep.seat === 0 ? "Вы забираете обе взятки" : view.players[view.sweep.seat].name + " забирает обе взятки";
}
function choose(card, release = null) {
  if (playingFrames || (online && !onlineReady()) || state.phase !== "play") return;
  const quick = card.suit === -1 && JokerGame.slamSize(state) && state.players[0].hand.some(c => c.id === card.id);
  if (!quick && (state.turn !== 0 || !JokerGame.legalCards(state).some(c => c.id === card.id))) return;
  if (card.suit === -1) {
    pendingJoker = card;
    present();
  } else takeAction({type:"play", cardId:card.id}, release);
}

// The guest receives fresh projections on every play. Keep the actual button
// under the finger across those paints, never a command to play on a later turn.
let cardGesture;
// Read the table once after layout, never on every pointer or touch event.
// A held card keeps its original hit area until the gesture ends.
let handMetrics = null, metricsFrame = null, handObserver = null;
function measureHand(card) {
  const height = card.getBoundingClientRect().height;
  return {table:$("seats").getBoundingClientRect(), handTop:$("hand").getBoundingClientRect().top,
    lift:Math.max(12, Math.min(24, height * .20))};
}
function resetHandMetrics() {
  cancelTableFrame(metricsFrame);
  handObserver?.disconnect();
  metricsFrame = handObserver = handMetrics = null;
}
function cacheHandMetrics() {
  const card = $("hand").firstElementChild;
  if (!card || $("game").hidden) return;
  const bounds = measureHand(card);
  if (bounds.table.right > bounds.table.left) handMetrics = bounds;
}
function refreshHandMetrics() {
  if (metricsFrame != null || $("game").hidden) return;
  metricsFrame = measureTableFrame(() => {
    metricsFrame = null;
    cacheHandMetrics();
  });
}
function watchHandMetrics() {
  if (!handObserver && typeof ResizeObserver === "function") {
    handObserver = new ResizeObserver(cacheHandMetrics);
    handObserver.observe($("hand"));
    handObserver.observe($("seats"));
  }
  // Observing a rendered element schedules its initial measurement. Early
  // pointerdown still measures on demand before that notification arrives.
  if (!handObserver) refreshHandMetrics();
}
window.addEventListener("resize", refreshHandMetrics, {passive:true});
window.addEventListener("scroll", refreshHandMetrics, {passive:true});
function turnHasReachedFelt() {
  if (!playingFrames) return true;
  // The engine can already be three bot moves ahead of the visible table.
  // Only the flight of the final visible card (or our own pickup) can end
  // early. Never queue a release for a turn that has not reached us yet.
  if (!displayedState || displayedState.round !== state.round) return false;
  if (!state.trick.length) return displayedState === state ||
    (displayedState.phase === "trick" && displayedState.winner === 0);
  if (displayedState === state || displayedState.phase !== "play") return false;
  const shown = onFelt(displayedState).trick, committed = onFelt(state).trick;
  return shown.length === committed.length && shown.every((entry, i) =>
    entry.seat === committed[i].seat && entry.card.id === committed[i].card.id);
}
function canDropCard(card) {
  return !botTurns.busy && !deferredRoomUpdates.length && (!online || onlineReady()) &&
    !pendingJoker && !document.hidden && !$("game").hidden && !document.querySelector("dialog[open]") &&
    state.phase === "play" && state.turn === 0 && turnHasReachedFelt() &&
    JokerGame.legalCards(state).some(c => c.id === card.id);
}
// Modern browsers already keep the whole table out of native scrolling
// via touch-action:none. Let them deliver moves without a blocking ack.
// Touch-only WebViews still need the cancelable fallback.
const passiveCardMove = typeof window.PointerEvent==="function" && !!window.CSS?.supports?.("touch-action","none");
function bindCard(node, card) {
  let drag = null;
  let returning, suppressClick = false, touchTap = false;
  // Each moving axis owns one paused track. A straight lift can stay
  // vertical until the finger actually moves sideways. Keep the authored
  // lift, tilt and shadows on the card itself.
  const axisLimit = 8192;
  function disposeAxes() {
    try { drag.glide?.cancel(); } catch { /* detached view */ }
    drag.glide = null;
    for (const a of drag.axes || []) {
      try { a?.cancel(); } catch { /* detached view */ }
    }
    drag.axes = null;
  }
  function seekAxis(index, offset) {
    let track = drag.axes[index];
    if (!track) {
      if (!offset) return;
      const axis = index ? "Y" : "X";
      const keys = [-axisLimit,axisLimit].map(n=>({transform:"translate"+axis+"("+n+"px)"}));
      track = drag.axes[index] = node.animate(keys,{fill:"both",duration:axisLimit*2,composite:"add",easing:"linear"});
      if (track.effect?.composite !== "add") throw Error("Additive transforms unavailable");
      track.pause();
    }
    track.currentTime = axisLimit + offset;
  }
  function dragPose(x = drag.drawnX, y = drag.drawnY) {
    return "translate3d(" + x + "px," + y + "px,0) " + drag.transform;
  }
  // Keep the immediate grip on a fast screen. When a run of touch
  // samples arrives too slowly, interpolate only the last few pixels
  // toward the known contact. Never extrapolate past the finger.
  function followTouch(fromX, fromY) {
    const now = performance.now();
    const gap = now - (drag.lastDraw ?? now);
    drag.lastDraw = now;
    // A short moving average keeps one missed frame from constantly
    // switching tracks. A pause starts a new stroke at full speed.
    drag.interval = drag.interval == null || gap >= 180 ? 16 : .6 * drag.interval + .4 * gap;
    // A single missed refresh on a 90/120 Hz display should not turn
    // an otherwise direct drag into a series of eased movements.
    const threshold = window.TableFrames?.highRefresh ? 36 : 23;
    if (drag.interval < (drag.glide ? 17 : threshold)) {
      if (drag.glide) {
        drag.glide.cancel();
        drag.glide = null;
        // The prior pose replaced both axes, even if only one changed.
        seekAxis(0,drag.drawnX);
        seekAxis(1,drag.drawnY);
        return true;
      }
      return false;
    }
    if (!drag.glide) {
      disposeAxes();
      drag.axes = [];
    }
    const x = fromX - drag.drawnX, y = fromY - drag.drawnY;
    const fraction = Math.min(.75,4 / Math.hypot(x,y));
    const start = dragPose(drag.drawnX + fraction*x, drag.drawnY + fraction*y);
    drag.glide?.cancel();
    drag.glide = node.animate([{transform:start},{transform:dragPose()}],
      {duration:36, fill:"both", easing:"linear"});
    return true;
  }
  // A still finger can inspect an overlapping card without playing it.
  // The gesture never changes its target, even if another card slides under it.
  const inspectionMs = 220;
  function armInspection() {
    const press = drag;
    if (press.waiting || press.moved || press.inspectAt != null || playingFrames ||
        state.turn !== 0 || state.players[0].hand.length < 7 ||
        !window.matchMedia?.("(orientation: portrait) and (max-width: 400px)").matches) return;
    press.revision = online?.room.gameRevision;
    press.inspectAt = performance.now() + inspectionMs;
    press.holdTimer = setTimeout(() => {
      if (drag !== press || press.moved) return;
      if (!node.isConnected || !press.sameHand(state) || !canDropCard(card) ||
          press.revision !== online?.room.gameRevision) { cancel(); return; }
      press.inspecting = true;
      node.classList.add("dragging", "inspecting");
    }, inspectionMs);
  }
  node.onclick = event => {
    if (node.classList.contains("available") && !drag?.inspecting &&
        (!suppressClick || (event.detail === 0 && event.pointerType !== "touch"))) {
      // WebKit may label the click following touchend as a mouse click.
      // The button owns this contact until its click or the next press.
      const tap = event.isTrusted && event.detail > 0 && (touchTap ||
        event.pointerType === "touch" || event.sourceCapabilities?.firesTouchEvents);
      touchTap = false;
      choose(card,tap ? {id:card.id, tapped:true} : null);
    }
  };
  function reset(cancelled) {
    if (!drag) return;
    clearTimeout(drag.holdTimer);
    cancelTableFrame(drag.frame);
    // On cancellation return from the visible pose, even halfway through a step.
    const pose = cancelled && drag.glide && node.isConnected ? getComputedStyle(node).transform :
      drag.axes ? dragPose() : node.style.transform;
    disposeAxes();
    suppressClick = cancelled || drag.moved || drag.waiting;
    if (cancelled && drag.moved && node.isConnected && !TableMotionPrefs.reduced() && typeof node.animate === "function") {
      try {
        returning = node.animate([{transform:pose},{transform:drag.transform || "none"}],
          {duration:170,easing:"ease-out"});
      } catch { returning = null; } // Cleanup also runs on partial Web Animations implementations.
    }
    const {moved,waiting,aiming,inspecting} = drag;
    drag = null;
    cardGesture = null;
    if (moved || waiting || inspecting) node.classList.remove("dragging");
    if (inspecting) node.classList.remove("inspecting");
    if (moved) node.style.removeProperty("transform");
    const disabled = !node.classList.contains("available") && !node.classList.contains("preparable");
    if (node.disabled !== disabled) node.disabled = disabled;
    if (aiming) $("game").classList.remove("aiming");
    window.removeEventListener("pointermove", movePointer, true);
    window.removeEventListener("pointerup", endPointer, true);
    window.removeEventListener("pointercancel", cancelPointer, true);
    window.removeEventListener("blur", cancel);
    window.removeEventListener("orientationchange", cancel);
    document.removeEventListener("visibilitychange", cancel);
    document.removeEventListener("touchstart", checkContacts, true);
  }
  function cancel() { reset(true); }
  function checkContacts(event) {
    if (event.touches.length > 1) cancel();
  }
  function begin(id, point, touch, event = point) {
    cardGesture?.cancel();
    returning?.cancel();
    suppressClick = touchTap = false;
    const round = displayedState.round;
    const ids = new Set(onFelt(displayedState).players[0].hand.map(c => c.id));
    function sameHand(view) {
      if (!view || view.round !== round || !["play", "trick"].includes(view.phase)) return false;
      const hand = onFelt(view).players[0].hand;
      return hand.length === ids.size && hand.every(c => ids.has(c.id));
    }
    if (!sameHand(state) || pendingJoker || (online && !onlineReady()) || document.querySelector("dialog[open]")) return false;
    cardGesture = drag = {id, touch, node, cancel, sameHand, aim,
      pressedAt:event.isTrusted ? event.timeStamp : null,
      x:point.clientX, y:point.clientY, moved:false, waiting:!node.classList.contains("available"),
      transform:"translateY(" + node.style.getPropertyValue("--drop") + ")",
      bounds:handMetrics};
    if (drag.waiting) node.classList.add("dragging");
    else if (touch || point.pointerType === "touch") armInspection();
    window.addEventListener("blur", cancel);
    window.addEventListener("orientationchange", cancel);
    document.addEventListener("visibilitychange", cancel);
    document.addEventListener("touchstart", checkContacts, {capture:true, passive:true});
    return true;
  }
  // A short deliberate lift works even when gripping the bottom of a card.
  // After taking it clear of the fan, crossing back into the fan cancels it
  // regardless of where on the original card the finger started.
  function onTable({clientX:x, clientY:y}) {
    if (!drag.bounds) drag.bounds = handMetrics;
    if (!drag.bounds) return false;
    const {table:{left,right,top}, handTop,lift} = drag.bounds;
    if (drag.inspecting && y > drag.y - 24) return false;
    if (y < handTop) drag.clearedHand = true;
    if (x < left || x > right || y < top || y > drag.y - 8) return false;
    return drag.clearedHand ? y < handTop : y <= drag.y - lift;
  }
  function aim() {
    if (!drag) return;
    const aiming = !!drag.overTable && canDropCard(card);
    if (aiming === drag.aiming) return;
    drag.aiming = aiming;
    $("game").classList.toggle("aiming", aiming);
  }
  function drawDrag() {
    if (!drag) return;
    drag.frame = null;
    const moveX = drag.dx !== drag.drawnX, moveY = drag.dy !== drag.drawnY;
    if (!moveX && !moveY) return;
    const fromX = drag.drawnX, fromY = drag.drawnY;
    drag.drawnX = drag.dx;
    drag.drawnY = drag.dy;
    if (drag.axes) {
      if (Math.abs(drag.dx) < axisLimit && Math.abs(drag.dy) < axisLimit) {
        try {
          if (drag.touch && followTouch(fromX,fromY)) return;
          if (moveX) seekAxis(0,drag.dx);
          if (moveY) seekAxis(1,drag.dy);
          return;
        } catch { /* Keep the exact position via the inline style below. */ }
      }
      disposeAxes();
    }
    node.style.setProperty("transform", dragPose(), "important");
  }
  function move(point, final = false) {
    const dx = point.clientX - drag.x, dy = point.clientY - drag.y;
    if (!final && dx === drag.dx && dy === drag.dy) return;
    const first = !drag.moved;
    if (first) {
      if (dx*dx + dy*dy < (drag.inspecting ? 144 : 64)) return;
      clearTimeout(drag.holdTimer);
      drag.moved = true;
      if (!drag.waiting) node.classList.add("dragging");
      if (window.CSS?.supports?.("animation-composition","add") &&
          typeof node.animate === "function" && TableMotion.canSeek?.() &&
          node.style.getPropertyPriority("transform")!=="important") drag.axes = [];
    }
    // Track every crossing back into the fan even on high-rate touchscreens.
    // Recheck legality on a crossing, a table repaint, and always on release.
    const over = onTable(point);
    if (over !== drag.overTable) {
      drag.overTable = over;
      aim();
    }
    drag.dx = dx;
    drag.dy = dy;
    // On release the flight consumes the difference from the last drawn
    // transform. Avoid forcing a synchronous layout just before releasePose.
    if (first) drawDrag();
    else if (!final && drag.frame == null) drag.frame = requestTableFrame(drawDrag);
  }
  function finish(point, event) {
    // Synchronous audio unlock can delay touchend by more than a hold.
    // Compare the input timestamps from one event stream. On old WebViews
    // without usable timestamps keep the conservative timer deadline.
    if (drag.inspectAt != null) {
      const held = drag.pressedAt > 0 && event.isTrusted && event.timeStamp >= drag.pressedAt
        ? event.timeStamp - drag.pressedAt >= inspectionMs
        : performance.now() >= drag.inspectAt;
      if (drag.revision !== online?.room.gameRevision || (!drag.moved && !drag.inspecting && held)) {
        if (event.cancelable) event.preventDefault();
        cancel();
        return;
      }
    }
    // The first drop after a page restore may precede the first layout callback.
    if (!drag.bounds && !handMetrics && (drag.moved ||
        (point.clientX-drag.x)**2 + (point.clientY-drag.y)**2 >= 64)) {
      try { drag.bounds = measureHand(node); }
      catch { cancel(); return; }
    }
    move(point,true);
    // Let ordinary taps (including the early Joker menu) use the native click.
    if (!drag.moved && !drag.waiting) {
      touchTap = drag.touch && !drag.inspecting;
      if (drag.inspecting && event.cancelable) event.preventDefault();
      reset(!!drag.inspecting);
      return;
    }
    if (event.cancelable) event.preventDefault();
    if (!node.isConnected || (drag.moved && !drag.overTable) || !drag.sameHand(state) || !canDropCard(card)) {
      cancel();
      return;
    }
    // Measure the card itself, including the off-centre grip and CSS lift,
    // before cancelling any preceding flight or clearing the drag transform.
    let release = null;
    try {
      if (drag.moved && card.suit !== -1) {
        // Resolve the grip to the last delivered point and add any final
        // movement before the hand is replaced. No frame is drawn between.
        drag.glide?.finish();
        release = TableMotion.releasePose(node,drag.dx-drag.drawnX,drag.dy-drag.drawnY);
      }
    } catch {
      // An unavailable pose must never lock a legal move or submit it twice.
    } finally { reset(false); }
    if (playingFrames) stopTableAnimations(false, false, state);
    choose(card, release);
  }
  function movePointer(event) {
    if (event.pointerId === drag?.id) move(event);
  }
  function endPointer(event) {
    if (event.pointerId === drag?.id) finish(event, event);
  }
  function cancelPointer(event) {
    if (event.pointerId === drag?.id) cancel();
  }
  node.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0 || node.disabled) return;
    if (!begin(event.pointerId, event, false)) return;
    if (event.pointerType !== "touch" && node.setPointerCapture && event.isTrusted) {
      try { node.setPointerCapture(event.pointerId); } catch {} // Window listeners still own the gesture.
    }
    window.addEventListener("pointermove", movePointer, true);
    window.addEventListener("pointerup", endPointer, true);
    window.addEventListener("pointercancel", cancelPointer, true);
  };
  // WebKit can lose pointer capture during a drag. A touch keeps its original
  // target even outside the button, so follow that contact instead.
  node.addEventListener("touchstart", event => {
    if (event.touches.length !== 1) { cardGesture?.cancel(); return; }
    if (node.disabled) return;
    const touch = event.changedTouches[0];
    // Browsers producing both event streams start with pointerdown.
    if (drag && !drag.touch) {
      drag.touch = true;
      drag.id = touch.identifier;
      drag.pressedAt = event.isTrusted ? event.timeStamp : null;
      armInspection();
      window.removeEventListener("pointermove", movePointer, true);
      window.removeEventListener("pointerup", endPointer, true);
      window.removeEventListener("pointercancel", cancelPointer, true);
      return;
    }
    begin(touch.identifier, touch, true, event);
  }, {passive:true});
  function contact(event) {
    if (!drag?.touch) return;
    const touches = event.changedTouches;
    for (let i=0; i<touches.length; i++) if (touches[i].identifier === drag.id) return touches[i];
  }
  node.addEventListener("touchmove", event => {
    const point = contact(event);
    if (!point) return;
    if (event.touches.length > 1) { cancel(); return; }
    move(point);
    if (!passiveCardMove && drag.moved && event.cancelable) event.preventDefault();
  }, {passive:passiveCardMove});
  node.addEventListener("touchend", event => {
    const point = contact(event);
    if (point) finish(point, event);
  }, {passive:false});
  node.addEventListener("touchcancel", cancel);
}
function jokerChoices() {
  const card = pendingJoker;
  const actions = $("actions");
  $("decision").dataset.panel = "joker";
  actions.dataset.kind = "joker";
  const size = JokerGame.slamSize(state);
  if (state.turn !== 0) {
    actions.dataset.call = "early";
    choice("Ход вне очереди", "Можно сыграть сразу или дождаться хода.");
    button(actions, "Сверху", () => slamJoker(card, false), "option").dataset.jokerMode = "high";
  } else if (state.trick.length) {
    actions.dataset.call = "reply";
    choice("Ответ джокером", "Масть хода сохраняется");
    for (const [mode, title] of Object.entries(jokerModes)) {
      const option = button(actions, title, () => size && mode === "high"
        ? slamJoker(card, false) : takeAction({type:"play", cardId:card.id, mode}), "option");
      option.dataset.jokerMode = mode;
      option.title = "Сыграть джокером " + title.toLowerCase();
    }
  } else {
    actions.dataset.call = "lead";
    choice("Ход джокером");
    if (size === 1) {
      button(actions, "Сверху", () => slamJoker(card, false), "option").dataset.jokerMode = "high";
    }
    for (const [mode, title] of Object.entries(jokerModes)) {
      const row = make("div","suit-row");
      row.dataset.jokerMode = mode;
      const label = make("span","joker-label",title);
      label.append(make("small","",mode === "high" ? "Хочу старшую" : "Масть берёт"));
      row.append(label);
      signs.forEach((_, suit) => {
        const call = jokerDeclaration({mode,suit}, true, state.trump);
        suitChoice(row, suit, () => takeAction({type:"play", cardId:card.id, mode, suit}),
          title + " · " + call.instruction, state.trump);
      });
      actions.append(row);
    }
  }
  if (size === 2) {
    button(actions, "Сверху оба", () => slamJoker(card,true), "option slam-both").dataset.jokerMode = "high";
  }
  button(actions,"Вернуться к картам",() => { pendingJoker = null; present(); },"undo");
}
function prompts() {
  menu();
  const actions = $("actions");
  if (actions.dataset.kind !== state.phase) actions.dataset.kind = state.phase;
  const dock = $("dock-actions");
  const canAdvance = !online || (!online.room.server && online.room.host);
  if (online && !onlineReady()) {
    if (online.status === "ready") say("Передаём ход");
    else if (online.status === "reconnecting" || online.status === "connecting") {
      say("Восстанавливаем связь…", online.error || "Возвращаемся за стол. Место за вами.");
    } else say("Связь со столом прервана", online.error || "Ждём восстановления соединения");
  } else if (pendingJoker && state.turn !== 0) {
    say("Досрочный ход", "Джокер сверху");
    jokerChoices();
  } else if (online && ["bid","trump","play"].includes(state.phase) && state.turn !== 0) {
    const player = state.players[state.turn];
    const verbs = {bid:"Заказывает взятки", trump:"Выбирает козырь", play:"Ходит"};
    const absoluteSeat = (online.room.seat + state.turn) % 4;
    const absent = online.room.seats[absoluteSeat]?.online === false;
    say(absent ? "Ходит бот" : verbs[state.phase], player?.name || "");
    if (absent && online.room.host && !online.room.server) {
      button(dock, "Заменить ботом", async () => {
        if (!window.confirm("Заменить игрока «" + player.name + "» ботом до конца партии?")) return;
        try { await TableRooms.releaseOffline(absoluteSeat); }
        catch (error) { say("Замена не выполнена", error.message); }
      });
    }
  } else if (pendingJoker) {
    if (state.trick.length) say(...playPrompt(state));
    else say("Ваш ход", JokerGame.slamSize(state) ? "Можно сыграть сразу" : "Объявите масть джокера");
    jokerChoices();
  } else if (state.phase === "lottery") {
    say(state.dealer === 0 ? "Первый туз у вас" : "Первый туз — " + state.players[state.dealer].name, "Определён сдающий");
    if (canAdvance) button(dock,"К раздаче",advance);
  } else if (state.phase === "reveal") {
    say(state.trump === null ? "Без козыря" : "Козырь — " + suits[state.trump], "Досдаём ещё по шесть карт");
    if (canAdvance) button(dock,"Досдать",advance);
  } else if (state.phase === "trump") {
    say("Ваш выбор", "Выберите масть или играйте без козыря");
    $("decision").dataset.panel = "trump";
    choice("Выберите козырь");
    signs.forEach((_, suit) => suitChoice(actions, suit, () => takeAction({type:"trump", suit})));
    if (state.set === 2) button(actions, "Без козыря", () => takeAction({type:"trump", suit:null}), "no-trump");
  } else if (state.phase === "bid") {
    const legal = JokerGame.legalBids(state);
    const forbidden = Array.from({length:state.count + 1}, (_,i) => i).find(i => !legal.includes(i));
    say("Ваш заказ", "Посмотрите карты в руке");
    $("decision").dataset.panel = "bid";
    choice("", state.players[0].name + ", сделайте заказ");
    $("decision-title").append($("bid-script").content.cloneNode(true));
    if (forbidden !== undefined) {
      $("decision-hint").append(" ", make("span","bid-except","(кроме " + (forbidden || "паса") + ")"));
    }
    for (let i = 0; i <= state.count; i++) {
      const b = button(actions,"",() => takeAction({type:"bid", amount:i}),"bid-option");
      b.dataset.bid = i;
      GameScoreSheet.ink(b, i || "—", i);
      b.disabled = !legal.includes(i);
      b.setAttribute("aria-label", (i ? "Заказ " + i : "Пас") + (b.disabled ? " недоступен" : ""));
      if (b.disabled) b.append($("bid-forbidden").content.cloneNode(true));
    }
  } else if (state.phase === "play") {
    say(...playPrompt(state));
  } else if (state.phase === "trick") {
    say(state.sweep ? sweepResult(state) : state.winner === 0 ? "Вы забираете взятку" : state.players[state.winner].name + " забирает взятку");
    if (canAdvance && !JokerGame.slamSize(state)) button(dock,state.players[0].hand.length ? "Дальше" : "Посчитать очки",advance);
  } else if (state.phase === "round") {
    const pairs = state.format === "pairs";
    const p = pairs ? TableFormat.teamResults(state)[0] : state.players[0];
    const next = state.round % 4 === 3 ? "Следующая пулька" : "Следующая раздача";
    const automatic = online?.room.nextDealAt != null;
    say(automatic ? next : "Раздача завершена", automatic || canAdvance
      ? "Взято " + p.won + " из " + p.bid + " заказанных" : "Ждём ведущего");
    const premium = state.history.at(-1)?.premium;
    const withBonus = premium?.bonus > 0 && (pairs ? premium.winner % 2 === 0 : premium.winner === 0);
    const earned = pairs ? p.name + " · очки за сдачу" : "Ваши очки за сдачу";
    choice("Итоги раздачи", withBonus ? earned + " с премией" : earned);
    actions.append(make("b","score-delta",scoreText(p.delta)));
    if (canAdvance && !automatic) button(actions,next,advance,"gold-button");
  } else if (state.phase === "end") {
    const host = online?.room.host;
    const connected = host && online.room.seats.slice(1).some(member => member?.online);
    say("Партия завершена", !online ? "" : !host ? "Новую партию запускает ведущий"
      : connected ? "Места и пары сохранятся" : "Ждём возвращения друзей");
    if (state.format === "pairs") {
      const teams = TableFormat.teamResults(state);
      choice(TableFormat.resultTitle(teams), teams.map(team => team.name + " · " + scoreText(team.points) + " очк.").join("  /  "));
    } else {
      const best = Math.max(...state.players.map(p => p.points));
      const leaders = state.players.filter(player => player.points === best);
      choice(leaders.length > 1 ? "Ничья" : leaders[0] === state.players[0] ? "Вы победили" : "Победитель — " + leaders[0].name, leaders.map(player => player.name).join(", ") + " · " + best + " очков");
    }
    if (host) {
      const revision = online.room.gameRevision;
      const again = button(actions,"Сыграть ещё раз",async () => {
        if (playingFrames || !onlineReady() || state.phase !== "end" || online.room.gameRevision !== revision) return;
        again.disabled = true;
        try { await TableRooms.rematch(revision); }
        catch (error) {
          if (online?.room.gameRevision === revision) {
            again.disabled = false;
            say("Не удалось начать партию",error.message);
          }
        }
      },"gold-button");
      again.id = "rematch";
      again.insertAdjacentHTML("afterbegin",'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10a8.25 8.25 0 1 1 1.6 7M4 4v6h6"/></svg>');
      again.disabled = !connected;
    }
    button(actions,"Лист счёта",() => openDialog("sheet"),"option");
    button(actions,online ? host && !online.room.server ? "Закрыть стол" : "Выйти" : "В лобби",leaveTable,online ? "option" : "gold-button");
  }
  offerSlam(state);
}
function setupSeats() {
  state.players.forEach((_, i) => {
    const seat = make("div","seat");
    seat.dataset.seat = i;
    seat.dataset.player = i;
    const profile = make("div","identity");
    profile.dataset.team = i % 2;
    const avatar = make("div","avatar");
    const crop = make("span","portrait-crop");
    const img = make("img"); img.alt = ""; crop.append(img); avatar.append(crop);
    avatar.append($("turn-light").content.cloneNode(true));
    const arc = avatar.querySelector(".turn-arc");
    const offline = make("span","offline-label","Офлайн");
    offline.title = "До возвращения игрока за него ходит бот";
    offline.hidden = true;
    avatar.append(offline);
    const action = button(avatar, "", null, "portrait-action");
    action.hidden = true;
    action.setAttribute("aria-haspopup", "dialog");
    action.setAttribute("aria-controls", "reactions-menu");
    action.setAttribute("aria-expanded", "false");
    // The crown and portrait are sibling buttons, with different actions.
    const premium = button(avatar, "", i === 0 ? () => openDialog("sheet") : null, "premium-crown");
    premium.hidden = true;
    if (i === 0) premium.setAttribute("aria-haspopup", "dialog");
    const plaque = make("div","plaque");
    const stat = make("small");
    const nameLabel = make("strong");
    plaque.append(nameLabel,stat);
    profile.append(avatar,plaque);
    const dealer = make("span","dealer-chip","D");
    dealer.title = "Сдающий"; dealer.setAttribute("aria-label","Сдающий");
    profile.append(dealer);
    const hiddenHand = make("div","back-fan");
    if (i !== 0) hiddenHand.setAttribute("data-hand-source","");
    hiddenHand.setAttribute("aria-hidden","true");
    if (i !== 0) for (let j = 0; j < 5; j++) hiddenHand.append(TableCards.back());
    if (i !== 0) profile.append(hiddenHand);
    const slot = make("div","slot");
    const bubble = make("span","bubble");
    const call = make("span","joker-call");
    const modeLabel = make("b");
    const suitLabel = make("span");
    call.hidden = true;
    call.append(modeLabel,suitLabel);
    profile.append(call);
    seat.append(profile,slot,bubble);
    $("seats").append(seat);
    seatViews.push({seat,profile,arc,offline,nameLabel,stat,slot,bubble,dealer,premium,hiddenHand,call,modeLabel,suitLabel});
  });
}
function showCard(slot, card, faceDown = false) {
  const current = slot.firstElementChild;
  if (!card) {
    if (current) slot.replaceChildren();
    return;
  }
  if (slot.childElementCount === 1 && current?.dataset.cardId === card.id && !current.classList.contains("lottery-card") &&
      current.classList.contains("card-back") === faceDown) return;
  const next = faceDown ? TableCards.back() : face(card);
  if (faceDown) {
    next.dataset.cardId = card.id;
    next.setAttribute("aria-label", cardLabel(card) + " рубашкой вверх");
  }
  slot.replaceChildren(next);
}
function showSweep(slot, cards) {
  if (slot.childElementCount === 2 && cards.every((c,i) => slot.children[i].dataset.cardId === c.id)) return;
  slot.replaceChildren(...cards.map(card => face(card)));
}
// A complete opening is already known locally. Lay out its printed cards
// once in the same slots used by live paints. The motion timeline keeps
// future faces invisible. An interrupted opening discards its unused tail.
const pendingDraws = new WeakSet();
function stageLottery(events) {
  const table=$("lottery-table");
  const piles=events.map(({seat})=>seat==null ? table : seatViews[seat]?.slot);
  if (piles.some(slot=>!slot || slot.childElementCount || !slot.classList.contains("lottery-pile"))) return;
  const nodes=[];
  function discard() {
    for (const node of nodes) if (pendingDraws.delete(node)) node.remove();
  }
  try {
    for (const [i,event] of events.entries()) {
      const slot=piles[i];
      const position=event.seat==null ? 0 : Number(seatViews[event.seat].seat.dataset.seat);
      const node=lotteryPrint(event.card,i,slot.childElementCount,position);
      nodes.push(node);
      pendingDraws.add(node);
      slot.append(node);
    }
    return {nodes,discard,commit(i){pendingDraws.delete(nodes[i]);}};
  } catch { discard(); }
}
function lotteryPrint(card,order,depth,tablePosition) {
  const dealt=face(card);
  dealt.classList.add("lottery-card");
  dealt.style.zIndex=String(order+1);
  dealt.style.setProperty("--pile-depth",depth);
  dealt.style.setProperty("--pile-angle",TableMotion.landingAngle(card,tablePosition)+"deg");
  return dealt;
}
function showLotteryPile(slot, draws, player, tablePosition) {
  let depth = 0;
  draws.forEach(({seat, card}, order) => {
    if (seat !== player) return;
    const previous = slot.children[depth];
    if (previous?.dataset.cardId !== card.id || previous.style.zIndex !== String(order + 1) ||
        !previous.classList.contains("lottery-card")) {
      const dealt = lotteryPrint(card,order,depth,tablePosition);
      if (previous) previous.replaceWith(dealt);
      else slot.append(dealt);
    }
    depth++;
  });
  while (slot.childElementCount > depth && !pendingDraws.has(slot.lastElementChild)) slot.lastElementChild.remove();
}
function paintOrders(view) {
  const completed = view.history.filter(deal => deal.set === view.set);
  const remaining = view.count - view.players.reduce((sum, p) => sum + p.won, 0);
  view.players.forEach((player, seat) => {
    const marker = seatViews[seat].premium;
    const missed = player.bid !== null && (player.won > player.bid || player.won + remaining < player.bid);
    setHidden(marker,completed.length < 2 || completed.length >= 4 || missed || completed.some(deal => {
      const {bid, won} = deal.players[seat];
      return bid !== won;
    }));
    if (!marker.hidden) {
      setAttr(marker,"title",player.name + " идёт на премию · точных заказов " + completed.length + " из 4");
      setAttr(marker,"aria-label",seat === 0 ? "Вы идёте на премию. Открыть лист счёта"
        : player.name + " идёт на премию! Отправить реплику");
    }
  });
  const balance = $("bid-balance");
  setHidden(balance,view.phase === "end" || view.players.some(p => p.bid === null));
  if (balance.hidden) return;
  const ordered = view.players.reduce((sum, p) => sum + p.bid, 0);
  const difference = ordered - view.count;
  const label = difference > 0 ? "Отнимается " + difference
    : difference < 0 ? "Пихается " + (-difference)
    : "Поровну · заказано " + ordered + " из " + view.count;
  setAttr(balance,"title","Заказано " + ordered + " · в сдаче " + view.count);
  if (balance.textContent !== label) balance.textContent = label;
}
// A repaint or a restored match is not a new order, trick or score.
function accentNumber(node) {
  if (document.hidden || !node.animate) return;
  if (TableMotionPrefs.reduced()) {
    node.animate([{opacity:.4}, {opacity:1}], 140);
    return;
  }
  node.animate([
    {opacity:.25, transform:"scale(1)"},
    {opacity:1, transform:"scale(1.23)", offset:.46},
    {opacity:1, transform:"scale(1)"}
  ], 160);
}
function seatOrderStats(stat, bid, won, eventType) {
  const result = won < bid ? "under" : won === bid ? "exact" : "over";
  if (!stat.classList.contains("order-stats")) {
    const ordered = make("span","","Заказ: ");
    const taken = make("span","","Взято: ");
    ordered.append(make("b","stat-bid"));
    taken.append(make("b","stat-won"));
    stat.replaceChildren(ordered," ",taken);
    stat.classList.add("order-stats");
  }
  const ordered = stat.firstElementChild.lastElementChild;
  const taken = stat.lastElementChild.lastElementChild;
  if (ordered.textContent !== String(bid)) {
    ordered.textContent = bid;
    if (eventType === "bid") accentNumber(ordered);
  }
  if (taken.textContent !== String(won)) {
    taken.textContent = won;
    if (eventType === "trick" || eventType === "sweep") accentNumber(taken);
  }
  if (taken.dataset.result !== result) taken.dataset.result = result;
}
function paintSeats(view, event) {
  const lottery = view.phase === "lottery";
  // A lottery draw normally changes one pile. A seat can also become the
  // dealer on this draw. Include both the card identity and its global order
  // so restoring an older snapshot or replacing a card updates the right pile.
  const piles = lottery ? ["","","",""] : null;
  if (lottery) for (let i=0; i<view.lottery.length; i++) {
    const draw = view.lottery[i];
    if (draw.seat != null) piles[draw.seat] += i + ":" + draw.card.id + ",";
  }
  const tablePile = $("lottery-table");
  if (lottery || tablePile.childElementCount) showLotteryPile(tablePile, lottery ? view.lottery : [], null, 0);
  const resolved = view.phase === "trick" || view.phase === "round" || view.phase === "end";
  // Drawing cards and announcing a trick winner are not player decisions.
  const turn = event ? (["bidThinking","bid","play"].includes(event.type) ? event.seat : null)
    : ["trump","bid","play"].includes(view.phase) ? view.turn : null;
  JokerGame.seatOrder(view).forEach((i, tablePosition) => {
    const p = view.players[i];
    const target = seatViews[i];
    const {seat,stat,slot,bubble,dealer,hiddenHand,call,modeLabel,suitLabel} = target;
    const active = !resolved && turn === i;
    const position = view.trick.findIndex(v => v.seat === i);
    const entry = view.trick[position];
    const count = p.hand.length;
    const winner = resolved && view.winner === i || lottery && view.dealer === i;
    const announcing = event?.type === "bid" && turn === i;
    // A bot move ordinarily changes just the old and new turn owners.
    // Deal counters are also written by the flight timeline. Reconcile them
    // unconditionally on the first update after a deal or an interrupted one.
    const shown = view.sweep || event?.type === "deal" ? null :
      [tablePosition,view.phase,view.dealer === i,active,winner,count,p.bid,p.won,
        position,entry?.card.id,entry?.mode,entry?.suit,view.trump,announcing ? event.bid : "",piles?.[i]].join("/");
    if (shown !== null && target.shown === shown) return;
    target.shown = shown;
    if (seat.dataset.seat !== String(tablePosition)) seat.dataset.seat = tablePosition;
    setHidden(dealer,view.dealer !== i);
    seat.classList.toggle("active", active);
    if (active) setAttr(seat,"aria-current","true");
    else seat.removeAttribute("aria-current");
    seat.classList.toggle("winner", winner);
    stat.toggleAttribute("data-deal-count",p.bid === null && !lottery);
    if (lottery || p.bid === null) {
      stat.classList.toggle("order-stats",false);
      setText(stat,lottery ? (view.dealer === i ? "Сдающий" : "За столом") : countText(event?.dealCounts?.[i] ?? count));
    } else seatOrderStats(stat,p.bid,p.won,event?.seat === i ? event.type : null);
    setAttr(stat,"title",p.bid === null ? "" : "Взято " + p.won + " · заказано " + p.bid);
    // The opponent fan is decorative, aria-hidden and absolutely positioned.
    // Keep its five original backs laid out in the empty state of a new
    // round. Only the parent needs to change when the first card is dealt.
    const standby=i!==0 && !count && (view.phase==="dealing" || view.phase==="round");
    if(standby!==!!target.standby){
      target.standby=standby;
      hiddenHand.style.opacity=standby?"0":"";
      hiddenHand.style.pointerEvents=standby?"none":"";
    }
    setHidden(hiddenHand,!standby && (lottery || !count));
    const fanCount = standby ? 5 : Math.min(5,count);
    if (seatViews[i].fanCount !== fanCount) {
      seatViews[i].fanCount = fanCount;
      for (let j=0; j<hiddenHand.children.length; j++) setHidden(hiddenHand.children[j],j >= fanCount);
    }
    const pair = view.sweep?.seat === i && view.phase === "trick";
    const under = !lottery && entry?.card.suit === -1 && entry.mode === "low";
    if (entry && (slot.firstElementChild?.dataset.cardId !== entry.card.id || target.landingPosition !== tablePosition)) {
      slot.style.setProperty("--landing-angle", TableMotion.landingAngle(entry.card, tablePosition) + "deg");
      target.landingPosition = tablePosition;
    }
    // A card pushed underneath becomes the new bottom. Awarding the trick
    // highlights its winner without physically lifting their card through the pile.
    const layer = lottery ? "auto" : pair ? "10" : String(under ? 4 - position : 5 + position);
    if (slot.style.zIndex !== layer) slot.style.zIndex = layer;
    slot.classList.toggle("sweep-pair", pair);
    slot.classList.toggle("tucked", under);
    slot.classList.toggle("lottery-pile", lottery);
    if (lottery) showLotteryPile(slot, view.lottery, i, tablePosition);
    else if (pair) showSweep(slot, view.sweep.cards);
    else showCard(slot,view.phase === "round" || view.phase === "end" ? null : entry?.card,under);
    slot.classList.toggle("winning", lottery ? view.dealer === i : view.phase === "trick" && view.winner === i && !!entry);
    let text = "";
    if (announcing) text = event.bid ? "Беру " + event.bid : "Пас";
    setHidden(call,!(entry?.card.suit === -1 && !lottery && ["play","trick"].includes(view.phase)));
    if (!call.hidden) {
      const leading = !pair && position === 0;
      const declaration = jokerDeclaration(entry, leading, view.trump);
      setAttr(call,"data-mode",entry.mode);
      setAttr(call,"data-leading",String(leading));
      const label = pair ? "Сверху оба" : leading ? declaration.mode : "Джокер " + declaration.mode.toLowerCase();
      if (modeLabel.textContent !== label) modeLabel.textContent = label;
      setHidden(suitLabel,!leading);
      if (suitLabel.textContent !== declaration.instruction) suitLabel.textContent = declaration.instruction;
      setAttr(call,"title",p.name + " · " + label + (leading ? " · " + declaration.instruction : " без объявления масти"));
    }
    setText(bubble,text);
    setHidden(bubble,!text);
  });
}
// Sort only the visible fan. Bots and previously saved deals keep their own card order.
function orderedHand(hand, trump) {
  const groups = new Map();
  for (const card of hand) {
    if (!groups.has(card.suit)) groups.set(card.suit, []);
    groups.get(card.suit).push(card);
  }
  for (const group of groups.values()) group.sort((a, b) => b.rank - a.rank);
  const priority = suit => suit === -1 ? 2 : suit === trump ? 1 : 0;
  return [...groups.values()].sort((a, b) => {
    const first = priority(b[0].suit) - priority(a[0].suit);
    if (first) return first;
    if (a[0].rank !== b[0].rank) return b[0].rank - a[0].rank;
    if (a.length !== b.length) return b.length - a.length;
    for (let i = 1; i < a.length; i++) {
      if (a[i].rank !== b[i].rank) return b[i].rank - a[i].rank;
    }
    return a[0].suit - b[0].suit;
  }).flat();
}
// Once all cards are dealt, removing a high card must not move its suit.
// Keep only the original IDs locally. Rebuild them from our own public plays
// if the first view comes from a save or a room joined halfway through a deal.
function cardsInDealOrder(view) {
  const hand = view.players[0].hand;
  if (!hand.length) return [];
  if (hand.length < view.count && !["play", "trick"].includes(view.phase)) {
    return orderedHand(hand, view.trump);
  }
  const remaining = new Map(hand.map(card => [card.id, card]));
  if (dealFan?.round !== view.round || dealFan.trump !== view.trump ||
      hand.some(card => !dealFan.ids.includes(card.id))) {
    const original = new Map(remaining);
    if (hand.length < view.count) {
      const addPlay = entry => {
        if (entry.seat === 0) original.set(entry.card.id, entry.card);
      };
      for (const trick of view.roundTricks || []) trick.cards.forEach(addPlay);
      view.trick.forEach(addPlay);
    }
    dealFan = {round:view.round, trump:view.trump,
      ids:orderedHand(original.values(), view.trump).map(card => card.id)};
  }
  return dealFan.ids.map(id => remaining.get(id)).filter(Boolean);
}
let previousHand, previousScores, previousHeader, handOrder;
// Only a completed, already received hand is eligible. Prepare disconnected
// buttons while the set title is up. No card is attached or exposed here.
const preparedButtons = new WeakMap();
function prepareDealPrints(frames,turn) {
  if (!window.requestIdleCallback || !window.cancelIdleCallback || TableMotionPrefs.reduced()) return;
  const first=frames.findIndex(e=>e.type==="deal");
  const packet=frames.slice(first,first+36);
  if(first<0 || packet.length!==36 || packet.some(e=>e.type!=="deal" ||
     e.state.round!==packet[0].state.round))return;
  const own=packet[35].state.players[0].hand;
  if(own.length!==9 || own.some(c=>!c?.id))return;
  const edition=TableOptions.deckId;
  let i=0;
  function prepare(deadline){
    if(turn!==generation || document.hidden || !TableFormat.activeIntro ||
        TableMotionPrefs.reduced() || TableOptions.deckId!==edition)return;
    const until=performance.now()+3;
    while(i<own.length && deadline.timeRemaining()>2 && performance.now()<until){
      const card=own[i++],node=face(card,true);
      preparedButtons.set(card,{node,turn,edition:node.dataset.edition});
    }
    if(i<own.length)window.requestIdleCallback(prepare);
  }
  window.requestIdleCallback(prepare);
}
function fanCards(view) {
  const hand = view.players[0].hand;
  const partial = hand.length < view.count && view.phase !== "play" && view.phase !== "trick";
  // Check values, not array identity. The local engine mutates a hand in
  // place while online snapshots can replace every object on each update.
  const last = handOrder;
  if (last && last.round === view.round && last.trump === view.trump &&
      last.count === view.count && last.partial === partial && last.ids.length === hand.length &&
      hand.every((c,i) => c.id === last.ids[i])) return last;
  const cards = cardsInDealOrder(view);
  handOrder = {round:view.round, trump:view.trump, count:view.count, partial,
    ids:hand.map(c=>c.id), cards, key:cards.map(c=>c.id).join(",")};
  return handOrder;
}
function paintHand(view, visible = view, reportedCount) {
  const {cards,key} = fanCards(visible);
  const hand = $("hand");
  if (cardGesture && (pendingJoker || !cardGesture.sameHand(view) || !cardGesture.sameHand(state))) cardGesture.cancel();
  const isPlay = view.phase === "play" && !playingFrames && view.turn === 0 && (!online || onlineReady());
  const mayHold = !isPlay && !pendingJoker && (!online || onlineReady()) && ["play","trick"].includes(view.phase);
  const slam = !playingFrames && view.phase === "play" && (!online || onlineReady()) && !!JokerGame.slamSize(view);
  const legal = isPlay ? new Set(JokerGame.legalCards(view).map(c=>c.id)) : slam ? new Set() : null;
  if (slam) for (const card of cards) legal.add(card.id);
  // Opponents' cards, the room clock and presence updates do not rebuild
  // a stationary hand. An active gesture always uses the live legality check.
  setText($("hand-count"),countText(reportedCount ?? cards.length));
  const signature = [key,isPlay,mayHold,pendingJoker?.id,legal && [...legal].join(",")].join("/");
  if (signature === previousHand) {
    cardGesture?.aim();
    return;
  }
  previousHand = signature;
  for (const [id,node] of handViews) {
    if (!cards.some(c => c.id === id)) { node.remove(); handViews.delete(id); }
  }
  // Assemble a fresh deal off the live hand. Existing buttons stay in place
  // during an in-progress deal, focus, a drag or a remote correction.
  const group = cards.length > 1 && !hand.firstElementChild ? document.createDocumentFragment() : null;
  cards.forEach((card, i) => {
    let node = handViews.get(card.id);
    if (!node) {
      const print=preparedButtons.get(card);
      node=print && print.turn===generation && print.edition===view.deckId ? print.node : face(card,true);
      preparedButtons.delete(card);
      bindCard(node,card);
      handViews.set(card.id,node);
    }
    if (group) group.append(node);
    else if (hand.children[i] !== node) hand.insertBefore(node,hand.children[i] || null);
    const pos = i - (cards.length - 1) / 2;
    if (fanPositions.get(node) !== pos) {
      fanPositions.set(node,pos);
      node.style.setProperty("--tilt", (pos * .9) + "deg");
      node.style.setProperty("--drop", (.24 * pos * pos) + "px");
    }
    // Native disabled buttons swallow touchstart on iOS. Only playable cards
    // are click/keyboard actions. A held card must still receive its release
    // even if an opponent's lead has since made it illegal.
    const playable = !!legal?.has(card.id);
    const available = playable && !pendingJoker;
    node.toggleAttribute("disabled",!available && !mayHold && cardGesture?.node !== node);
    setAttr(node,"tabindex",available ? "0" : "-1");
    setAttr(node,"aria-disabled", String(!available));
    node.classList.toggle("available", available);
    node.classList.toggle("preparable", mayHold && !available);
    node.classList.toggle("illegal",isPlay && !playable);
    node.classList.toggle("selected", pendingJoker?.id === card.id);
  });
  if (group) hand.append(group);
  const intervals = String(Math.max(1,cards.length - 1));
  if (hand.style.getPropertyValue("--intervals") !== intervals) hand.style.setProperty("--intervals",intervals);
  if (cards.length && (!handMetrics || isPlay || mayHold)) watchHandMetrics();
  cardGesture?.aim();
}
function paintHeader(view) {
  const lottery = view.phase === "lottery";
  const suitKnown = Number.isInteger(view.trump);
  // The hand grows past three only after the second set's choice is final.
  // In that second pass a null suit is an explicit no-trump declaration.
  const beforeChoice = view.phase === "trump" || (view.phase === "dealing" &&
    (view.set !== 2 || view.players.every(p => p.hand.length <= 3)));
  const awaiting = !suitKnown && !view.indicator && view.set <= 3 && beforeChoice;
  const openCard = view.phase === "reveal" ? view.indicator : null;
  const empty = !lottery && !view.remaining.length;
  const hasLast = !!view.lastTrick;
  const last = previousHeader;
  if (last && last.phase === view.phase && last.round === view.round && last.set === view.set &&
      last.trump === view.trump && last.awaiting === awaiting && !openCard && !last.indicator &&
      last.empty === empty && last.hasLast === hasLast) return;
  previousHeader = {phase:view.phase,round:view.round,set:view.set,trump:view.trump,
    awaiting,indicator:!!openCard,empty,hasLast};
  setAttr($("game"),"data-phase",view.phase);
  if (!last || last.round !== view.round || last.set !== view.set || (last.phase === "lottery") !== lottery) {
    setText($("round"),lottery ? "Жеребьёвка" : sets[view.set - 1]);
    setText($("set-number"),lottery ? "Начало партии" : "Пулька " + view.set + " / 5");
    setText($("round-count"),lottery ? "Первый туз сдаёт" : "Сдача " + (view.round % 4 + 1) + " / 4");
  }
  const hud = $("trump-hud");
  setHidden(hud,lottery);
  setAttr(hud,"data-suit",suitKnown ? String(view.trump) : "");
  const trumpName = suitKnown ? TableSuits.names[view.trump] : awaiting
    ? (view.set === 2 ? "Выбор козыря" : "Ждём козырь") : "Без козыря";
  if ($("trump-name").textContent !== trumpName) $("trump-name").textContent = trumpName;
  const mark = suitKnown ? TableSuits.signs[view.trump] : "";
  if ($("trump-mark").textContent !== mark) $("trump-mark").textContent = mark;
  showCard($("indicator"),openCard);
  setHidden($("indicator"),!openCard);
  setHidden($("player-hand"),lottery);
  if (!last || last.hasLast !== hasLast) $("last-open").toggleAttribute("disabled",!hasLast);
  if (!last || last.empty !== empty) document.querySelector("[data-deck]").classList.toggle("empty",empty);
}
function paint(view, event) {
  displayedState = view;
  // Keep the score comparison independent of historical card frames.
  const fields = [view.phase,view.format,view.round,view.set,view.count,view.history.length];
  for (const p of view.players) fields.push(p.bid,p.won,p.points);
  const scores = fields.join("/");
  const scoreChanged = scores !== previousScores;
  const totals = scoreChanged && event?.type === "score"
    ? (view.format === "pairs" ? [$("team-us-points"), $("team-them-points")] : [$("sheet-total")])
    : null;
  const priorTotals = totals?.map(node => node.textContent);
  if (scoreChanged) {
    previousScores = scores;
    TableFormat.paint(view);
  }
  window.DealLights?.paint(view);
  paintHeader(view);
  if (scoreChanged) {
    setText($("sheet-total"),String(view.players[0].points).replace("-", "−"));
    totals?.forEach((node,i) => {
      if (node.textContent !== priorTotals[i]) accentNumber(node);
    });
    setAttr($("sheet-open"),"aria-label", view.format === "pairs" ? "Открыть лист счёта пар и игроков" : "Лист счёта. У вас " + view.players[0].points + " очков");
    paintOrders(view);
    if ($("sheet").open) scoreSheet();
  }
  const visible = onFelt(view);
  paintSeats(visible,event);
  if (!handPreview || view.phase!=="dealing" || visible.players[0].hand.length) paintHand(view,visible,event?.dealCounts?.[0]);
  TableMotion.prepareDeck?.(view,prepareHand);
}
let handPreview=null;
function prepareHand(upcoming,signal) {
  const hand=$("hand");
  if (handPreview || hand.childElementCount || signal.aborted || upcoming.players[0].hand.length!==9) return;
  const previous=displayedState;
  const opacity=hand.style.opacity, hidden=hand.getAttribute("aria-hidden");
  function finish(){
    if(handPreview!==finish)return;
    signal.removeEventListener("abort",finish);
    handPreview=null;
    if(signal.aborted && previous)paintHand(previous);
    hand.style.opacity=opacity;
    if (hidden==null) hand.removeAttribute("aria-hidden");else hand.setAttribute("aria-hidden",hidden);
  }
  handPreview=finish;
  hand.style.opacity="0";
  hand.setAttribute("aria-hidden","true");
  signal.addEventListener("abort",finish,{once:true});
  paintHand(upcoming,upcoming,0);
  return finish;
}
let clockFrame = null, shownClock = null;
function hideTurnClock() {
  clearTimeout(clockTick);
  cancelTableFrame(clockFrame);
  clockFrame = shownClock = null;
  setHidden($("turn-clock"),true);
  if (timedSeat) {
    timedSeat.arc.setAttribute("stroke-dashoffset","0");
    delete timedSeat.seat.dataset.urgency;
    timedSeat = null;
  }
}
function paintTurnClock() {
  const nextDeal=state?.phase==="round" && online?.room.nextDealAt!=null;
  const clock=nextDeal ? {until:online.room.nextDealAt} : online?.room.turnClock;
  if (!clock || online.status!=="ready" || playingFrames || $("game").hidden || online.room.paused ||
      (!nextDeal && (clock.offline || online.room.seats[clock.seat]?.online === false))) {
    hideTurnClock();
    return;
  }
  if (clock.waiting || clock.until == null) {
    hideTurnClock();
    if (clock.waiting && onlineReady()) window.TableRooms?.presentTurn?.(online.room.gameRevision);
    return;
  }
  // The room clock uses absolute seats. The view and the avatar array are
  // already rotated to this viewer, even for the guest opposite the host.
  const target = !nextDeal && state.humanSeats.includes(state.turn) &&
    clock.revision === online.room.gameRevision &&
    clock.seat === (state.turn + online.room.seat) % 4 ? seatViews[state.turn] : null;
  const duration = clock.durationMs || window.TableRooms?.turnLength || 15000;
  // Repainting, reconnecting or another player's early joker can change
  // the revision without changing this decision. Warn the local player once.
  const decision = target && state.turn === 0 && !online.room.spectator ?
    [online.room.code, online.room.matchNumber, clock.seat, state.round, state.phase, state.roundTricks.length].join("/") : null;
  const ready = onlineReady();
  if (shownClock && shownClock.target === target &&
      shownClock.duration === duration && shownClock.nextDeal === nextDeal &&
      shownClock.decision === decision && shownClock.ready === ready) {
    // A corrected deadline for this same decision is not a new turn.
    // Recompute immediately without hiding the clock or resetting the arc.
    if (shownClock.until !== clock.until) {
      clearTimeout(clockTick);
      cancelTableFrame(clockFrame);
      shownClock.until = clock.until;
      shownClock.tick();
    }
    return;
  }
  hideTurnClock();
  const current = shownClock = {until:clock.until,target,duration,nextDeal,decision,ready,tick};
  timedSeat = target;
  const node=$("turn-clock");
  node.title=nextDeal ? "До начала следующей раздачи" : "Осталось до автоматического хода Новичка";
  node.hidden=false;
  let lastSeconds, lastOffset;
  function tick() {
    if (current !== shownClock) return;
    clockFrame = null;
    const left = Math.max(0, current.until - Date.now());
    const remaining = nextDeal ? left : Math.min(duration, left);
    const seconds = Math.ceil(remaining / 1000);
    if (lastSeconds !== seconds) {
      lastSeconds = seconds;
      node.textContent = seconds + " с";
      node.setAttribute("aria-label",node.title+" "+seconds+" с");
      if (timedSeat) setAttr(timedSeat.seat,"data-urgency",seconds <= 3 ? "urgent" : seconds <= 5 ? "soon" : "calm");
      if (seconds === 5 && decision && decision !== warnedDecision && onlineReady() &&
          !document.hidden && navigator.onLine !== false) {
        warnedDecision = decision;
        TableFeedback.turnWarning();
      }
    }
    if (timedSeat) {
      const spent = Math.max(0, 1 - remaining / duration);
      const offset = Math.round(spent * 1000);
      if (offset !== lastOffset) {
        lastOffset = offset;
        setAttr(timedSeat.arc,"stroke-dashoffset", String(offset / 10));
      }
    }
    if (remaining > 0) {
      if (timedSeat && !document.hidden && !TableMotionPrefs.reduced()) {
        clockFrame = requestTableFrame(tick);
      } else {
        const nextSecond = (remaining - 1) % 1000 + 1;
        const interval = timedSeat && !document.hidden ? 100 : 1000;
        clockTick = setTimeout(tick, Math.min(interval, nextSecond));
      }
    }
  }
  tick();
}
function present() {
  paint(state);
  prompts();
  scheduleAdvance();
  paintTurnClock();
}
function stopTableAnimations(keepIntro = false, discardQueue = true, nextView = null) {
  if (botTurns.busy) botTurns.close();
  if (cardGesture && !cardGesture.sameHand(nextView)) cardGesture.cancel();
  generation++;
  if (discardQueue) deferredRoomUpdates.length = 0;
  clearTimeout(advanceTimer);
  TableMotion.cancel();
  if (!keepIntro) TableFormat.cancelIntro();
  playingFrames = false;
}
function receiveOnline(update) {
  if (update.room?.spectator) return;
  if (!update.room?.started) {
    if (online) {
      online = null;
      onlineRequest = null;
      state = soloBeforeRoom;
      soloBeforeRoom = null;
      displayedState = null;
      for (const id of ["rules","set-details","sheet-export","sheet","last-dialog"]) {
        if ($(id)?.open) $(id).close();
      }
      lobby();
    }
    return;
  }
  if (!update.view && !online) return;
  if ((update.events?.length || playingFrames) && !document.hidden) {
    window.TableRooms?.presentingTurn?.(update.room.gameRevision);
  }
  const first = !online || online.room.code !== update.room.code || online.room.seat !== update.room.seat;
  const previous = first ? null : state;
  const rematch = !first && update.view && (update.room.matchNumber !== online.room.matchNumber ||
    (previous.phase === "end" && update.view.phase !== "end"));
  const changed = first || rematch || update.room.gameRevision !== online.room.gameRevision;
  const rosterChanged = !first && update.view && update.view.players.some((player, seat) =>
    player.name !== previous.players[seat].name || player.avatar !== previous.players[seat].avatar ||
    update.view.humanSeats.includes(seat) !== previous.humanSeats.includes(seat));
  if (playingFrames && !first && !document.hidden && update.status === "ready" &&
      update.view && (changed || rosterChanged || deferredRoomUpdates.length)) {
    // A command acknowledgement normally arrives twice (state, then
    // unlocked controls). Keep the animation once and the newest clock.
    const queued = deferredRoomUpdates.at(-1);
    if (queued && update.view === queued.view && !update.events?.length &&
        update.room.gameRevision === queued.room.gameRevision &&
        update.room.matchNumber === queued.room.matchNumber) {
      deferredRoomUpdates[deferredRoomUpdates.length - 1] = {...update, events:queued.events};
    } else deferredRoomUpdates.push(update);
    return;
  }
  if (!online) soloBeforeRoom = state;
  // submitOnline already locks the local controls and paints the preview.
  // Avoid tearing down the hand for its synchronous pending notification.
  if (!changed && !rosterChanged && state === update.view && onlineRequest &&
      update.pending && !online.pending && update.status === "ready" &&
      !update.events?.length && update.room === online.room) {
    online = update;
    return;
  }
  // The host announces a turn and starts its clock separately. Do not
  // rebuild the bid dialog (or disturb a held card) for just the clock.
  const clockOnly = !changed && !rosterChanged && state === update.view &&
    update.status === "ready" && online.status === "ready" &&
    !update.pending && !online.pending && !onlineRequest && !playingFrames &&
    !update.events?.length && !!update.room.nextDealAt === !!online.room.nextDealAt &&
    (state.turn === 0 || update.room.seats.every((seat,i) => seat?.online === online.room.seats[i]?.online));
  online = update;
  if (!first && !rematch) paintPresence(online.room);
  if (clockOnly) { paintTurnClock(); return; }
  if ((!changed && !rosterChanged) || !update.view) {
    if (online.status !== "ready") {
      stopTableAnimations();
      pendingJoker = null;
    }
    if (!playingFrames) present();
    return;
  }
  stopTableAnimations(!first && !rematch && previous.set === update.view.set, first || document.hidden,
    !first && !rematch && !document.hidden && update.status === "ready" ? update.view : null);
  pendingJoker = null;
  state = update.view;
  if (rematch) {
    onlineRequest = null;
    hideTurnClock();
    // Keep an already rendered PNG available while the new deal starts.
    for (const id of ["set-details","sheet","last-dialog"]) if ($(id).open) $(id).close();
  }
  if (first || rematch) {
    enterGame();
    if (!update.events?.length && TableFormat.activeIntro) paint(state);
  } else if (rosterChanged) showRoster(state);
  const collectSeat = changed && !rematch && previous?.phase === "trick" ? previous.winner : null;
  if (update.events?.length || Number.isInteger(collectSeat) || TableFormat.activeIntro) {
    animateTable(update.events || [], collectSeat, null, online.room.host && !online.room.server ? onlineRequest?.release : null);
  } else present();
}
function scoreSheet() {
  const view = displayedState || state;
  const names = view.players.map(player => player.name);
  const p = view.players;
  const premium = view.history.at(-1)?.round === view.round ? view.history.at(-1).premium : null;
  $("sheet-round").textContent = "Пулька " + view.set + " из 5 · сдача " + (view.round % 4 + 1) + " из 4";
  const contenders = GameScoreSheet.columnOrder(view).filter(seat => !seatViews[seat].premium.hidden);
  $("sheet-contenders").hidden = !contenders.length;
  $("sheet-contenders").textContent = "✦ На премию · " + contenders.map(seat => names[seat]).join(", ");
  $("results").replaceChildren(...GameScoreSheet.columnOrder(view).map(i => {
    const player = p[i];
    const tr = make("tr");
    [names[i], player.bid ?? "—", player.won].forEach(value => tr.append(make("td","",value)));
    const earned = tr.insertCell();
    if (["round","end"].includes(view.phase)) {
      GameScoreSheet.writeScore(earned, player, names[i], scoreText(player.delta), {
        bonus: premium?.winner === i ? premium.bonus : undefined
      });
    } else earned.textContent = "—";
    tr.append(make("td","",player.points));
    return tr;
  }));
  GameScoreSheet.render($("history"), view, names, sets);
}
function lastTrick() {
  const view = displayedState || state;
  const last = view.lastTrick;
  if (!last) return;
  const lastTrump = last.round === view.round ? view.trump : view.history.find(deal => deal.round === last.round)?.trump;
  $("last-cards").replaceChildren(...last.cards.map((entry, position) => {
    const {card, seat, mode} = entry;
    const column = make("div",seat === last.winner ? "last winning" : "last");
    column.append(face(card),make("b","",view.players[seat].name));
    if (mode) {
      const call = jokerDeclaration(entry, position === 0, lastTrump);
      column.append(make("small","last-call",call.mode + " · " + call.instruction));
    }
    return column;
  }));
  $("last-winner").textContent = last.winner === 0 ? "Вы взяли взятку" : "Взятку взял " + view.players[last.winner].name;
  let note = $("last-declaration");
  if (!note) {
    note = make("p","last-declaration");
    note.id = "last-declaration";
    $("last-winner").before(note);
  }
  const lead = last.cards[0];
  const responseJoker = last.cards.slice(1).some(entry => entry.card.suit === -1);
  const notes = [];
  if (lead.card.suit === -1) {
    const requirement = lead.mode === "high" ? "старшей картой этой масти" : "любой картой этой масти";
    notes.push("При наличии масти «" + namedSuit(lead.suit) + "» игрок отвечал " + requirement + " или джокером.");
  }
  if (responseJoker) notes.push("Джокер, сыгранный в ответ, сохранил масть хода.");
  note.hidden = !notes.length;
  note.textContent = notes.join(" ");
}
function openDialog(id) {
  cardGesture?.cancel();
  clearTimeout(advanceTimer);
  if (id === "rules") {
    const activeMatch = $("game").hidden ? null : state;
    menuPage("main");
    $("resume-game").textContent = activeMatch ? "Вернуться в игру" : "Готово";
    $("menu-online").hidden = !activeMatch || !online || activeMatch.phase === "end";
    $("rules-bots").textContent = activeMatch
      ? "Сложность ботов в этой партии — «" + difficultyNames[activeMatch.difficulty ?? "amateur"] + "»."
      : "Уровень ботов выбирают в настройках стола до начала партии.";
    document.querySelector("[data-elephant-reward]").textContent = JokerGame.elephantReward(activeMatch);
    $("rules-penalty").textContent = activeMatch
      ? TableOptions.penaltyNote(activeMatch.penalty)
      : "Размер штрафа выбирают в настройках стола до начала партии.";
    $("rules-pairs").textContent = activeMatch?.format === "pairs" ?
      "Составы в этой партии — " + TableFormat.teamResults(activeMatch).map(team => team.name).join(" и ") + ". " : "";
  }
  if (id === "sheet") scoreSheet();
  if (id === "last-dialog") lastTrick();
  $(id).showModal();
  if (online) scheduleAdvance();
  if (id === "sheet") GameScoreSheet.scrollToSet(displayedState || state);
}
$("player-nick").value = savedPlayerName();
for (const input of [$("player-nick"), $("room-nick")]) {
  input.addEventListener("input", () => {
    const other = input === $("player-nick") ? $("room-nick") : $("player-nick");
    other.value = input.value;
    other.setCustomValidity("");
    input.setCustomValidity("");
  });
}
$("player-nick").addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.isComposing) $("start").click();
});
$("start").onclick = () => {
  if (!confirmPlayerName($("player-nick"))) return;
  if (state && state.phase !== "end") openDialog("restart-dialog");
  else start();
};
$("confirm").onclick = () => { $("restart-dialog").close(); start(); };
$("continue").onclick = () => {
  const solo = !!state && state.phase !== "end";
  const room = window.TableRoomUI?.resumeTarget?.(solo);
  if (room) window.TableRoomUI.resumeSaved(room.code);
  else if (solo) { enterGame(); present(); }
};
// Index the existing rule text once. Keep the live score and format nodes
// intact, so the current table's settings still update inside each topic.
function prepareRuleBook(book) {
  if (book.querySelector("details")) return;
  for (const heading of book.querySelectorAll("h3")) {
    const topic = document.createElement("details");
    const summary = document.createElement("summary");
    heading.before(topic);
    summary.append(heading);
    topic.append(summary);
    while (topic.nextElementSibling && !topic.nextElementSibling.matches("h3")) {
      topic.append(topic.nextElementSibling);
    }
    topic.addEventListener("toggle", () => {
      if (!topic.open || book.inert) return;
      book.scrollTo({top:topic.offsetTop, behavior:TableMotionPrefs.reduced() ? "auto" : "smooth"});
    });
  }
}
// Keep the same modal open between sections. Closing a modal resumes solo play.
function menuPage(page) {
  const menu = $("rules");
  const previous = menu.dataset.page;
  const link = name => menu.querySelector('[data-menu-target="' + name + '"]');
  if (previous !== page) menu.dataset.page = page;
  for (const section of menu.querySelectorAll("[data-menu-page]")) {
    // Retain each local scroll position. Inactive pages are immediately
    // removed from hit testing and keyboard navigation, even mid-fade.
    const inactive = section.dataset.menuPage !== page;
    if ("inert" in section) {
      if (section.inert !== inactive) section.inert = inactive;
      setHidden(section,false);
    } else setHidden(section,inactive);
  }
  setHidden($("menu-back"),page === "main");
  setText($("rules-title"),page === "main" ? "Меню игры" : link(page).textContent.trim());
  if (page === "book") prepareRuleBook(menu.querySelector('[data-menu-page="book"]'));
  if (menu.open) {
    const focus = page === "main" ? link(previous) : $("rules-title");
    focus?.focus({preventScroll:true});
  }
}
for (const tab of $("rules").querySelectorAll("[data-menu-target]")) {
  tab.onclick = () => menuPage(tab.dataset.menuTarget);
}
$("menu-back").onclick = () => menuPage("main");
// Some browsers make repeated native cancel events non-cancelable.
function backFromMenuPage(event) {
  if ($("rules").dataset.page === "main" || event.defaultPrevented || !event.cancelable) return;
  event.preventDefault();
  event.stopPropagation();
  menuPage("main");
}
$("rules").addEventListener("cancel", backFromMenuPage);
$("rules").addEventListener("keydown", event => {
  if (event.key === "Escape" && !event.isComposing) backFromMenuPage(event);
});
$("restart").onclick = () => {
  $("rules").close();
  leaveTable();
};
$("solo-leave-confirm").onclick = () => {
  const dialog = $("solo-leave-dialog");
  if (!dialog.open || online || !state || state.online || $("game").hidden) return;
  // A pending worker can still commit a move. Finish it before clearing the
  // save, and keep any newer game started in another tab.
  botTurns.close();
  try {
    if (ClubStore.getItem(saveKey) === lastSoloSave) {
      ClubStore.removeItem(saveKey);
      ClubStore.removeItem("iron-joker.club-solo");
    }
  } catch {
    $("solo-leave-info").textContent = "Не удалось удалить сохранение на устройстве. Попробуйте ещё раз.";
    return;
  }
  lastSoloSave = null;
  state = displayedState = null;
  dialog.close();
  window.ClubAccount?.saveGame?.();
  lobby();
};
$("rules-open").onclick = () => openDialog("rules");
function updateTableSettings() {
  const pairs = document.querySelector('input[name="format"][value="pairs"]').checked;
  const penalty = Number(document.querySelector('input[name="penalty"]:checked').value);
  const difficulty = document.querySelector('input[name="difficulty"]:checked').value;
  $("pair-help").hidden = !pairs;
  const base = JokerGame.penaltyForSet(penalty, 1);
  const amounts = base === penalty ? "−" + base : "−" + base + "/−" + penalty;
  $("settings-summary").textContent = (pairs ? "Пара на пару" : "Каждый за себя") + " · Штанга " + amounts + " · " + difficultyNames[difficulty];
}
function bindDifficulty() {
  const key = "iron-joker.bot-difficulty";
  const controls = document.querySelectorAll('input[name="difficulty"], input[name="room-difficulty"]');
  function apply(value) {
    for (const control of controls) control.checked = control.value === value;
    $("difficulty-hint").textContent = $("room-difficulty-hint").textContent = difficultyHints[value];
    updateTableSettings();
  }
  let initial = state?.difficulty;
  try { initial = ClubStore.getItem(key) ?? initial; } catch {}
  apply(Object.hasOwn(difficultyNames, initial) ? initial : "amateur");
  for (const control of controls) {
    control.addEventListener("change", () => {
      apply(control.value);
      try { ClubStore.setItem(key, control.value); } catch {}
    });
  }
}
function bindCardHints() {
  const key = "iron-joker.card-hints";
  const toggles = document.querySelectorAll("input[data-card-hints]");
  function apply(enabled) {
    $("hand").classList.toggle("show-card-hints", enabled);
    toggles.forEach(input => { input.checked = enabled; });
  }
  let enabled = false;
  try { enabled = ClubStore.getItem(key) === "1"; } catch {}
  apply(enabled);
  for (const input of toggles) {
    input.addEventListener("change", () => {
      apply(input.checked);
      try { ClubStore.setItem(key, input.checked ? "1" : "0"); } catch {}
    });
  }
}
bindCardHints();
function bindTableSettings() {
  const details = $("table-settings");
  const summary = details.querySelector("summary");
  const panel = details.querySelector(".settings-reveal");
  const arrow = summary.querySelector("svg");
  let frame = null;
  let progress;
  let opening;

  function draw(value) {
    progress = value;
    panel.style.gridTemplateRows = "minmax(0," + value + "fr)";
    arrow.style.transform = "rotate(" + value * 180 + "deg)";
  }
  function finish() {
    cancelTableFrame(frame);
    frame = null;
    details.open = opening;
    details.classList.remove("is-sliding");
    panel.style.removeProperty("grid-template-rows");
    panel.inert = false;
    arrow.style.removeProperty("transform");
    summary.removeAttribute("aria-expanded");
  }
  summary.addEventListener("click", event => {
    if (event.defaultPrevented) return;
    if (frame == null && TableMotionPrefs.reduced()) return;
    event.preventDefault();
    const from = frame != null ? progress : Number(details.open);
    opening = frame != null ? !opening : !details.open;
    cancelTableFrame(frame);
    const to = Number(opening);
    if (from === to || TableMotionPrefs.reduced()) { finish(); return; }
    details.classList.add("is-sliding");
    details.open = true;
    panel.inert = !opening;
    summary.setAttribute("aria-expanded", String(opening));
    draw(from);
    const start = performance.now();
    const duration = 320 * Math.sqrt(Math.abs(to - from));
    function tick(now) {
      const t = Math.max(0, Math.min(1, (now - start) / duration));
      draw(from + (to - from) * t * t * (3 - 2 * t));
      if (t < 1) frame = requestTableFrame(tick);
      else finish();
    }
    frame = requestTableFrame(tick);
  });
  window.addEventListener("tablemotionchange", () => { if (frame != null && TableMotionPrefs.reduced()) finish(); });
  window.addEventListener("pagehide", () => { if (frame != null) finish(); });
  details.addEventListener("change", updateTableSettings);
}
bindTableSettings();
$("sheet-open").onclick = () => openDialog("sheet");
$("last-open").onclick = () => openDialog("last-dialog");
document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());
document.querySelectorAll("dialog").forEach(d => {
  d.addEventListener("close",scheduleAdvance);
  d.addEventListener("click", e => {
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  });
});
document.addEventListener("visibilitychange",scheduleAdvance);
document.addEventListener("visibilitychange", () => {
  if (document.hidden && botTurns.busy) botTurns.close();
  if (document.hidden) hideTurnClock();
  else refreshHandMetrics();
  if (!document.hidden && !online && state && !state.online && !$("game").hidden) botTurns.prepare();
  if (!document.hidden && online && !playingFrames) paintTurnClock();
});
$("lobby-deck").append(
  TableCards.back(),
  face({id:"lobby-king", suit:0, rank:13}),
  face({id:"lobby-joker", suit:-1, rank:15})
);
document.querySelector("[data-deck]").append(TableCards.back());
state = readSave();
TableOptions.init(state);
if (state) {
  document.querySelector('input[name="format"][value="' + state.format + '"]').checked = true;
}
bindDifficulty();
lobby();
if (typeof TableRooms !== "undefined") TableRooms.on(receiveOnline);
window.addEventListener("pagehide", () => { botTurns.close(); stopTableAnimations(); hideTurnClock(); resetHandMetrics(); });
window.addEventListener("pageshow", event => {
  if (!event.persisted) return;
  // Returning from the browser cache should not send a live table to the
  // lobby. Restore rendering and let the room client refresh its snapshot.
  if (!$("game").hidden && state) {
    watchHandMetrics();
    if (!online) {
      // A different tab may have finished or replaced the suspended game.
      try {
        if (ClubStore.getItem(saveKey) !== lastSoloSave) { lobby(); return; }
      } catch {}
      botTurns.prepare();
    }
    present();
  }
});

