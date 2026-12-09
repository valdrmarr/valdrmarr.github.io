// The ledger shows the recorded deals, including any cut made at the end of a set.
const GameScoreSheet = (() => {
  "use strict";
  const romans = ["I", "II", "III", "IV"];
  const hundreds = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 1, maximumFractionDigits: 2, useGrouping: false
  });

  function node(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
  }
  function heading(row, text, span, scope) {
    const th = node("th", "", text);
    th.colSpan = span;
    th.scope = scope;
    row.append(th);
    return th;
  }
  function header(table, view, names) {
    const columns = document.createElement("colgroup");
    columns.append(node("col", "round-column"));
    names.forEach(() => columns.append(node("col","bid-column"), node("col","score-column")));
    table.append(columns);
    const head = table.createTHead();
    const players = head.insertRow();
    const cards = heading(players, "Карт", 1, "col");
    cards.rowSpan = 2;
    names.forEach((name, seat) => {
      const title = heading(players, name, 2, "colgroup");
      if (seat === view.dealer) {
        const dealer = node("span", "sheet-dealer", "D");
        dealer.title = "Сдающий";
        dealer.setAttribute("aria-label", "Сдающий");
        title.append(dealer);
      }
    });
    const labels = head.insertRow();
    names.forEach(() => {
      heading(labels, "З.", 1, "col").title = "Заказ взяток";
      heading(labels, "Очки", 1, "col");
    });
  }
  function writeScore(cell, player, name, text, cut = false) {
    cell.title = name + " · заказ " + player.bid + " · взято " + player.won + " · очки " + text;
    if (cut) {
      cell.append(node("del", "cut-score", text));
      cell.title += " · вычеркнуто по премии";
      cell.setAttribute("aria-label", cell.title);
    } else if (player.delta < 0 && player.won === 0 && player.bid > 0) {
      const mark = node("span", "ledger-bar");
      mark.setAttribute("aria-hidden", "true");
      cell.append(mark);
      cell.title = "Штанга · " + cell.title;
      cell.setAttribute("aria-label", cell.title);
    } else cell.textContent = text;
  }
  function roundLine(body, view, record, round, cuts, names) {
    const row = body.insertRow();
    const current = round === view.round && view.phase !== "lottery";
    if (current) row.className = "current-deal";
    const first = heading(row, String(view.count), 1, "row");
    first.setAttribute("aria-label", "Сдача " + (round % 4 + 1) + ", по " + view.count + " карт");
    names.forEach((name, seat) => {
      const player = record ? record.players[seat] : current ? view.players[seat] : null;
      const bid = row.insertCell();
      bid.className = "ledger-bid";
      if (player && player.bid !== null) {
        bid.textContent = player.bid === 0 ? "—" : player.bid;
        bid.title = name + " · заказ " + player.bid;
      }
      const cell = row.insertCell();
      if (!record) return;
      const text = String(player.delta).replace("-", "−");
      writeScore(cell, player, name, text, cuts.some(cut => cut.seat === seat && cut.round === round));
    });
  }
  function totalLine(body, scores, cumulative, premium) {
    const row = body.insertRow();
    row.className = cumulative ? "ledger-cumulative" : "ledger-subtotal";
    const label = cumulative ? "Всего" : "Итог";
    heading(row, label, 1, "row");
    scores.forEach((points, seat) => {
      const winner = premium?.winner === seat;
      if (!cumulative) {
        const marker = row.insertCell();
        marker.className = "ledger-mark";
        marker.textContent = winner ? "⊗" : "×";
        marker.setAttribute("aria-label", winner ? "Премия" : "Итог пульки");
      }
      const value = row.insertCell();
      if (cumulative) value.colSpan = 2;
      value.textContent = hundreds.format(points / 100).replace("-", "−");
      value.title = points + " очк.";
      value.setAttribute("aria-label", label + " " + points + " очков");
    });
  }
  function pairLine(body, teams, subtotal, cumulative) {
    const roundPoints = TableFormat.teamTotals(subtotal);
    const matchPoints = TableFormat.teamTotals(cumulative);
    const row = body.insertRow();
    row.className = "ledger-pairs";
    heading(row, "Пары", 1, "row");
    teams.forEach((team, i) => {
      const cell = row.insertCell();
      cell.colSpan = 4;
      cell.append(node("strong", "pair-name", team.name));
      const stats = node("dl", "pair-stats");
      for (const [label, value] of [["За пульку", roundPoints[i]], ["Всего", matchPoints[i]]]) {
        const stat = node("div");
        stat.append(node("dt", "", label), node("dd", "", scoreText(value)));
        stats.append(stat);
      }
      cell.append(stats);
    });
  }
  function ranks(table, view, names) {
    const footer = table.createTFoot();
    const labels = footer.insertRow();
    heading(labels, "", 1, "col");
    names.forEach(name => heading(labels, name, 2, "colgroup"));
    const places = footer.insertRow();
    const final = view.phase === "end";
    heading(places, final ? "Место" : "Сейчас", 1, "row").title = final ? "Личное место по итогам партии" : "Текущее личное место";
    // Both seat indices rotate in a guest's view; their order from the first dealer stays fixed.
    const first = view.firstDealer ?? view.hostSeat ?? 0;
    const order = view.players.map((_, offset) => (first + offset) % view.players.length);
    order.sort((a, b) => view.players[b].points - view.players[a].points);
    names.forEach((name, seat) => {
      const points = view.players[seat].points;
      const place = order.indexOf(seat) + 1;
      const td = places.insertCell();
      td.colSpan = 2;
      if (final && place === 1) {
        const crown = node("span", "ledger-crown", "♛");
        crown.setAttribute("aria-hidden", "true");
        td.append(crown);
      }
      td.append(node("b", "", romans[place - 1]));
      const label = name + ", личное место " + place + ", " + points + " очков";
      td.setAttribute("aria-label", label);
      td.title = label;
    });
  }
  function render(table, view, names, setNames) {
    table.replaceChildren();
    header(table, view, names);
    let cumulative = names.map(() => 0);
    const teams = view.format === "pairs" ? TableFormat.teamResults(view) : null;
    for (let set = 1; set <= setNames.length; set++) {
      const records = view.history.filter(deal => deal.set === set);
      const body = table.createTBody();
      body.id = "sheet-set-" + set;
      if (set > view.set) body.classList.add("future-set");
      const group = body.insertRow();
      group.className = "ledger-group";
      const title = heading(group, "Пулька " + set + " · " + setNames[set-1], 9, "rowgroup");
      const premium = records.at(-1)?.premium;
      if (premium) title.append(node("span", "premium-name", "Премия · " + names[premium.winner]));
      const cuts = premium?.cuts || [];
      for (let n = 0; n < 4; n++) roundLine(body, view, records[n], (set-1)*4+n, cuts, names);
      if (!records.length) continue;
      const last = records.at(-1);
      const matchScores = last.players.map(player => player.points);
      const subtotal = matchScores.map((points, seat) => points - cumulative[seat]);
      cumulative = matchScores;
      if (records.length === 4) {
        totalLine(body, subtotal, false, premium);
        totalLine(body, cumulative, true);
      }
      if (teams) pairLine(body, teams, subtotal, cumulative);
    }
    if (view.history.length || view.phase === "end") ranks(table, view, names);
  }
  function scrollToSet(view) {
    const scroller = document.getElementById("sheet-scroll");
    const table = document.getElementById("history");
    const target = document.getElementById("sheet-set-" + view.set);
    if (!target || !scroller) return;
    const offset = target.getBoundingClientRect().top - table.getBoundingClientRect().top;
    scroller.scrollTop = Math.max(0, offset - table.tHead.getBoundingClientRect().height);
  }
  return {render, scrollToSet, writeScore};
})();
