// Artwork uses a 100 × 146 plate so the corner indices and the picture scale together.
window.TableCards = (() => {
  "use strict";

  const suitNames = ["пики", "червы", "трефы", "бубны"];
  const rankNames = {11: "В", 12: "Д", 13: "К", 14: "Т"};
  const ranksSpoken = {11: "Валет", 12: "Дама", 13: "Король", 14: "Туз"};
  const suitPaths = [
    "M8 0C6.5 2.7.5 6.6.5 10.1c0 3.9 4.7 5.2 6.7 2.4-.2 2-1.1 3.3-2.6 4.4h6.8c-1.5-1.1-2.4-2.4-2.6-4.4 2 2.8 6.7 1.5 6.7-2.4C15.5 6.6 9.5 2.7 8 0Z",
    "M8 16.4C5.7 13.9.4 9.5.4 5.6.4.7 5.7-.7 8 3.1 10.3-.7 15.6.7 15.6 5.6c0 3.9-5.3 8.3-7.6 10.8Z",
    "M8 .2a4.2 4.2 0 0 0-3.1 7c-3.2-1.3-5.9 1.5-4.6 4.6 1.1 2.8 4.6 3.5 6.8 1.1-.2 1.9-1.2 3.1-2.7 4h7.2c-1.5-.9-2.5-2.1-2.7-4 2.2 2.4 5.7 1.7 6.8-1.1 1.3-3.1-1.4-5.9-4.6-4.6A4.2 4.2 0 0 0 8 .2Z",
    "M8 .1 15.3 8.6 8 17.1.7 8.6Z"
  ];
  const pipRows = {
    6: [[35,33], [65,33], [35,73], [65,73], [35,113], [65,113]],
    7: [[35,33], [65,33], [50,53], [35,73], [65,73], [35,113], [65,113]],
    8: [[35,33], [65,33], [50,53], [35,73], [65,73], [50,93], [35,113], [65,113]],
    9: [[35,33], [65,33], [35,59], [65,59], [50,73], [35,87], [65,87], [35,113], [65,113]],
    10: [[35,33], [65,33], [50,46], [35,59], [65,59], [35,87], [65,87], [50,100], [35,113], [65,113]]
  };
  const plates = new Map();
  const ink = "#263237";
  const paper = "#fff8e6";
  const gold = "#deab58";
  const red = "#b84149";
  const teal = "#458891";
  const skin = "#f4d8ac";

  function pip(suit, x, y, scale = 1, invert = false) {
    return '<path transform="translate(' + x + ' ' + y + ') rotate(' + (invert ? 180 : 0) +
      ') scale(' + scale + ') translate(-8 -8.5)" d="' + suitPaths[suit] + '"/>';
  }

  function lozenge(x, y, size, color) {
    return '<path fill="' + color + '" stroke="none" d="M' + x + ' ' + (y-size) +
      'l' + (size*.7) + ' ' + size + ' ' + (-size*.7) + ' ' + size +
      ' ' + (-size*.7) + ' ' + (-size) + 'Z"/>';
  }

  // Each court has a different profile, headdress and attribute. The angled coat
  // hem leaves space for its inverted counterpart, as on a double-ended pack.
  function royalHalf(rank, suit) {
    const robe = suit === 1 || suit === 3 ? red : teal;
    let portrait;
    if (rank === 13) {
      portrait = `
        <path fill="${gold}" d="M68 35l2-7 2 7-1 24h-2Z"/>
        <path fill="${red}" d="M66 59h8v3h-8z"/><path fill="${gold}" d="M69 62h2v8h-2z"/>
        <path fill="${ink}" d="M38 43q1-12 13-11 13 0 13 12l-3 15-6 7-17-7Z"/>
        <path fill="${skin}" d="M40 43h14l4 4 2 6-4 1-1 6-8 2-7-8Z"/>
        <path fill="${gold}" d="m36 33 5 4 2-8 6 6 4-8 4 8 7-4-3 11-24 1Z"/>
        <path fill="${red}" d="m38 41 23-1-.3 3-22 .9Z"/>
        <path fill="${ink}" d="M37 46q5 1 7 9 2-3 5-3l8 3-5 2 4 1q-2 7-8 9-9-5-11-12Z"/>
        <path fill="none" stroke="${gold}" d="m40 52 3 6m2-2 2 7m3-5 1 4"/>
        <path fill="none" d="M49 47q3-2 6 0m-4 1h2"/>`;
    } else if (rank === 12) {
      portrait = `
        <path fill="none" stroke="#477461" stroke-width="1.7" d="M34 68q-4-10-4-18m2 12q-6-3-7-8 6 1 7 8Z"/>
        <path fill="${red}" d="M30 50q-7 0-6-5l4-1q-1-5 3-5l3 4q5-1 5 3-3 5-9 4Z"/>
        <circle cx="31" cy="46" r="2" fill="${gold}"/>
        <path fill="${robe}" d="M42 43q1-12 12-12 10 0 13 11l1 20-10 5-15-6Z"/>
        <path fill="${gold}" d="M42 40l-1-9 6 4 5-8 4 7 7-6 1 10Z"/>
        <path fill="${skin}" d="M57 42q-3 5-12 4l-1 4-3 4 4 1 2 5 5 1 2 5 8-4-5-6Z"/>
        <path fill="${ink}" d="M56 39q6 0 8 7l1 11-4 7-5-3q3-3 4-8-4-1-4-6-6 0-11-3Z"/>
        <path fill="none" d="m44 49 6-.6m-5.5 2h2m-2 6h3"/>
        <circle cx="58.5" cy="53.5" r="1.6" fill="${gold}"/>`;
    } else {
      portrait = `
        <path fill="${gold}" d="M66 69l2-28 3-7 2 7-5 29Z"/>
        <path fill="${ink}" d="M38 47q-1-9 8-13 12-3 15 7l-2 13-7 8-13-5Z"/>
        <path fill="${skin}" d="M43 43l12-1 3 4 1 4 4 3-4 1-1 5-6 2 1 3-8-1-2-9Z"/>
        <path fill="${robe}" d="M35 41q2-9 12-10 6-2 12 3l2 5-6 4-16 2Z"/>
        <path fill="${gold}" d="m37 42 21-4 3 2-3 3-18 3Z"/>
        <path fill="${red}" d="M41 39q-11-1-11-12 9 0 13 10Z"/>
        <path fill="none" stroke="${paper}" d="m33 30 9 9"/>
        <path fill="${ink}" d="M39 45l7-.8-.8 10-2-.7-1 5-4-6Z"/>
        <path fill="none" d="m51 47 5 .4m-3 1.6h1.7m1 8 2 .3"/>`;
    }

    return `
      <g stroke="${ink}" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round">
        ${portrait}
        <path fill="${robe}" d="m40 59 10 6 9-6 7 5 7 9-46 5 4-12Z"/>
        <path fill="${gold}" d="m39 60 17 11-6 3-16-11Z"/>
        <path fill="${paper}" d="m58 60 5 3-22 13-6 .8Z"/>
        <path fill="none" stroke="${gold}" d="m28 74 7-6m25 2 4-4 6 6"/>
        ${lozenge(53,68,2.1,red)}${lozenge(42,73.5,1.8,red)}
      </g>`;
  }

  function court(rank, suit) {
    const half = royalHalf(rank, suit);
    return `
      <rect x="23.5" y="23.5" width="53" height="99" rx="2" fill="#f3e8cd" stroke="#aa8b50" stroke-width=".8"/>
      <rect x="26" y="26" width="48" height="94" rx="1" fill="none" stroke="#bfa167" stroke-width=".5"/>
      ${half}<g transform="rotate(180 50 73)">${half}</g>
      <path d="m26 77.5 48-9" fill="none" stroke="${gold}" stroke-width="1.8"/>`;
  }

  function ace(suit) {
    let leaves = "";
    for (let i = 0; i < 5; i++) {
      leaves += '<path transform="rotate(' + i*13 + ' 50 72)" d="M26 86q-7-2-7-8 5 1 7 8Zm0 0q1-5 5-7 0 5-5 7Z"/>';
    }
    return `
      <g fill="#c69d59"><g>${leaves}</g><g transform="translate(100 0) scale(-1 1)">${leaves}</g></g>
      <g fill="none" stroke="#af8749" stroke-width=".9"><path d="M44 97Q17 86 23 62m33 35q27-11 21-35"/></g>
      ${pip(suit,50,73,2.25)}${lozenge(50,101,2.6,gold)}${lozenge(50,45,2.6,gold)}`;
  }

  function joker() {
    const half = `
      <g stroke="${ink}" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.35">
        <path fill="${teal}" d="M36 56q-4-18-13-12 4-14 16-5 6 6 9 12Z"/>
        <path fill="${red}" d="M42 53q-2-21 7-29 12-4 14 8-9-7-10 20Z"/>
        <path fill="${gold}" d="M52 51q8-16 18-11 7 3 6 12-6-7-11-2l-7 6Z"/>
        <g fill="${gold}"><circle cx="23" cy="45" r="2.2"/><circle cx="64" cy="33" r="2.2"/><circle cx="76" cy="53" r="2.2"/></g>
        <path fill="${skin}" d="M38 54q8-7 18-3l4 5 3 5-4 2-3 5-7 2-9-6Z"/>
        <path fill="${ink}" d="m38 56 6 3 4 1 6-5 5 1-5 4-6 3-7-1Z"/>
        <path d="m47 65 7-.8q-2 3-5 2.2" fill="${red}" stroke="none"/>
        <path fill="${paper}" d="m34 63 10 2 6 5 8-6 6-2-2 9-12 5-11-4Z"/>
        <path fill="${red}" d="m33 66 8 5 9 2 13-6 9 5-46 10Z"/>
        <path fill="${teal}" d="m33 69 6 4-9 5Z"/>
        <path d="m39 53 7-3 11-.1 2 3-11 .2-9 3Z" fill="${gold}"/>
      </g>`;
    return `<path fill="#f8efd9" stroke="#c6a665" stroke-width=".8" d="m50 19 29 28v53l-29 27-29-27V47Z"/>
      ${half}<g transform="rotate(180 50 73)">${half}</g>
      <path d="m26 81 47-11" stroke="${gold}" stroke-width="1.4"/>`;
  }

  function indexArt(card, rank) {
    const jokerCard = card.suit === -1;
    const corner = jokerCard
      ? '<path d="M13.5 7q.5 8 7.5 10-7 1.5-7.5 10Q12 19 6 17q6-2 7.5-10Z"/>' +
        '<text x="13" y="39" text-anchor="middle" font-size="12" font-weight="800">Дж</text>'
      : '<text class="rank-index" x="14" y="25" text-anchor="middle" font-size="' + (String(rank).length > 1 ? 21 : 25) +
        '" font-weight="700"></text>' + pip(card.suit,14,35.8,.72);
    return corner + '<g transform="rotate(180 50 73)">' + corner + '</g>';
  }

  function svg(fragment) {
    const template = document.createElement("template");
    template.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" class="card-print" viewBox="0 0 100 146" aria-hidden="true" focusable="false" fill="currentColor">' + fragment + '</svg>';
    return template.content.firstElementChild;
  }

  function face(card, rank) {
    const key = card.suit + "-" + rank;
    if (!plates.has(key)) {
      let art;
      if (card.suit === -1) art = joker();
      else if (card.rank === 14) art = ace(card.suit);
      else if (card.rank >= 11) art = court(card.rank,card.suit);
      else art = pipRows[card.rank].map(([x,y]) => pip(card.suit,x,y,1.14,y>73)).join("");
      const plate = svg(art + indexArt(card,rank));
      for (const index of plate.querySelectorAll(".rank-index")) index.textContent = rank;
      plates.set(key,plate);
    }
    return plates.get(key).cloneNode(true);
  }

  function create(card, {interactive = false, label, rank} = {}) {
    const node = document.createElement(interactive ? "button" : "span");
    node.className = "card";
    node.dataset.cardId = card.id;
    if (interactive) node.type = "button";
    else node.setAttribute("role","img");
    if (card.suit === 1 || card.suit === 3) node.classList.add("red");
    if (card.suit === -1) node.classList.add("joker");
    node.setAttribute("aria-label", label || (card.suit === -1 ? "Джокер" : (ranksSpoken[card.rank] || card.rank) + ", " + suitNames[card.suit]));
    node.append(face(card,rank || rankNames[card.rank] || card.rank));
    return node;
  }

  function back() {
    const node = document.createElement("span");
    node.className = "card card-back";
    node.setAttribute("role","img");
    node.setAttribute("aria-label","Рубашка карты");
    if (!plates.has("back")) {
      let pattern = "";
      for (let y = 12; y <= 134; y += 14) {
        for (let x = 10; x <= 90; x += 16) {
          pattern += '<path d="m' + x + ' ' + y + ' 5 6-5 6-5-6Z"/>';
        }
      }
      plates.set("back",svg(`
        <rect x="3" y="3" width="94" height="140" rx="5" fill="#952d3a"/>
        <g fill="none" stroke="#f4d0b1" opacity=".7" stroke-width=".95">${pattern}</g>
        <rect x="6" y="6" width="88" height="134" rx="4" fill="none" stroke="#f4d9b8" stroke-width="1.4"/>
        <g fill="#952d3a" stroke="#f0c894"><path d="m50 38 24 35-24 35-24-35Z" stroke-width="2"/><path d="m50 45 19 28-19 28-19-28Z" stroke-width=".8"/></g>
        <path d="M50 54q2 15 12 19-10 4-12 19-2-15-12-19 10-4 12-19Z" fill="#f3d9b0"/>
        <circle cx="50" cy="73" r="3" fill="#952d3a"/>`));
    }
    node.append(plates.get("back").cloneNode(true));
    return node;
  }

  return Object.freeze({create, back});
})();
