// The ledger shows the recorded deals, including any cut made at the end of a set.
const GameScoreSheet = (() => {
  "use strict";
  const romans = ["I", "II", "III", "IV"];
  const hundreds = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 1, maximumFractionDigits: 2, useGrouping: false
  });

  // Original single-stroke lettering for the scores and signatures. Each entry
  // is the pen advance and pen path on a 22-unit line. The sheet needs no font
  // download. Keep the actual text in the cell for selection and screen readers.
  const letters = {
    "0": [12, "M7 3C3 2 0 11 2 15S10 16 10 8Q10 2 6 3"],
    "1": [9, "M1 8Q4 6 6 3Q5 11 6 17"],
    "2": [12, "M1 7C3 2 9 1 10 5C11 9 5 13 1 17Q5 16 11 17"],
    "3": [11, "M1 5Q6 2 9 3Q8 6 4 9C13 7 11 17 4 17Q1 17 0 15"],
    "4": [12, "M5 3Q4 6 1 12L11 11M9 5L8 17"],
    "5": [11, "M10 3L3 3L2 9C10 5 13 13 7 16Q3 18 0 15"],
    "6": [12, "M9 3C5 3 0 10 2 15C4 19 10 16 10 12C10 8 6 7 2 12"],
    "7": [12, "M1 4Q5 3 11 3Q6 11 5 17M3 10L10 9"],
    "8": [12, "M6 9C-4 14 4 20 9 16C14 12 3 9 2 6C1 1 11 1 10 5Q10 7 6 9"],
    "9": [12, "M10 5C9 1 3 2 2 7C1 13 7 12 10 6Q10 13 5 17"],
    "×": [12, "M1 3L10 17M11 3L1 17"],
    "⊗": [16, "M4 5L12 15M11 5L4 14M8 3C-1 2 -1 18 8 17C17 17 17 1 7 3"],
    "+": [12, "M1 10L11 10M6 5L6 15"],
    "−": [11, "M1 10L10 10"], "—": [11, "M1 11L10 10"],
    ",": [4, "M2 16L1 20"], ".": [5, "M2 16L2 17"],
    " ": [6, ""], "_": [11, "M0 18H10"], "·": [6, "M3 10V11"],
    "А": [14, "M0 17Q3 11 8 2Q10 10 13 17M3 12L12 11"],
    "Б": [12, "M11 3L2 3L2 17C15 17 12 7 2 10"],
    "В": [13, "M2 3L2 17M0 4C13 -2 14 7 3 9C15 7 15 18 1 17"],
    "Г": [11, "M2 17L2 4Q6 3 11 3"],
    "Д": [15, "M0 20L0 16L14 16L14 20M2 16C5 11 5 7 5 4L11 3L11 16"],
    "Е": [11, "M10 3L2 4L2 17L11 16M2 10L9 9"],
    "Ё": [11, "M10 4L2 5L2 17L11 16M2 10L9 9M4 1V2M8 1V2"],
    "Ж": [18, "M1 3L6 10L0 17M6 10L12 10M9 3L9 17M17 3L12 10L18 17"],
    "З": [12, "M1 5C8 0 15 5 4 9C15 8 11 18 4 17Q1 17 0 15"],
    "И": [14, "M2 3L2 17Q7 12 12 3L12 17"],
    "Й": [14, "M2 4L2 17Q7 12 12 4L12 17M4 1Q7 5 10 1"],
    "К": [13, "M2 3L2 17M12 3Q8 8 2 10Q7 9 12 17"],
    "Л": [14, "M0 16Q2 18 3 15L8 3Q10 11 13 17"],
    "М": [17, "M1 17L3 3L8 14L14 3L16 17"],
    "Н": [14, "M2 3L2 17M12 3L12 17M2 10Q7 9 12 9"],
    "О": [15, "M8 3C0 2 -1 17 6 17C15 18 16 1 7 3"],
    "П": [14, "M2 17L2 4L12 3L12 17"],
    "Р": [12, "M2 4L2 17M0 5C13 -3 16 11 2 11"],
    "С": [13, "M11 6C11 0 2 3 1 10C0 18 8 19 12 14"],
    "Т": [13, "M0 4L13 3M7 3L6 17"],
    "У": [13, "M1 3L7 12M12 3Q4 20 1 17"],
    "Ф": [16, "M8 2L8 18M9 5C-1 4 -2 15 8 14C17 14 17 4 8 5"],
    "Х": [13, "M1 3L12 17M12 3L1 17"],
    "Ц": [14, "M2 3L2 17L13 16L13 20M11 3L11 16"],
    "Ч": [13, "M2 3C1 12 5 11 11 9M11 3L11 17"],
    "Ш": [18, "M2 3L2 17L16 16L16 3M9 4L9 16"],
    "Щ": [19, "M2 3L2 17L18 16L18 20M9 4L9 16M16 3L16 16"],
    "Ъ": [14, "M0 4L4 3L4 17C17 17 15 7 4 10"],
    "Ы": [15, "M2 3L2 17C13 17 12 7 2 10M13 3L13 17"],
    "Ь": [12, "M2 3L2 17C14 17 13 7 2 10"],
    "Э": [13, "M1 6C3 1 11 2 11 10C11 17 4 19 1 14M5 10L11 10"],
    "Ю": [18, "M2 3L2 17M2 10L6 10M12 3C5 2 4 17 11 17C18 18 19 1 11 3"],
    "Я": [13, "M11 17L11 3C0 2 -2 12 10 10Q5 10 1 17"],
    "а": [11, "M8 9C6 4 0 11 1 15C2 19 7 15 8 8Q7 19 11 15"],
    "б": [11, "M10 2C7 5 2 2 1 13C0 19 9 18 9 12C9 7 4 7 1 13"],
    "в": [11, "M2 13C12 3 4 0 2 7C-2 20 9 19 9 13Q9 9 3 11"],
    "г": [9, "M0 11C4 5 10 8 4 12C-2 17 4 19 9 15"],
    "д": [11, "M8 9C6 4 0 11 1 15C2 19 7 15 8 8L8 18C7 24 -4 21 11 15"],
    "е": [10, "M1 13C10 12 10 6 5 8C-1 10 -1 21 10 15"],
    "ё": [10, "M1 13C10 12 10 6 5 8C-1 10 -1 21 10 15M3 4V5M7 4V5"],
    "ж": [15, "M0 8L5 12L0 17M5 12L10 12M7 8L7 17M14 8L10 12L15 17"],
    "з": [9, "M0 10C6 4 11 9 3 12C11 10 8 20 3 21C-1 22 -1 18 9 15"],
    "и": [11, "M2 8C-1 19 4 20 8 8Q7 20 11 15"],
    "й": [11, "M2 8C-1 19 4 20 8 8Q7 20 11 15M3 3Q5 7 8 3"],
    "к": [10, "M2 8L1 17M9 8Q7 11 2 12Q6 11 8 16L10 16"],
    "л": [11, "M0 15Q1 20 6 8Q8 20 11 15"],
    "м": [14, "M0 16L3 8L6 16L11 8Q11 19 14 15"],
    "н": [11, "M2 8L1 17M2 13L8 12M9 8Q7 20 11 15"],
    "о": [10, "M6 8C1 6 -1 17 4 17C9 17 10 7 5 8"],
    "п": [11, "M2 8L1 17C3 6 10 4 8 13Q7 19 11 15"],
    "р": [11, "M2 8L1 21M2 13C6 1 13 11 7 16Q5 18 2 16"],
    "с": [9, "M8 10C8 5 1 8 1 14Q1 20 9 15"],
    "т": [16, "M2 8L1 17C3 6 9 4 7 17C9 5 15 5 13 14Q12 19 16 15"],
    "у": [11, "M2 8C-1 19 4 19 8 8L7 17C6 24 -4 22 11 15"],
    "ф": [15, "M7 4L7 21M7 11C2 2 -3 18 6 16M7 13C10 1 19 17 8 16"],
    "х": [10, "M1 8L9 17M9 8L1 17"],
    "ц": [12, "M2 8C-1 19 4 20 8 8L8 16L11 16L10 20"],
    "ч": [10, "M2 8Q-1 15 8 12M8 8L7 17"],
    "ш": [16, "M2 8C-1 19 4 19 7 8C5 19 10 19 13 8Q12 20 16 15"],
    "щ": [17, "M2 8C-1 19 4 19 7 8C5 19 10 19 13 8L13 16L16 16L15 20"],
    "ъ": [12, "M0 8L4 8L4 17C13 17 12 10 4 12"],
    "ы": [13, "M2 8L1 17C10 17 9 10 2 12M11 8L10 17"],
    "ь": [10, "M2 8L1 17C11 17 10 10 2 12"],
    "э": [10, "M1 10C5 5 9 9 8 13Q7 19 0 16M3 12L8 12"],
    "ю": [14, "M2 8L1 17M2 13L5 12M10 8C4 6 3 17 8 17C14 17 14 7 9 8"],
    "я": [11, "M0 17L7 13C-1 14 0 7 9 8Q7 20 11 15"],
    "D": [14, "M2 3L2 17M0 4C16 -3 17 17 1 17"],
    "F": [11, "M10 3L2 4L2 17M2 10L9 9"],
    "G": [14, "M12 6C11 -1 2 3 1 10C0 18 12 20 12 10L7 10"],
    "I": [7, "M1 4L6 3M4 4L3 17M0 17L6 17"],
    "J": [11, "M9 3Q10 22 1 16"],
    "L": [11, "M2 3L2 17L11 16"],
    "N": [14, "M2 17L2 3L12 17L12 3"],
    "Q": [15, "M8 3C0 2 -1 17 6 17C15 18 16 1 7 3M8 13L14 19"],
    "R": [13, "M2 4L2 17M0 5C13 -3 16 11 3 10L12 17"],
    "S": [11, "M10 5C7 -2 -5 7 6 10C16 14 5 20 1 15"],
    "U": [14, "M2 3C-2 21 13 22 12 3"],
    "V": [14, "M1 3L6 17L13 3"],
    "W": [18, "M1 3L4 17L10 5L14 17L18 3"],
    "Y": [13, "M1 3L6 10L12 3M6 10L6 17"],
    "Z": [12, "M1 3L11 3L1 17L11 17"],
    "b": [10, "M2 3L1 16C3 6 10 6 9 13Q8 18 2 16"],
    "d": [11, "M8 9C6 4 0 11 1 15C2 19 7 15 9 3Q7 20 11 15"],
    "f": [8, "M8 4Q3 0 3 12L2 20M0 10L7 10"],
    "h": [11, "M2 3L1 17C3 6 10 4 8 13Q7 19 11 15"],
    "i": [5, "M2 8Q0 20 5 15M2 4V5"],
    "j": [5, "M3 8Q4 23 -1 20M3 4V5"],
    "k": [10, "M2 3L1 17M9 8L2 13L9 17"],
    "l": [5, "M2 3Q0 21 5 15"],
    "q": [10, "M8 9C6 4 0 11 1 15C2 19 7 15 8 8L8 21"],
    "r": [9, "M2 8L1 17Q3 6 9 9"],
    "s": [9, "M8 10C7 5 -3 10 4 12C13 15 4 19 1 16"],
    "t": [8, "M3 4Q0 22 8 15M0 9L7 9"],
    "v": [10, "M1 8L4 17L9 8"],
    "w": [15, "M1 8L4 17L8 8L10 17L15 8"],
    "z": [10, "M1 8L9 8L1 17L10 16"]
  };
  const aliases = {A:"А", B:"В", C:"С", E:"Е", H:"Н", K:"К", M:"М", O:"О", P:"Р", T:"Т",
    X:"Х", a:"а", c:"с", e:"е", g:"д", m:"т", n:"п", o:"о", p:"р", u:"и", x:"х", y:"у", "-":"−"};
  const svgNS = "http://www.w3.org/2000/svg";
  function ink(element, value, seed = 0, limit = Infinity) {
    const text = String(value);
    const glyphs = Array.from(text, ch => letters[aliases[ch] || ch]);
    // Unknown alphabets, emoji and punctuation keep their exact native rendering.
    if (!text || glyphs.some(glyph => !glyph)) { element.textContent = text; return; }
    const line = document.createElementNS(svgNS, "svg");
    line.setAttribute("class", "pen-line");
    line.setAttribute("aria-hidden", "true");
    let x = 1;
    function draw([width, path], i) {
      if (path) {
        const curve = document.createElementNS(svgNS, "path");
        const step = (seed * 7 + i * 5) % 11;
        const y = (step % 5 - 2) * .19;
        curve.setAttribute("d", path);
        curve.setAttribute("transform", "translate(" + (x + 3) + " " + y + ") skewX(" + (-10 - step * .4) + ")");
        line.append(curve);
      }
      x += width;
    }
    for (const [i, glyph] of glyphs.entries()) {
      if (x + glyph[0] > limit) {
        draw(letters["."], i);
        draw(letters["."], i + 1);
        break;
      }
      draw(glyph, i);
    }
    line.setAttribute("viewBox", "0 0 " + (x + 4) + " 22");
    line.setAttribute("width", (x + 4) / 22 + "em");
    element.replaceChildren(node("span", "sr", text), line);
  }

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
      const nick = node("span", "sheet-nick");
      ink(nick, name, seat, seat === view.dealer ? 85 : 103);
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
  function writeScore(cell, player, name, text, {cutBy, bonus, seed = 0} = {}) {
    cell.title = name + " · заказ " + player.bid + " · взято " + player.won + " · очки " + text;
    if (cutBy !== undefined) {
      const cut = node("del", "cut-score");
      ink(cut, text, seed);
      cell.append(cut);
      cell.title += " · вычёркивает " + cutBy;
      cell.setAttribute("aria-label", cell.title);
    } else if (bonus > 0) {
      const base = player.delta - bonus;
      const sum = node("strong", "premium-total");
      ink(sum, text, seed);
      cell.append(sum, node("small", "premium-math", base + " + " + bonus));
      cell.title = name + " · " + base + " за сдачу + " + bonus + " премии = " + player.delta;
      cell.setAttribute("aria-label", cell.title);
    } else if (player.delta < 0 && player.won === 0 && player.bid > 0) {
      const mark = node("span", "ledger-bar");
      mark.setAttribute("aria-hidden", "true");
      cell.append(mark);
      cell.title = "Штанга · " + cell.title;
      cell.setAttribute("aria-label", cell.title);
    } else ink(cell, text, seed);
  }
  function roundLine(body, view, record, round, premium, columns) {
    const row = body.insertRow();
    const current = round === view.round && view.phase !== "lottery";
    if (current) row.className = "current-deal";
    const first = heading(row, "", 1, "row");
    ink(first, view.count, round);
    first.setAttribute("aria-label", "Сдача " + (round % 4 + 1) + ", по " + view.count + " карт");
    columns.forEach(({name, seat}) => {
      const player = record ? record.players[seat] : current ? view.players[seat] : null;
      const bid = row.insertCell();
      bid.className = "ledger-bid";
      if (player && player.bid !== null) {
        ink(bid, player.bid === 0 ? "—" : player.bid, round + seat);
        bid.title = name + " · заказ " + player.bid;
        const count = record?.jokerCounts[seat];
        if (count) {
          const label = count === 2 ? "2 джокера" : "1 джокер";
          const dots = node("span", "ledger-jokers");
          dots.dataset.count = String(count);
          dots.setAttribute("role", "img");
          dots.setAttribute("aria-label", label);
          bid.title += " · " + label;
          bid.append(dots);
        }
      }
      const cell = row.insertCell();
      if (!record) return;
      const text = String(player.delta).replace("-", "−");
      const cut = premium?.cuts.some(item => item.seat === seat && item.round === round);
      writeScore(cell, player, name, text, {
        seed: round * 4 + seat,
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
        ink(marker, winner ? "⊗" : "×", seat);
        marker.setAttribute("aria-label", winner ? "Премия" : "Итог пульки");
      }
      const value = row.insertCell();
      if (cumulative) value.colSpan = 2;
      ink(value, hundreds.format(points / 100).replace("-", "−"), seat);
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
        const total = node("dd");
        ink(total, scoreText(value), i);
        stat.append(node("dt", "", label), total);
        stats.append(stat);
      }
      cell.append(stats);
    });
  }
  // Shared pen outlines for the sheet and its PNG. The common baseline
  // keeps all four numerals level, with the space above I reserved for the crown.
  const placeInk = [
    "M160 78Q173 77 177 79C182 82 180 87 176 87Q146 85 123 91Q128 93 125 100" +
    "C113 140 95 212 91 245Q115 244 145 236C155 232 158 242 149 243L64 257" +
    "C47 260 40 256 36 247Q35 241 40 241C45 243 41 249 52 249L85 246" +
    "C81 240 102 161 119 92C99 95 73 103 52 99Q46 96 53 91C92 91 126 80 160 78Z",
    "M176 65Q185 65 178 68L153 74C150 101 127 171 118 232Q119 234 124 232L170 226" +
    "Q175 227 171 229L119 241C118 254 110 256 107 244L78 250Q71 254 65 253L44 259" +
    "C37 260 35 252 45 249L67 242C74 206 95 135 110 83Q104 80 86 91Q75 105 68 95" +
    "C63 84 78 79 105 76Q118 71 176 65ZM142 76Q146 74 144 81C139 117 120 186 109 234" +
    "L77 240C81 205 105 124 119 82Q121 79 142 76Z",
    "M182 70L208 69Q213 71 206 73L176 77C172 94 122 199 128 236L190 231Q196 232 191 234" +
    "L92 248Q46 257 14 259Q5 255 14 249L38 245C42 190 70 132 86 89L59 94Q52 93 56 87" +
    "C68 79 148 72 182 70ZM164 78Q167 79 163 84C139 147 125 195 118 237L85 241" +
    "C86 206 113 144 134 96Q137 89 131 87Q127 87 125 95C110 143 84 187 75 242L48 244" +
    "C50 210 68 145 97 88Q103 84 164 78Z",
    "M159 67L196 68Q203 70 195 72Q148 72 119 77C128 109 118 146 118 190" +
    "C141 142 148 125 173 99Q176 98 172 104C148 137 129 191 115 218Q107 222 108 213" +
    "C110 169 123 114 108 79L83 84C83 113 61 164 47 242Q49 244 57 243L142 233" +
    "Q152 233 145 235C105 245 67 246 33 257C21 261 18 246 27 243L37 243" +
    "C46 203 81 114 73 85L45 92Q36 94 37 85C41 76 112 67 159 67Z"
  ];
  const crownInk =
    "M120 20C116 21 112 39 109 44C101 40 94 28 90 27Q86 26 88 39L96 68" +
    "Q97 73 110 72C121 71 123 66 136 66L146 37Q150 24 145 26L128 43" +
    "C125 38 124 28 123 22Q122 19 120 20ZM120 29L125 49Q126 52 129 49L141 37" +
    "L133 61C120 63 119 68 101 67Q94 52 92 36L104 47Q111 60 112 50Z" +
    "M116.6 9.5a5.1 5 0 1 0 10.2 0a5.1 5 0 1 0 -10.2 0ZM120 9.5a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0Z" +
    "M81.6 19.5a4.9 5.4 0 1 0 9.8 0a4.9 5.4 0 1 0 -9.8 0ZM84.8 19.5a1.7 1.8 0 1 0 3.4 0a1.7 1.8 0 1 0 -3.4 0Z" +
    "M143.4 20.6a5.3 4.7 0 1 0 10.6 0a5.3 4.7 0 1 0 -10.6 0ZM146.9 20.6a1.8 1.6 0 1 0 3.6 0a1.8 1.6 0 1 0 -3.6 0Z";

  function rankMark(place) {
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "ledger-rank");
    svg.setAttribute("viewBox", "0 0 220 266");
    svg.setAttribute("aria-hidden", "true");
    svg.dataset.place = String(place);
    const glyph = document.createElementNS(svgNS, "path");
    glyph.setAttribute("d", placeInk[place - 1]);
    svg.append(glyph);
    if (place === 1) {
      const crown = document.createElementNS(svgNS, "path");
      crown.setAttribute("class", "ledger-crown");
      crown.setAttribute("d", crownInk);
      svg.append(crown);
    }
    return svg;
  }
  function placeOrder(view) {
    // Both seat indices rotate in a guest's view; their order from the first dealer stays fixed.
    const first = view.firstDealer ?? view.hostSeat ?? 0;
    return view.players.map((_, offset) => (first + offset) % view.players.length)
      .sort((a, b) => view.players[b].points - view.players[a].points);
  }
  function ranks(table, view, columns) {
    const footer = table.createTFoot();
    const labels = footer.insertRow();
    heading(labels, "", 1, "col");
    columns.forEach(({name, seat}) => {
      const title = heading(labels, "", 2, "colgroup");
      title.title = name;
      ink(title, name, seat, 103);
    });
    const places = footer.insertRow();
    const final = view.phase === "end";
    places.className = "ledger-places";
    heading(places, "", 1, "row").append(node("span", "sr", final ? "Место" : "Сейчас"));
    const order = placeOrder(view);
    columns.forEach(({name, seat}) => {
      const points = view.players[seat].points;
      const place = order.indexOf(seat) + 1;
      const td = places.insertCell();
      td.colSpan = 2;
      td.append(node("span", "sr", romans[place - 1]), rankMark(place));
      const label = name + ", личное место " + place + ", " + points + " очков";
      td.setAttribute("aria-label", label);
      td.title = label;
    });
  }
  const lastEntries = new WeakMap();
  function render(table, view, names, setNames) {
    // Paint runs on every animation frame. Don't rebuild the handwriting when
    // only a played card or a timer changes. Ignore decks and hidden hands.
    const history = view.history.map(d => ({...d, jokerCounts:JokerGame.jokerCounts(d)}));
    const entries = JSON.stringify([view.set, view.round, view.count, view.format,
      view.dealer, view.hostSeat, view.firstDealer, view.phase === "lottery", view.phase === "end",
      names, setNames, view.players.map(p => [p.bid, p.points]),
      history.map(d => [d.set, d.round, d.players, d.premium, d.jokerCounts])]);
    if (lastEntries.get(table) === entries && table.tHead) return;
    const sheetTitle = document.getElementById("sheet-title");
    if (sheetTitle && !sheetTitle.querySelector("svg")) ink(sheetTitle, sheetTitle.textContent);
    table.replaceChildren();
    const columns = columnOrder(view).map(seat => ({seat, name:names[seat]}));
    header(table, view, columns);
    let cumulative = names.map(() => 0);
    const teams = view.format === "pairs" ? TableFormat.teamResults(view) : null;
    for (let set = 1; set <= setNames.length; set++) {
      const records = history.filter(deal => deal.set === set);
      const body = table.createTBody();
      body.id = "sheet-set-" + set;
      if (set > view.set) body.classList.add("future-set");
      const group = body.insertRow();
      group.className = "ledger-group";
      const title = heading(group, "", 9, "rowgroup");
      ink(title, "Пулька " + set + " · " + setNames[set-1], set);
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
    lastEntries.set(table, entries);
  }
  // On a fast touch display the scroll layer can be folded into the
  // paper while it leaves the top layer. Never suppress a swipe during
  // the entrance, including a reopen before the exit has finished.
  function onSheetToggle(event) {
    const scroller = document.getElementById("sheet-scroll");
    if (event.newState === "open") {
      scroller.style.removeProperty("overflow");
    } else if (window.TableFrames.highRefresh && document.documentElement.dataset.motion === "full" &&
        window.matchMedia("(pointer:coarse) and (hover:none) and (prefers-reduced-motion:no-preference)").matches &&
        scroller.offsetWidth === scroller.clientWidth && scroller.offsetHeight === scroller.clientHeight) {
      scroller.style.overflow = "hidden";
    }
  }
  function scrollToSet(view) {
    const scroller = document.getElementById("sheet-scroll");
    const table = document.getElementById("history");
    const target = document.getElementById("sheet-set-" + view.set);
    if (!target || !scroller) return;
    if (window.TableFrames?.highRefresh) {
      document.getElementById("sheet").addEventListener("beforetoggle",onSheetToggle);
    }
    // Measure in the ledger's layout coordinates, before its entrance tilt and scale.
    scroller.scrollTop = Math.max(0, target.offsetTop - table.tHead.offsetHeight);
  }
  return {render, scrollToSet, writeScore, columnOrder, placeOrder, rankMark, ink};
})();
