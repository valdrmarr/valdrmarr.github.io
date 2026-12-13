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
  function columnOrder(view) {
    // The host's column stays on the left even when the board is viewed from a guest's seat.
    return view.players.map((_, column) => ((view.hostSeat ?? 0) + column) % view.players.length);
  }
  function header(table, view, columns) {
    const group = document.createElement("colgroup");
    group.append(node("col", "round-column"));
    columns.forEach(() => group.append(node("col","bid-column"), node("col","score-column")));
    table.append(group);
    const head = table.createTHead();
    const players = head.insertRow();
    const cards = heading(players, "Карт", 1, "col");
    cards.rowSpan = 2;
    columns.forEach(({name, seat}) => {
      const title = heading(players, "", 2, "colgroup");
      const nick = node("span", "sheet-nick", name);
      nick.title = name;
      title.append(nick);
      if (seat === view.dealer) {
        const dealer = node("span", "sheet-dealer", "D");
        dealer.title = "Сдающий";
        dealer.setAttribute("aria-label", "Сдающий");
        title.append(dealer);
      }
    });
    const labels = head.insertRow();
    columns.forEach(() => {
      heading(labels, "З.", 1, "col").title = "Заказ взяток";
      heading(labels, "Очки", 1, "col");
    });
  }
  function writeScore(cell, player, name, text, {cutBy, bonus} = {}) {
    cell.title = name + " · заказ " + player.bid + " · взято " + player.won + " · очки " + text;
    if (cutBy !== undefined) {
      cell.append(node("del", "cut-score", text));
      cell.title += " · вычёркивает " + cutBy;
      cell.setAttribute("aria-label", cell.title);
    } else if (bonus > 0) {
      const base = player.delta - bonus;
      cell.append(node("strong", "premium-total", text), node("small", "premium-math", base + " + " + bonus));
      cell.title = name + " · " + base + " за сдачу + " + bonus + " премии = " + player.delta;
      cell.setAttribute("aria-label", cell.title);
    } else if (player.delta < 0 && player.won === 0 && player.bid > 0) {
      const mark = node("span", "ledger-bar");
      mark.setAttribute("aria-hidden", "true");
      cell.append(mark);
      cell.title = "Штанга · " + cell.title;
      cell.setAttribute("aria-label", cell.title);
    } else cell.textContent = text;
  }
  function roundLine(body, view, record, round, premium, columns) {
    const row = body.insertRow();
    const current = round === view.round && view.phase !== "lottery";
    if (current) row.className = "current-deal";
    const first = heading(row, String(view.count), 1, "row");
    first.setAttribute("aria-label", "Сдача " + (round % 4 + 1) + ", по " + view.count + " карт");
    columns.forEach(({name, seat}) => {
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
      const cut = premium?.cuts.some(item => item.seat === seat && item.round === round);
      writeScore(cell, player, name, text, {
        cutBy: cut ? view.players[premium.cutter ?? premium.winner].name : undefined,
        bonus: record.premium?.winner === seat ? record.premium.bonus : undefined
      });
    });
  }
  function totalLine(body, scores, cumulative, premium, columns) {
    const row = body.insertRow();
    row.className = cumulative ? "ledger-cumulative" : "ledger-subtotal";
    const label = cumulative ? "Всего" : "Итог";
    heading(row, label, 1, "row");
    columns.forEach(({seat}) => {
      const points = scores[seat];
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
  function ranks(table, view, columns) {
    const footer = table.createTFoot();
    const labels = footer.insertRow();
    heading(labels, "", 1, "col");
    columns.forEach(({name}) => heading(labels, name, 2, "colgroup"));
    const places = footer.insertRow();
    const final = view.phase === "end";
    heading(places, final ? "Место" : "Сейчас", 1, "row").title = final ? "Личное место по итогам партии" : "Текущее личное место";
    // Both seat indices rotate in a guest's view; their order from the first dealer stays fixed.
    const first = view.firstDealer ?? view.hostSeat ?? 0;
    const order = view.players.map((_, offset) => (first + offset) % view.players.length);
    order.sort((a, b) => view.players[b].points - view.players[a].points);
    columns.forEach(({name, seat}) => {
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
    const columns = columnOrder(view).map(seat => ({seat, name:names[seat]}));
    header(table, view, columns);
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
      if (premium) {
        const note = node("span", "premium-name");
        note.append(node("span", "", "Премия · " + names[premium.winner]));
        if (premium.cutter !== undefined && (premium.cuts.length || premium.cutter !== premium.winner)) {
          const role = premium.cuts.length ? "Вычёркивает" : "Право вычеркнуть";
          note.append(node("span", "", role + " · " + names[premium.cutter]));
        }
        if (premium.qualifiers?.length > 2) {
          const details = "Все четыре заказа выполнили " + premium.qualifiers.map(seat => names[seat]).join(", ") + ".";
          note.title = details;
          note.append(node("span", "sr", details));
        }
        title.append(note);
      }
      for (let n = 0; n < 4; n++) roundLine(body, view, records[n], (set-1)*4+n, premium, columns);
      if (!records.length) continue;
      const last = records.at(-1);
      const matchScores = last.players.map(player => player.points);
      const subtotal = matchScores.map((points, seat) => points - cumulative[seat]);
      cumulative = matchScores;
      if (records.length === 4) {
        totalLine(body, subtotal, false, premium, columns);
        totalLine(body, cumulative, true, null, columns);
      }
      if (teams) pairLine(body, teams, subtotal, cumulative);
    }
    if (view.history.length || view.phase === "end") ranks(table, view, columns);
  }
  function scrollToSet(view) {
    const scroller = document.getElementById("sheet-scroll");
    const table = document.getElementById("history");
    const target = document.getElementById("sheet-set-" + view.set);
    if (!target || !scroller) return;
    const offset = target.getBoundingClientRect().top - table.getBoundingClientRect().top;
    scroller.scrollTop = Math.max(0, offset - table.tHead.getBoundingClientRect().height);
  }
  return {render, scrollToSet, writeScore, columnOrder};
})();
