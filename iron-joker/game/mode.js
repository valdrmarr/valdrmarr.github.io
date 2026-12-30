// Match presentation shared by the table, lobby and score sheet.
const TableFormat = (() => {
  "use strict";
  const teams = [[0, 2], [1, 3]];
  let stopIntro;
  let activeIntro;
  const extraReadingTime = 500;
  const introImages = new Map();
  const introDecodes = new WeakMap();
  const requestFrame = fn => window.TableFrames?.request ? window.TableFrames.request(fn) : requestAnimationFrame(fn);
  const cancelFrame = id => window.TableFrames?.cancel ? window.TableFrames.cancel(id) : cancelAnimationFrame(id);


  // Begin fetching while the lobby or the previous set is still on screen.
  // Keep the actual image node so showing it never starts a second request.
  function prepareIntro(set, priority = "low") {
    if (!introImages.has(set)) {
      const image = new Image();
      image.alt = "";
      image.decoding = "async";
      image.fetchPriority = priority;
      introImages.set(set, image);
      image.onerror = () => {
        if (introImages.get(set) === image) introImages.delete(set);
      };
      image.src = "art/round-" + set + ".webp";
      // Warm the original image during the preceding scene. Keep only the
      // in-flight Promise. A discarded bitmap can be decoded again on demand.
      if (typeof image.decode === "function") {
        try {
          const work = Promise.resolve(image.decode()).catch(()=>{}).finally(()=>introDecodes.delete(image));
          introDecodes.set(image,work);
        } catch { /* Use the load/validity checks at presentation time. */ }
      }
    }
    return introImages.get(set);
  }

  async function decodedIntro(set) {
    const image = prepareIntro(set, "high");
    image.fetchPriority = "high";
    // Safari can reject decode() on an otherwise valid image. Accept a
    // successful load as well, but never present a broken image.
    if (image.decode) {
      try { await (introDecodes.get(image) || image.decode()); } catch { /* Check the actual load below. */ }
    }
    if (!image.complete) {
      await new Promise(resolve => {
        image.addEventListener("load", resolve, {once:true});
        image.addEventListener("error", resolve, {once:true});
      });
    }
    return image.naturalWidth ? image : null;
  }

  prepareIntro(1, "high");
  for (const file of ["bot-portraits", "seat-0", "seat-1", "seat-2", "seat-3"]) {
    const portrait = new Image();
    portrait.fetchPriority = "low";
    portrait.src = "art/" + file + ".webp";
    portrait.decode?.().catch(() => {});
  }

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
      case 2: return "Игрок слева от сдающего смотрит первые три карты и выбирает масть или игру без козыря.";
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
      case 2: return "По первым трём картам выбирают масть или игру без козыря.";
      case 3: return "Три взятки +" + JokerGame.elephantReward() + " · Штанга −" + view.penalty;
      case 4: return "Четыре раздачи без козыря.";
      case 5: return JokerGame.rotatingTrumps.map(suit => signs[suit]).join("  →  ");
    }
  }

  function dealerLine(view) {
    return view.dealer === 0 ? "Первым сдаёте вы" : "Первым сдаёт " + view.players[view.dealer].name;
  }

  function animateIntro(cover, base, signal) {
    const duration = base + extraReadingTime;
    function fade(element, stops) {
      // Extend the fully visible part only. Preserve both original fades.
      const keys = stops.map(([offset,opacity]) => ({
        offset:(offset * base + (offset > .5 ? extraReadingTime : 0)) / duration,
        opacity, easing:"ease-in-out"
      }));
      TableMotion.animateArtwork(element,keys,{duration},signal);
    }
    const artwork = cover.querySelector(".intro-art");
    const theme = getComputedStyle(artwork);
    const positions = [
      {transform:theme.getPropertyValue("--art-start").trim()},
      {transform:theme.getPropertyValue("--art-end").trim()}
    ];
    fade(cover.querySelector(".intro-light"),[[0,0],[.20,1],[.76,1],[1,0]]);
    fade(cover.querySelector(".intro-panel"),[[0,0],[.12,0],[.29,1],[.72,1],[.91,0],[1,0]]);
    TableMotion.animateArtwork(artwork, positions, {duration,easing:"cubic-bezier(0,0,.58,1)"},signal);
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
    cover.querySelector(".intro-number").textContent = number;
    cover.querySelector(".intro-title").textContent = title;
    cover.querySelector(".intro-rule").textContent = introRule(view);
    const opening = set === 1 ? "Партия началась. " + dealerLine(view) + ". " : "";
    $("set-announcement").textContent = opening + "Пулька " + set + ". " + title + ". " + rulesFor(set, view);
    const base = TableMotion.gameDuration(1450);
    activeIntro = new Promise(resolve => {
      let priorFocus, timer, sceneTimer, frame, closed = false;
      const motion = new AbortController();
      function revealTable() {
        clearTimeout(sceneTimer);
        const prepare = prepareTable;
        prepareTable = null;
        prepare?.();
      }
      function motionChanged() {
        if (TableMotionPrefs.reduced()) {
          motion.abort();
          revealTable();
        }
      }
      function finish(restoreFocus) {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        clearTimeout(sceneTimer);
        if (frame != null) cancelFrame(frame);
        const hadFocus = document.activeElement === cover;
        cover.onclick = null;
        cover.hidden = true;
        window.removeEventListener("tablemotionchange",motionChanged);
        motion.abort();
        stopIntro = null;
        activeIntro = null;
        resolve();
        if (restoreFocus && hadFocus) {
          try {
            const target = priorFocus !== document.body && priorFocus?.getClientRects().length ? priorFocus : $("set-help");
            target.focus({preventScroll:true});
          } catch { /* The focus target was detached during navigation. */ }
        }
      }
      stopIntro = () => finish(false);
      function skip() {
        if (closed) return;
        cover.onclick = null;
        clearTimeout(timer);
        timer = setTimeout(() => finish(true), 150);
        try {
          revealTable();
          if (TableMotionPrefs.reduced()) { finish(true); return; }
          TableMotion.animateArtwork(cover,[{opacity:1},{opacity:0}],{duration:150,easing:"cubic-bezier(0,0,.58,1)"},motion.signal);
        } catch { finish(true); }
      }
      function show(image) {
        // A cancelled or timed-out request must not replace a later cover.
        if (motion.signal.aborted || priorFocus) return;
        if (frame != null) cancelFrame(frame);
        frame = null;
        clearTimeout(timer);
        // A broken compositor or focus operation must not block this turn.
        timer = setTimeout(() => finish(true), base + extraReadingTime);
        priorFocus = document.activeElement || document.body;
        const art = cover.querySelector(".intro-art");
        art.textContent = "";
        if (image) art.append(image);
        cover.hidden = false;
        cover.onclick = skip;
        window.addEventListener("tablemotionchange",motionChanged);
        const reduced = TableMotionPrefs.reduced();
        // Change the underlying table only once the old layout is in shadow.
        sceneTimer = setTimeout(revealTable, reduced ? 0 : base * .36);
        try {
          if (!document.querySelector("dialog[open]")) cover.focus({preventScroll:true});
        } catch { /* WebView may have relinquished focus. */ }
        try { if (!reduced) animateIntro(cover,base,motion.signal); }
        catch { /* Leave the full static title readable until the exit timer. */ }
        // Avoid retaining five decoded scenes on small phones. A cancelled
        // scene must not evict a replacement while it is being prepared.
        for (const n of introImages.keys()) {
          if (n !== set && n !== set + 1) introImages.delete(n);
        }
        if (set < 5) prepareIntro(set + 1);
      }
      // A stalled connection gets the engraved fallback for the full duration.
      let decoded = null;
      timer = setTimeout(() => show(decoded), 1500);
      decodedIntro(set).then(image => {
        if (closed || priorFocus) return;
        decoded = image;
        frame = requestFrame(() => { frame = null; show(image); });
      }, () => show(null));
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
    if (view.phase === "lottery") prepareIntro(1, "high");
    else if (view.set < 5) prepareIntro(view.set + 1);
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
