// Only an approved short ID crosses the network. The artwork and words are local.
(() => {
  "use strict";
  const rooms = window.TableRooms;
  if (!rooms?.onReaction || !rooms.react) return;
  const game = document.getElementById("game");
  const felt = game.querySelector(".felt-body");
  const intro = document.getElementById("set-intro");
  const decision = document.getElementById("decision");
  const faces = {
    clap: "Аплодисменты", laugh: "Смех", wow: "Удивление",
    sad: "Обидно", think: "В раздумьях", fire: "Огонь",
    facepalm: "Фейспалм", angry: "Злюсь"
  };
  const lines = {
    good: "Хороший ход!", thanks: "Спасибо!", oops: "Эх, штанга!",
    extra: "Кому лишнюю?", joker: "Джокер из рукава!", again: "Ещё партию?"
  };
  const symbols = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  symbols.setAttribute("class", "icons");
  symbols.setAttribute("aria-hidden", "true");
  // Vector faces remain recognisable even on phones without a colour emoji font.
  symbols.innerHTML = `<defs>
    <radialGradient id="rx-gold" cx=".35" cy=".2" r=".82">
      <stop stop-color="#fff5a8"/><stop offset=".62" stop-color="#ffd151"/><stop offset="1" stop-color="#ef8c20"/>
    </radialGradient>
    <linearGradient id="rx-water" x2="0" y2="1">
      <stop stop-color="#c5f8ff"/><stop offset="1" stop-color="#269fe6"/>
    </linearGradient>
    <linearGradient id="rx-flame" x2="0" y2="1">
      <stop stop-color="#ffd34c"/><stop offset=".5" stop-color="#ff852c"/><stop offset="1" stop-color="#cd3a22"/>
    </linearGradient>
    <g id="rx-base"><circle cx="24" cy="24" r="20.6" fill="url(#rx-gold)" stroke="#d78527"/>
      <path d="M10 15Q14 8 22 7" stroke="#fffad1" stroke-width="2.3" stroke-linecap="round" fill="none"/></g>
    <symbol id="rx-clap" viewBox="0 0 48 48">
      <path d="M26 2v5M36 5l-3 5M43 13l-6 2" fill="none" stroke="#ffc853" stroke-width="2.8" stroke-linecap="round"/>
      <g stroke="#b65c19" stroke-linejoin="round" stroke-width="1.2">
        <path fill="#ef9826" d="M16 43l-7-8q-4-3-3-8l5-14q2-4 5-1l6-5q3-1 4 2l6 8 7 11 6 6-9 10z"/>
        <path fill="url(#rx-gold)" d="M4 35l5-5 1-13q2-3 4 0l1 7 7-14c2-3 5-1 4 2l-4 10 7-11c2-3 5 0 4 2l-7 12 8-9c2-2 5 0 3 3l-8 9 7-5c3-2 5 1 2 4l-10 9q-4 4-9 4l-5 6z"/>
      </g>
    </symbol>
    <symbol id="rx-laugh" viewBox="0 0 48 48"><use href="#rx-base"/>
      <path d="M10 19q5-7 10 0m8 0q5-7 10 0" fill="none" stroke="#54301f" stroke-linecap="round" stroke-width="3.3"/>
      <path d="M10 23q14 4 28 0c-2 21-26 21-28 0" fill="#57251c"/>
      <path d="M12 24q12 3 24 0l-2 4q-10 2-20 0z" fill="#fffdf5"/>
      <path d="M17 35q7-6 14 0-7 6-14 0" fill="#fa7880"/>
      <path d="M9 21C-8 29 5 37 9 29Q11 25 9 21M39 21Q37 25 39 29C43 37 56 29 39 21" fill="url(#rx-water)" stroke="#3379b0"/>
    </symbol>
    <symbol id="rx-wow" viewBox="0 0 48 48"><use href="#rx-base"/>
      <path d="M9 15q4-6 10-4m10 0q6-2 10 4" fill="none" stroke="#9e5420" stroke-linecap="round" stroke-width="2.2"/>
      <g fill="#4a281e"><ellipse cx="15" cy="20" rx="3.4" ry="4.3"/><ellipse cx="33" cy="20" rx="3.4" ry="4.3"/>
        <ellipse cx="24" cy="33" rx="5.8" ry="7.4"/></g>
      <path d="M20 38q4-5 8 0-4 4-8 0" fill="#ee7d6b"/>
    </symbol>
    <symbol id="rx-sad" viewBox="0 0 48 48"><use href="#rx-base"/>
      <path d="M9 16q6 0 10-5m10 0q4 5 10 5" fill="none" stroke="#a16627" stroke-linecap="round" stroke-width="2.5"/>
      <path d="M10 21q5 5 9 0m10 0q5 5 9 0M17 35q7-7 14 0" fill="none" stroke="#522719" stroke-linecap="round" stroke-width="3.1"/>
      <path d="M11 23C-4 41 22 41 11 23" fill="url(#rx-water)" stroke="#3379b0"/>
    </symbol>
    <symbol id="rx-think" viewBox="0 0 48 48"><use href="#rx-base"/>
      <path d="M9 12q5-5 11-2m8 4 10 2" fill="none" stroke="#9e5420" stroke-linecap="round" stroke-width="2.6"/>
      <g fill="#4a281e"><ellipse cx="13" cy="18" rx="2.8" ry="3.7"/><ellipse cx="31" cy="21" rx="2.8" ry="3.7"/></g>
      <path d="M16 29q6-3 13 0" fill="none" stroke="#522719" stroke-linecap="round" stroke-width="2.5"/>
      <path d="M7 43 6 30q0-5 4-3l3 8 14-4q5 0 3 4l-9 3q4 8-5 8z" fill="url(#rx-gold)" stroke="#bf6e25" stroke-width="1.6"/>
    </symbol>
    <symbol id="rx-fire" viewBox="0 0 48 48">
      <path d="M20 2Q35 8 33 23q5-4 5-9C59 54-6 57 9 19q1 7 5 8C12 18 26 15 20 2" fill="url(#rx-flame)" stroke="#fa7923" stroke-linejoin="round"/>
      <path d="M24 19Q39 35 28 43C15 49 9 33 21 28L20 34Q25 30 24 19" fill="#ffda50"/>
      <path d="M25 32Q32 41 24 44Q17 41 25 32" fill="#fff8b6"/>
    </symbol>
    <symbol id="rx-facepalm" viewBox="0 0 48 48"><use href="#rx-base"/>
      <path d="M9 22q4 4 9 0m10 0q5 4 9 0M16 35q4-5 10-2" fill="none" stroke="#57301b" stroke-width="3" stroke-linecap="round"/>
      <path d="M22 15l-9-5c-3-2-5 2-2 4l8 6-7-2c-4-1-4 3-1 4l12 6-5 1c-4 1-3 5 0 5l8 1 4 3 6 8 10-7-6-9c-1-8-3-14-10-19l-7-5c-3-2-5 1-3 3l7 6-11-8c-3-2-5 2-2 4l8 5" fill="#ffda92" stroke="#9e501a" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M19 20l8 5m-6-10 9 6m-4-7 6 5" stroke="#c88238" stroke-width="1.6" stroke-linecap="round"/>
    </symbol>
    <radialGradient id="rx-heat" cx=".49" cy=".87" r=".91">
      <stop stop-color="#ffbb74"/><stop offset=".68" stop-color="#ff573a"/><stop offset="1" stop-color="#d91e1b"/>
    </radialGradient>
    <symbol id="rx-angry" viewBox="0 0 48 48">
      <circle cx="24" cy="24" r="20.6" stroke="#b53a1a" fill="url(#rx-heat)"/>
      <path d="M10 15Q14 8 22 7" stroke="#ffac84" stroke-width="2.3" stroke-linecap="round" fill="none"/>
      <path d="M10 17l10 5m8 0 10-5M16 35q8-8 16 0" fill="none" stroke="#461e21" stroke-width="3.3" stroke-linecap="round"/>
      <g fill="#461e21"><ellipse cx="16" cy="23" rx="3" ry="3.7"/><ellipse cx="32" cy="23" rx="3" ry="3.7"/></g>
    </symbol>
  </defs>`;
  felt.append(symbols);

  function icon(id) {
    const svg = document.createElementNS(symbols.namespaceURI, "svg");
    svg.setAttribute("viewBox", "0 0 48 48");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(symbols.namespaceURI, "use");
    use.setAttribute("href", "#rx-" + id);
    svg.append(use);
    return svg;
  }
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.id = "reactions-open";
  toggle.title = "Эмоции и реплики";
  toggle.setAttribute("aria-label", toggle.title);
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", "reactions-menu");
  toggle.setAttribute("aria-haspopup", "dialog");
  toggle.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="10"/><path d="M8 9v1m8-1v1m-8 4q4 6 8 0"/>
  </svg>`;
  const reader = document.createElement("span");
  reader.className = "sr";
  reader.setAttribute("role", "status");
  const menu = document.createElement("div");
  menu.id = "reactions-menu";
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", "Эмоции и реплики");
  menu.hidden = true;
  felt.append(menu,reader);
  for (const [id,label] of Object.entries({...faces,...lines})) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.reaction = id;
    if (faces[id]) {
      button.title = label;
      button.setAttribute("aria-label", label);
      button.append(icon(id));
    } else {
      button.className = "rx-phrase";
      button.textContent = label;
    }
    menu.append(button);
  }

  const avatar = seat => felt.querySelector('[data-player="' + seat + '"] .avatar');
  const bubbles = new Map();
  let match = null;
  let view, timeout, nextSend;
  function dismiss(focus = false) {
    clearTimeout(timeout);
    menu.hidden = true;
    toggle.setAttribute("aria-expanded","false");
    if (focus && !toggle.hidden) toggle.focus({preventScroll:true});
  }
  function remove(seat) {
    const current = bubbles.get(seat);
    if (!current) return;
    clearTimeout(current.timer);
    current.node.remove();
    bubbles.delete(seat);
  }
  function reset() {
    dismiss();
    for (const seat of [...bubbles.keys()]) remove(seat);
    reader.textContent = "";
  }
  function show({seat,id}, source=view, bot=false) {
    if (!match || game.hidden || !intro.hidden || document.hidden || !source ||
        source.humanSeats.includes(seat) === bot || !rooms.reactionIds.includes(id)) return false;
    const anchor = avatar(seat);
    if (!anchor) return false;
    remove(seat);
    const node = document.createElement("span");
    node.className = "rx-bubble " + (faces[id] ? "rx-face" : "rx-words");
    node.setAttribute("aria-hidden","true");
    node.dataset.emote = id;
    if (faces[id]) node.append(icon(id));
    else node.textContent = lines[id];
    anchor.append(node);
    reader.textContent = source.players[seat].name + " — " + (faces[id] || lines[id]);
    bubbles.set(seat, {node, bot, timer:setTimeout(() => remove(seat), 2400)});
    return true;
  }

  // Only react to completed tricks. The ordering of the four face-up cards
  // stays the same when the host rotates player indices for each guest.
  // No hidden cards, real-time clock, network send or shuffle RNG is used.
  function comment(event) {
    const state = event.state;
    const last = state.lastTrick;
    if (!last || last.round !== state.round) return;
    const {cards, winner} = last;
    const bot = s => !state.humanSeats.includes(s) && !state.players[s].takenOver;
    const winning = state.players[winner];
    const played = cards.find(c => c.seat === winner);
    if (!played) return;
    const trick = state.players.reduce((sum,p) => sum + p.won, 0);
    const step = state.round * state.count + trick;
    if (event.type === "trick" && trick === state.count) return;
    let hash = step + 1;
    for (const {card} of cards) hash = Math.imul(hash ^ ((card.suit + 1) * 16 + card.rank), 16777619);
    hash = (hash ^ (hash >>> 16)) >>> 0;
    const chance = hash % 100;
    const pick = (seat,...ids) => ({step, seat, id:ids[(hash >>> 9) % ids.length]});
    if (event.type === "score") {
      const missed = cards.find(({seat}) => bot(seat) && state.players[seat].bid > 0 && !state.players[seat].won);
      if (missed && chance < 70) return pick(missed.seat,"oops","facepalm","sad");
      if (bot(winner) && winning.won === winning.bid && (winning.bid >= 4 || state.set === 3) && chance < 65)
        return pick(winner,"fire","clap");
    }
    if (event.type === "sweep" && chance < 60) {
      const amazed = cards.find(({seat}) => bot(seat) && seat !== winner);
      if (amazed) return pick(amazed.seat,"wow","clap");
    }
    // The first overtrick is painful. Repeated overtricks need no commentary.
    if (bot(winner) && winning.won === winning.bid + 1 && chance < 38)
      return pick(winner,"extra","facepalm","sad");
    if (played.card.suit === -1 && played.mode === "high" && chance < 43) {
      const trumped = cards.find(({seat,card,mode}) => seat !== winner && bot(seat) &&
        (state.format !== "pairs" || seat % 2 !== winner % 2) &&
        ((card.rank === 14 && (card.suit === state.trump || card.suit === cards[0].card.suit)) ||
         (card.suit === -1 && mode === "high")));
      if (trumped) return pick(trumped.seat,"joker","angry","wow");
    }
    if (state.format === "pairs" && winning.bid > 0 && winning.won === winning.bid && chance < 17) {
      const partner = (winner + 2) % 4;
      if (bot(partner)) return pick(partner,"good","clap");
    }
  }
  let through=-1, lastStep=-Infinity, lastLine, lastRound, roundCount;
  function observe(event) {
    if (!["trick","sweep","score"].includes(event.type)) return;
    const choice = comment(event);
    if (!choice || choice.step <= through) return;
    through = choice.step;
    if (event.state.round !== lastRound) {
      lastRound = event.state.round;
      roundCount = 0;
    }
    if (choice.step - lastStep < 3 || roundCount >= 2 || lastLine === choice.id) return;
    lastStep = choice.step;
    lastLine = choice.id;
    roundCount++;
    // Human reactions always take priority over an optional bot comment.
    if (!bubbles.size) show(choice, event.state, true);
  }
  function resetMatch() {
    reset();
    through = -1;
    lastStep = -Infinity;
    lastLine = lastRound = undefined;
    roundCount = 0;
    clearTimeout(nextSend);
    toggle.removeAttribute("aria-disabled");
    if (match === "solo") {
      match = view = null;
      toggle.hidden = true;
    }
  }
  function solo(state) {
    if (!state || state.online || game.hidden) return;
    view = state;
    match = "solo";
    toggle.hidden = false;
    avatar(0)?.append(toggle);
  }
  window.TableReactions = Object.freeze({observe, solo, reset:resetMatch});
  rooms.onReaction(reaction => show(reaction));
  rooms.on(update => {
    const {room, status} = update;
    if (match === "solo" && !room?.started) return;
    const key = room?.started && room.reactions && status === "ready" && update.view?.online &&
      update.view.humanSeats.includes(0) && !game.hidden ? room.code + "/" + room.seat : null;
    if (key !== match) {
      reset();
      clearTimeout(nextSend);
      toggle.removeAttribute("aria-disabled");
      match = key;
    }
    view = update.view;
    toggle.hidden = !match;
    if (!match) return;
    const me = avatar(0);
    if (me && me !== toggle.parentNode) me.append(toggle);
    for (const [seat,bubble] of bubbles) if (view.humanSeats.includes(seat) === bubble.bot) remove(seat);
  });

  toggle.addEventListener("click", event => {
    if (!menu.hidden) { dismiss(); return; }
    if (!match || !intro.hidden || game.hidden || toggle.hasAttribute("aria-disabled")) return;
    menu.hidden = false;
    const box = felt.getBoundingClientRect();
    const anchor = toggle.getBoundingClientRect();
    const hand = document.getElementById("hand").getBoundingClientRect();
    const edge = hand.height ? Math.min(hand.top, anchor.top) : anchor.top;
    menu.style.left = Math.round(Math.max(6,Math.min(anchor.left - box.left,box.width - menu.offsetWidth - 6))) + "px";
    menu.style.bottom = Math.round(Math.max(6,Math.min(box.bottom - edge + 10,box.height - menu.offsetHeight - 6))) + "px";
    toggle.setAttribute("aria-expanded","true");
    if (!event.detail) menu.firstElementChild.focus({preventScroll:true});
    else timeout = setTimeout(() => dismiss(), 6000);
  });
  menu.addEventListener("click", event => {
    const action = event.target.closest("button[data-reaction]");
    if (!action || menu.hidden || !match || toggle.hasAttribute("aria-disabled")) return;
    dismiss(!event.detail);
    const id = action.dataset.reaction;
    if (!(match === "solo" ? show({seat:0,id}) : rooms.react(id))) {
      reader.textContent = "Не удалось отправить реакцию";
      return;
    }
    toggle.setAttribute("aria-disabled","true");
    nextSend = setTimeout(() => toggle.removeAttribute("aria-disabled"), rooms.reactionDelay);
  });
  function outside(event) {
    if (!menu.hidden && !menu.contains(event.target) && !toggle.contains(event.target)) dismiss();
  }
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("focusin", outside);
  document.addEventListener("keydown", event => {
    if (menu.hidden || event.key !== "Escape") return;
    event.preventDefault();
    dismiss(true);
  });
  window.addEventListener("resize", () => dismiss());
  document.addEventListener("visibilitychange", reset);
  const overlays = new MutationObserver(() => {
    if (!intro.hidden) reset();
    else if (!decision.hidden) dismiss();
  });
  for (const element of [intro,decision]) overlays.observe(element,{attributes:true,attributeFilter:["hidden"]});
})();
