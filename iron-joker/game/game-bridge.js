// Classic script between avatars.js and app.js. The original controller
// owns all card handling, rules, animation and room lifecycle.
(() => {
  "use strict";
  const el = id => document.getElementById(id);
  const settingsKey = "iron-joker.club-settings";
  const statsKey = "iron-joker.club-stats";
  function get(key) {
    try { return ClubStore.getItem(key); } catch { return null; }
  }
  function put(key, value) {
    try { ClubStore.setItem(key, value); } catch {}
  }
  function read(key) {
    try {
      const obj = JSON.parse(get(key));
      if (obj && typeof obj === "object" && !Array.isArray(obj)) return obj;
    } catch {}
    return {};
  }
  function patch(changes) {
    put(settingsKey, JSON.stringify({...read(settingsKey), ...changes}));
  }
  const opts = read(settingsKey);
  const route = new URL(location.href).searchParams;
  const mode = route.get("club");
  const invitation = Boolean(route.get("room")?.trim());
  const clean = s => typeof s === "string" ? Array.from(s.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "").trim()).slice(0,24).join("") : "";
  const nick = clean(opts.nick || opts.nickname) || clean(get("iron-joker.nickname")) || (mode === "bots" && !invitation ? "Игрок" : "");
  const validFace = n => Number.isInteger(n) && n >= 0 && n < 19;
  const validFormat = v => v === "solo" || v === "pairs";
  const optionsKey = "iron-joker.table-options";
  const table = read(optionsKey);
  // Set these before app.js creates the controls. A saved game keeps its
  // own deck, rules and difficulty, independently of future preferences.
  if (nick) put("iron-joker.nickname", nick);
  if (JokerGame.difficulties.includes(opts.difficulty)) put("iron-joker.bot-difficulty", opts.difficulty);
  if (JokerGame.penalties.includes(opts.penalty)) table.penalty = opts.penalty;
  if (JokerGame.deckIds.includes(opts.deckId)) table.deckId = opts.deckId;
  if (table.deckId || table.penalty) put(optionsKey, JSON.stringify(table));
  if (opts.vibe === false) {
    const impact = TableFeedback.impact;
    TableFeedback.impact = (slam, haptics, mode) => impact(slam, false, mode);
  }

  // Keep the 0.6.4 portrait selector and the SVG fallback for older invitations.
  // The lookup only receives human portrait IDs, never a bot's atlas position.
  let portrait = validFace(opts.avatar) ? opts.avatar : 0;
  const avatarKey = n => "face" + n;
  const originalURL = TableAvatars.url;
  TableAvatars.url = id => typeof id === "string" && /^face(?:[0-9]|1[0-8])$/.test(id) ? "/iron-joker/faces/" + id.slice(4) + ".jpg" : originalURL(id);
  Object.defineProperty(TableAvatars, "selected", {get: () => avatarKey(portrait)});
  const grid = el("avatar-catalog").querySelector(".avatar-grid");
  const previews = document.querySelectorAll("[data-choose-avatar]");
  function paintAvatar() {
    for (const preview of previews) {
      preview.querySelector("img").src = TableAvatars.url(TableAvatars.selected);
      preview.setAttribute("aria-label", "Выбрать аватар. Сейчас — портрет " + (portrait + 1));
    }
    for (const tile of grid.children) tile.setAttribute("aria-pressed", String(tile.dataset.avatarId === TableAvatars.selected));
  }
  grid.replaceChildren(...Array.from({length:19}, (_, i) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.dataset.avatarId = avatarKey(i);
    tile.setAttribute("aria-label", "Портрет " + (i + 1));
    const image = new Image(76,76);
    image.alt = "";
    image.loading = "lazy";
    image.src = TableAvatars.url(tile.dataset.avatarId);
    tile.append(image);
    tile.addEventListener("click", () => {
      portrait = i;
      patch({avatar:i});
      paintAvatar();
      el("avatar-catalog").close();
    });
    return tile;
  }));
  paintAvatar();

  // Only finalised deals enter the counters. The save travels separately.
  let creditedId="", creditedDeals=0;
  function credit(view, id) {
    const rows = view?.history;
    if (!rows?.length || !view.humanSeats?.includes(0)) return;
    if (creditedId===id && creditedDeals===rows.length) return;
    const stats = read(statsKey);
    const marks = stats.credited && typeof stats.credited === "object" ? stats.credited : {};
    const previous = marks[id] || 0;
    if (previous >= rows.length) {
      creditedId=id; creditedDeals=rows.length;
      return;
    }
    for (const key of ["played","hits","taken","points","matches"]) {
      if (!Number.isFinite(stats[key])) stats[key] = 0;
    }
    for (const row of rows.slice(previous)) {
      const {won,bid} = row.players[0];
      stats.played++;
      stats.hits += Number(won === bid);
      stats.taken += won;
      stats.last = [won === bid, won, bid];
    }
    const total = rows[rows.length-1].players[0].points;
    stats.points += total - (rows[previous-1]?.players[0].points || 0);
    if (rows.length === view.totalRounds) {
      stats.matches++;
      stats.best = Number.isFinite(stats.best) ? Math.max(stats.best,total) : total;
    }
    delete marks[id];
    stats.credited = {...Object.fromEntries(Object.entries(marks).slice(-31)), [id]:rows.length};
    put(statsKey, JSON.stringify(stats));
    window.ClubAccount?.saveGame?.();
  }
  function watchScores() {
    const nativeSave = window.storeGame;
    const soloKey = "iron-joker.club-solo";
    let key = get(soloKey) || "solo:previous";
    let match = state, pendingId;
    window.storeGame = function() {
      // The first successful save may come several turns after the lottery.
      if (match !== state && state.phase === "lottery") {
        match = state;
        pendingId = "solo:" + Date.now().toString(36);
      }
      if (!nativeSave(pendingId)) return false;
      if (pendingId) { key = pendingId; pendingId = null; }
      credit(state,key);
      window.ClubAccount?.saveGame?.();
      return true;
    };
    window.TableRooms.on(({room,view}) => {
      if (room && !room.spectator && view) credit(view, "room:" + room.code + ":" + (room.matchNumber ?? 1));
    });
  }

  let goingHome = false;
  function home() {
    if (goingHome) return;
    goingHome = true;
    window.ClubShell?.depart("home");
    location.replace("/iron-joker/");
  }
  function rememberSettings() {
    const room = document.body.dataset.screen === "room";
    const option = name => document.querySelector('input[name="' + (room ? "room-" : "") + name + '"]:checked')?.value;
    const format = option("format");
    const updated = {penalty:TableOptions.penalty, deckId:TableOptions.deckId, difficulty:option("difficulty")};
    if (validFormat(format)) updated.format = format;
    patch(updated);
  }
  function launch() {
    const screen = () => document.body.dataset.screen;
    const restart = el("restart-dialog");
    const start = el("start");
    watchScores();
    el("player-nick").value = el("room-nick").value = nick;
    if (validFormat(opts.format)) {
      for (const prefix of ["","room-"]) {
        const input = document.querySelector('input[name="' + prefix + 'format"][value="' + opts.format + '"]');
        input.checked = true;
      }
      updateTableSettings();
    }
    document.addEventListener("change", event => {
      if (/^(room-)?(format|penalty|difficulty)$/.test(event.target.name)) rememberSettings();
    });
    el("deck-catalog").addEventListener("close",rememberSettings);
    el("room-form").addEventListener("submit", () => {
      const name = clean(get("iron-joker.nickname"));
      if (name) patch({nick:name});
    });
    // The controller briefly switches to lobby when it opens a room.
    // Wait for that synchronous transition to finish before navigating.
    let enteringBots = mode === "bots";
    function handleScreen() {
      if (screen() === "lobby" && !restart.open) return home();
      if (enteringBots && screen() === "game" && !state?.online) {
        enteringBots = false;
        window.ClubShell?.dive?.();
      }
      if (screen() === "game" && !state?.online) {
        const url = new URL(location.href);
        if (url.searchParams.get("club") !== "solo") {
          url.searchParams.set("club","solo");
          history.replaceState(history.state, "", url);
        }
      }
    }
    new MutationObserver(handleScreen).observe(document.body,{attributes:true,attributeFilter:["data-screen"]});
    restart.addEventListener("close",handleScreen);
    const code = route.get("room")?.trim().toUpperCase();
    if (invitation && mode === "resume" && window.TableRooms?.saved(code)?.code === code) {
      // The main action names the exact seat. Never fall through to a solo
      // game or to some other room when this invitation has expired.
      window.TableRoomUI.resumeSaved(code);
    } else if (invitation || route.get("friends") === "1" || mode === "friends") {
      // rooms-ui.js has already opened the requested invite when present.
      if (screen() === "lobby") el("friends-open").click();
    } else if (mode === "solo" || mode === "resume") {
      if (state && !state.online && state.phase !== "end") {
        state.players[0].avatar = TableAvatars.selected;
        if (nick) state.players[0].name = nick;
        enterGame();
        present();
      }
    } else if (mode === "bots") {
      // Native confirmation protects an existing solo save.
      start.click();
    }
    handleScreen();
  }
  document.addEventListener("DOMContentLoaded",launch,{once:true});
})();
