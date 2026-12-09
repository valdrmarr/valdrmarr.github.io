// Match presentation shared by the table, lobby and score sheet.
const TableFormat = (() => {
  "use strict";
  const teams = [[0, 2], [1, 3]];
  let stopIntro;
  let activeIntro;

  function teamTotals(points) {
    return teams.map(([first, second]) => points[first] + points[second]);
  }

  function teamResults(view) {
    const points = teamTotals(view.players.map(player => player.points));
    return teams.map((seats, i) => {
      const [a, b] = seats.map(i => view.players[i]);
      const members = [a.name, b.name];
      return {
        members, name: members.join(" + "),
        won: a.won + b.won,
        bid: a.bid === null || b.bid === null ? null : a.bid + b.bid,
        delta: a.delta + b.delta,
        points: points[i]
      };
    });
  }

  function resultTitle([us, them]) {
    if (us.points === them.points) return "Ничья между парами";
    return us.points > them.points ? "Ваша пара победила" : "Победили " + them.members.join(" и ");
  }

  function rulesFor(set, view) {
    switch (set) {
      case 1: return "Козырь покажет открытая карта. Если это джокер, играем без козыря.";
      case 2: return "Игрок слева от сдающего выбирает козырь по первым трём картам.";
      case 3: return "Каждый заказывает три. Ровно три взятки приносят " + JokerGame.elephantReward().toLocaleString("ru-RU") + " очков. Штанга −" + view.penalty + ".";
      case 4: return "Все четыре раздачи играем без козыря.";
      case 5: return "Козырь меняется каждую раздачу. Порядок мастей — " +
        JokerGame.rotatingTrumps.map(suit => TableSuits.signs[suit] + " " + TableSuits.names[suit]).join(", ") + ".";
    }
  }

  function showDetails(view) {
    $("intro-number").textContent = "Пулька " + view.set + " / 5";
    $("intro-title").textContent = sets[view.set - 1];
    $("intro-rule").textContent = rulesFor(view.set, view);
    openDialog("set-details");
  }

  function introRule(view) {
    switch (view.set) {
      case 1: return "Козырь покажет открытая карта.";
      case 2: return "По первым трём картам выбирают одну из четырёх мастей.";
      case 3: return "Три взятки +" + JokerGame.elephantReward() + " · Штанга −" + view.penalty;
      case 4: return "Четыре раздачи без козыря.";
      case 5: return JokerGame.rotatingTrumps.map(suit => signs[suit]).join("  →  ");
    }
  }

  function dealerLine(view) {
    return view.dealer === 0 ? "Первым сдаёте вы" : "Первым сдаёт " + view.players[view.dealer].name;
  }

  function animateIntro(cover, duration, signal) {
    function fade(element, stops) {
      const keys = stops.map(([offset,opacity]) => ({offset,opacity,easing:"ease-in-out"}));
      TableMotion.animateArtwork(element,keys,{duration},signal);
    }
    fade(cover.querySelector(".intro-light"),[[0,0],[.20,1],[.76,1],[1,0]]);
    fade(cover.querySelector(".intro-panel"),[[0,0],[.12,0],[.29,1],[.72,1],[.91,0],[1,0]]);
    const artwork = cover.querySelector(".intro-art");
    const theme = getComputedStyle(artwork);
    TableMotion.animateArtwork(artwork,[
      {transform:theme.getPropertyValue("--art-start").trim()},
      {transform:theme.getPropertyValue("--art-end").trim()}
    ],{duration,easing:"cubic-bezier(0,0,.58,1)"},signal);
    for (const card of document.querySelectorAll(".lottery-pile .lottery-card")) {
      fade(card,[[0,1],[.07,1],[.34,0],[1,0]]);
    }
  }

  function introduce(view, prepareTable) {
    stopIntro?.();
    const cover = $("set-intro");
    const set = view.set;
    const title = sets[set - 1];
    cover.dataset.set = set;
    const number = "Пулька " + set + " / 5";
    cover.querySelector(".intro-number").textContent = set === 1 ? "Партия началась · " + number : number;
    cover.querySelector(".intro-title").textContent = title;
    cover.querySelector(".intro-rule").textContent = introRule(view);
    const opening = set === 1 ? "Партия началась. " + dealerLine(view) + ". " : "";
    $("set-announcement").textContent = opening + "Пулька " + set + ". " + title + ". " + rulesFor(set, view);
    const duration = TableMotion.gameDuration(1450);
    const priorFocus = document.activeElement;
    cover.hidden = false;
    if (!document.querySelector("dialog[open]")) cover.focus({preventScroll:true});
    activeIntro = new Promise(resolve => {
      // Change the underlying table only once the old layout is in shadow.
      const reduced = TableMotionPrefs.reduced();
      const motion = new AbortController();
      if (!reduced) animateIntro(cover,duration,motion.signal);
      function revealTable() {
        clearTimeout(sceneTimer);
        prepareTable?.();
        prepareTable = null;
      }
      const sceneTimer = setTimeout(revealTable, reduced ? 0 : duration * .36);
      function motionChanged() {
        if (TableMotionPrefs.reduced()) {
          motion.abort();
          revealTable();
        }
      }
      window.addEventListener("tablemotionchange",motionChanged);
      function finish(restoreFocus) {
        clearTimeout(timer);
        clearTimeout(sceneTimer);
        const hadFocus = document.activeElement === cover;
        cover.onclick = null;
        cover.hidden = true;
        window.removeEventListener("tablemotionchange",motionChanged);
        motion.abort();
        stopIntro = null;
        activeIntro = null;
        if (restoreFocus && hadFocus) {
          const target = priorFocus?.getClientRects().length && priorFocus !== document.body ? priorFocus : $("set-help");
          target.focus({preventScroll:true});
        }
        resolve();
      }
      let timer = setTimeout(() => finish(true), duration);
      stopIntro = () => finish(false);
      cover.onclick = () => {
        revealTable();
        if (TableMotionPrefs.reduced()) { finish(true); return; }
        cover.onclick = null;
        clearTimeout(timer);
        TableMotion.animateArtwork(cover,[{opacity:1},{opacity:0}],{duration:150,easing:"cubic-bezier(0,0,.58,1)"},motion.signal);
        timer = setTimeout(() => finish(true), 150);
      };
    });
  }

  function paintTrack(view) {
    const track = $("suit-track");
    track.hidden = view.set !== 5;
    if (track.hidden) return;
    if (!track.children.length) {
      for (const suit of JokerGame.rotatingTrumps) {
        const mark = make("li", "rotation-suit", signs[suit]);
        mark.setAttribute("aria-label", suits[suit]);
        track.append(mark);
      }
    }
    const current = view.round % 4;
    [...track.children].forEach((mark, i) => {
      mark.classList.toggle("past", i < current);
      if (i === current) mark.setAttribute("aria-current", "step");
      else mark.removeAttribute("aria-current");
    });
  }

  function showPlayers(view) {
    const results = teamResults(view);
    $("game").dataset.format = view.format;
    seatViews.forEach(({nameLabel, profile}, seat) => {
      nameLabel.textContent = view.players[seat].name;
      const portrait = profile.querySelector(".avatar img");
      const team = seat % 2;
      const prefix = team === 0 ? "Ваша пара" : "Соперники";
      const label = view.format === "pairs" ? prefix + " — " + results[team].name : "";
      portrait.alt = label;
      portrait.title = label;
    });
    document.querySelectorAll("[data-team-name]").forEach(node => {
      node.textContent = results[Number(node.dataset.teamName)].name;
      node.title = node.textContent;
    });
  }

  function paint(view) {
    const pairs = view.format === "pairs";
    $("team-hud").hidden = !pairs;
    $("set-help").hidden = view.phase === "lottery";
    paintTrack(view);
    $("sheet-team-result").hidden = !pairs;
    if (!pairs) return;
    const results = teamResults(view);
    const heading = view.phase === "end" ? resultTitle(results) : "Общий счёт пар";
    if ($("sheet-pairs-title").textContent !== heading) $("sheet-pairs-title").textContent = heading;
    results.forEach((team, i) => {
      const side = i === 0 ? "us" : "them";
      const points = scoreText(team.points);
      for (const id of ["team-" + side + "-points", "sheet-" + side + "-points"]) {
        const total = $(id);
        if (total.textContent !== points) total.textContent = points;
      }
      const value = team.won + " / " + (team.bid ?? "…");
      const counter = $("team-" + side);
      if (counter.textContent !== value) counter.textContent = value;
      counter.title = team.bid === null ? "Ожидаем заказы обоих партнёров" : "Взято " + team.won + " из " + team.bid + " заказанных";
    });
  }

  return {teamTotals, teamResults, resultTitle, showPlayers, showDetails, dealerLine, introduce,
    get activeIntro() { return activeIntro; }, cancelIntro: () => stopIntro?.(), paint};
})();
