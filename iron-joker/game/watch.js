"use strict";

// Spectators receive public snapshots. They never enter the game controller,
// the local turn clock, gesture handlers or the private hand renderer.
window.TableWatch = (() => {
  const el = id => document.getElementById(id);
  const panel = el("watch");
  const board = el("watch-board");
  const scores = el("watch-players");
  const slots = [];
  let activeCode = "";
  let lastSnapshot = null;

  function hide() {
    if (!activeCode) return;
    panel.hidden = true;
    el("watch-content").hidden = true;
    slots.length = 0;
    board.replaceChildren();
    scores.replaceChildren();
    lastSnapshot = null;
    activeCode = "";
    TableCards.setDeck(TableOptions.deckId);
  }
  function slot() {
    const place = make("div", "watch-place");
    const print = make("div", "watch-card");
    const label = make("span", "watch-name");
    const caption = make("small");
    place.append(label, print, caption);
    board.append(place);
    const row = make("tr");
    const player = make("th");
    player.scope = "row";
    const tag = make("div", "watch-person");
    const portrait = make("span", "watch-avatar");
    const image = new Image();
    image.alt = "";
    portrait.append(image);
    const identity = make("div");
    const name = make("span");
    const role = make("small");
    identity.append(name, role);
    tag.append(portrait, identity);
    player.append(tag);
    const bid = make("td"), won = make("td"), points = make("td");
    row.append(player, bid, won, points);
    scores.append(row);
    return {place,print,label,caption,row,image,name,role,bid,won,points};
  }
  function setPortrait(node, player, human) {
    const tile = human ? -1 : portraitTiles.indexOf(player.name);
    if (tile >= 0) {
      node.style.transform = "translate(" + -25*(tile%4) + "%," + -25*Math.floor(tile/4) + "%)";
      node.src = "art/bot-portraits.webp";
    } else {
      node.style.transform = "";
      node.src = human ? TableAvatars.url(player.avatar) : originalPortraits.get(player.name) || "art/seat-0.webp";
    }
    node.classList.toggle("watch-crop", tile >= 0);
  }
  function paintSeat(view, room, seat) {
    const player = view.players[seat];
    const ui = slots[seat];
    const human = view.humanSeats.includes(seat) || player.takenOver;
    const winner = view.phase === "lottery" ? view.firstDealer : view.winner;
    const active = !room.paused && view.turn === seat;
    ui.place.classList.toggle("watch-turn", active);
    ui.row.classList.toggle("watch-turn", active);
    ui.place.classList.toggle("watch-winner", winner === seat);
    const person = [player.name, player.avatar, human].join("|");
    if (ui.person !== person) {
      ui.person = person;
      ui.name.textContent = ui.label.textContent = player.name;
      ui.label.title = player.name;
      setPortrait(ui.image, player, human);
    }
    const absent = human && !player.takenOver && room.seats?.[seat]?.online === false;
    ui.row.classList.toggle("is-offline",absent);
    const role = !human || player.takenOver ? "Бот" : absent ? "Офлайн" : "";
    ui.role.textContent = [seat === view.dealer ? "Сдаёт" : "", role].filter(Boolean).join(" · ");
    ui.role.hidden = !ui.role.textContent;
    ui.bid.textContent = player.bid == null ? "…" : player.bid === 0 ? "—" : player.bid;
    ui.won.textContent = player.won;
    ui.won.dataset.result = player.bid == null ? "" : player.won > player.bid ? "over" : player.won < player.bid ? "under" : "exact";
    ui.points.textContent = scoreText(player.points);

    // Keep the four places fixed in seat order, including empty places while
    // a trick is in progress. Never read or render a player's hand.
    const lottery = view.phase === "lottery";
    const played = lottery ? view.lottery.filter(play => play.seat === seat).at(-1)
      : view.trick.find(play => play.seat === seat) || (view.earlyHigh?.seat === seat ? view.earlyHigh : null);
    const id = played?.card?.id || "";
    if (ui.card !== id) {
      ui.card = id;
      ui.print.replaceChildren(...(id ? [face(played.card)] : []));
    }
    const declaration = played?.mode ? jokerModes[played.mode] + (Number.isInteger(played.suit) ? " " + signs[played.suit] : "") : "";
    ui.caption.textContent = declaration || (active ? view.phase === "bid" ? "Заказ" : view.phase === "trump" ? "Выбор" : "Ход"
      : winner === seat ? lottery ? "Сдаёт" : "Взятка" : "");
  }
  function outcome(view) {
    const p = view.players;
    if (view.format === "pairs") {
      const pair = [p[0].points+p[2].points,p[1].points+p[3].points];
      if (pair[0] === pair[1]) return "Ничья";
      const i = pair[0] > pair[1] ? 0 : 1;
      return "Победители · " + p[i].name + " и " + p[i+2].name;
    }
    const best = Math.max(...p.map(v => v.points));
    const leaders = p.filter(v => v.points === best);
    return (leaders.length > 1 ? "Первое место делят " : "Победитель · ") + leaders.map(v => v.name).join(", ");
  }
  function balance(view) {
    if (!["play","trick"].includes(view.phase) || view.players.some(p => p.bid == null)) return "";
    const delta = view.count - view.players.reduce((n,p) => n + p.won + Math.max(0, p.bid - p.won), 0);
    if (!delta) return "Оставшихся взяток как раз";
    const n = Math.abs(delta);
    const one = n%10 === 1 && n%100 !== 11;
    if (delta < 0) return one ? "Не хватает одной взятки" : "Не хватает " + n + " взяток";
    if (one) return n + " лишняя взятка";
    return n + (n%10 >= 2 && n%10 <= 4 && (n%100 < 12 || n%100 > 14) ? " лишние взятки" : " лишних взяток");
  }
  function paint(view, room) {
    window.DealLights?.watch(view);
    TableCards.setDeck(view.deckId);
    if (!slots.length) for (let i=0;i<4;i++) slots.push(slot());
    for (let i=0;i<4;i++) paintSeat(view, room, i);
    const name = seat => view.players[seat]?.name || "";
    const phase = view.phase;
    const current = name(view.turn);
    el("watch-round").textContent = phase === "lottery" ? "Жеребьёвка" : "Пулька " + view.set + " · Сдача " + (view.round % 4 + 1);
    el("watch-trump").textContent = phase === "lottery" ? "До первого туза" : phase === "trump" ? "Выбор козыря"
      : Number.isInteger(view.trump) ? "Козырь · " + namedSuit(view.trump) : "Без козыря";
    const reason = {
      lottery:"Первым сдаёт " + name(view.firstDealer),
      reveal:"Показ козыря", trump:"Выбирает козырь · " + current, bid:"Заказывает · " + current,
      play:"Ходит · " + current, trick:"Взятка · " + name(view.winner),
      round:"Сдача завершена", end:"Партия завершена"
    };
    const substitute = room.seats?.[view.turn]?.online === false;
    el("watch-action").textContent = room.paused ? "Ждём возвращения игроков" :
      substitute ? "Ходит бот · " + current : reason[phase] || "Раздача";
    const lead = view.trick[0];
    const detail = phase === "end" ? outcome(view)
      : phase === "lottery" ? "Первая карта на столе · " + cardLabel(view.lottery[0].card)
      : phase === "reveal" && view.indicator ? "Открытая карта · " + cardLabel(view.indicator)
      : lead?.mode && (phase === "play" || phase === "trick") ? jokerDeclaration(lead, true, view.trump).instruction
      : phase === "play" || phase === "trick" ? "Взятка " + (view.players.reduce((n,p) => n+p.won,0) + (phase === "play" ? 1 : 0)) + " из " + view.count
      : sets[view.set-1];
    el("watch-detail").textContent = [detail, balance(view)].filter(Boolean).join(" · ");
    const teams = el("watch-teams");
    teams.hidden = view.format !== "pairs";
    if (!teams.hidden) {
      teams.textContent = [0,1].map(i => name(i) + " и " + name(i+2) + " · " +
        scoreText(view.players[i].points + view.players[i+2].points)).join("\n");
    }
    el("watch-content").hidden = false;
  }
  function render(update, issue = "") {
    const {room,view,status} = update;
    if (!room?.spectator) return;
    if (activeCode !== room.code) {
      hide();
      activeCode = room.code;
      el("watch-code").textContent = "Стол " + activeCode;
      window.scrollTo(0,0);
    }
    const entering = panel.hidden;
    panel.hidden = false;
    document.body.dataset.screen = "watch";
    el("setup").hidden = el("restart").hidden = el("game").hidden = true;
    if (entering) el("watch-exit").focus({preventScroll:true});
    const connected = status === "ready" && navigator.onLine !== false;
    const state = el("watch-connection");
    state.dataset.live = String(connected && !!view && !room.paused && view.phase !== "end");
    state.textContent = navigator.onLine === false ? "Нет сети" : status === "reconnecting" ? "Восстанавливаем связь…"
      : status === "connecting" || (connected && !view) ? "Подключаемся…" : connected ? room.paused ? "Пауза" : view.phase === "end" ? "Итоги" : "В эфире" : "Нет связи";
    const feedback = el("watch-feedback");
    feedback.textContent = issue || update.error || (!connected && !entering && status === "reconnecting" ? "Ждём обновления стола." : "");
    feedback.hidden = !feedback.textContent;
    el("watch-retry").hidden = !update.error && !issue || status === "connecting" || status === "reconnecting" || navigator.onLine === false;
    if (!view) return;
    const key = [room.matchNumber,room.gameRevision,room.revision,room.paused,view.phase,view.round,view.turn,room.seats.map(s=>s?.online)].join("|");
    if (key !== lastSnapshot || room.gameRevision == null) {
      paint(view, room);
      lastSnapshot = key;
    }
  }
  return {render, hide};
})();
