// Match presentation shared by the table, lobby and score sheet.
const TableFormat = (() => {
  "use strict";
  const teams = [[0, 2], [1, 3]];
  let stopIntro;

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

  function introduce(set, view) {
    const cover = $("set-intro");
    const title = sets[set - 1];
    const rule = rulesFor(set, view);
    cover.querySelector(".intro-number").textContent = "Пулька " + set + " / 5";
    cover.querySelector(".intro-title").textContent = title;
    cover.querySelector(".intro-rule").textContent = set === 3 ?
      "Три взятки · +" + JokerGame.elephantReward() + "     Штанга · −" + view.penalty :
      JokerGame.rotatingTrumps.map(suit => signs[suit]).join("   →   ");
    $("set-announcement").textContent = "Пулька " + set + ". " + title + ". " + rule;
    const duration = TableMotion.gameDuration(1450);
    cover.style.setProperty("--intro-duration", duration + "ms");
    cover.hidden = false;
    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(timer);
        cover.hidden = true;
        stopIntro = null;
        resolve();
      };
      const timer = setTimeout(finish, duration);
      stopIntro = finish;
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
    const heading = view.phase === "end" ? resultTitle(results) : "Очки пар";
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

  return {teamTotals, teamResults, resultTitle, showPlayers, showDetails, introduce, cancelIntro: () => stopIntro?.(), paint};
})();
