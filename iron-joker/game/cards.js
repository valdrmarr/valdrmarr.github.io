// Court portraits and both jester engravings are adapted from AustinGabriel's
// Public Domain Playing Cards (CC0 1.0; bonus jesters no. 1 and no. 3).
// https://github.com/AustinGabriel/Public-Domain-and-CC0-Playing-Cards/tree/3765067c32fcef42a30e87022332db729658e7cd
window.TableCards = (() => {
  "use strict";
  const suitNames = TableSuits.names;
  const rankNames = {11:"J", 12:"Q", 13:"K", 14:"A"};
  const cyrillicRanks = {11:"В", 12:"Д", 13:"К", 14:"Т"};
  const ranksSpoken = {11:"Валет", 12:"Дама", 13:"Король", 14:"Туз"};
  const suitPaths = [
    "M0-8.8C-1.6-5.8-7.5-2.2-7.5 2.2c0 3.8 4.6 5.3 6.7 2.2-.3 2-1.4 3.5-3.1 4.6h7.8C2.2 7.9 1.1 6.4.8 4.4c2.1 3.1 6.7 1.6 6.7-2.2C7.5-2.2 1.6-5.8 0-8.8Z",
    "M0 8.3C-2.1 5.8-7.6.9-7.6-3.2c0-4.9 5.3-6.1 7.6-2.2 2.3-3.9 7.6-2.7 7.6 2.2C7.6.9 2.1 5.8 0 8.3Z",
    "M-.8 4.4c-2.6 3.5-7 2.5-7.6-1.2-.6-3.8 2.5-6 5.8-4.4-3-3-1.2-7.5 2.6-7.5s5.6 4.5 2.6 7.5C5.9-2.8 9 .2 8.4 3.2c-.7 3.8-5.1 4.6-7.6 1.2.3 2 1.4 3.5 3.2 4.6h-8C-2.2 7.9-1.1 6.4-.8 4.4Z",
    "M0-9.2 7.3 0 0 9.2-7.3 0Z"
  ];
  const pips = {
    6:[[32,31],[68,31],[32,73],[68,73],[32,115],[68,115]],
    7:[[32,31],[68,31],[50,52],[32,73],[68,73],[32,115],[68,115]],
    8:[[32,31],[68,31],[50,52],[32,73],[68,73],[50,94],[32,115],[68,115]],
    9:[[32,31],[68,31],[32,59],[68,59],[50,73],[32,87],[68,87],[32,115],[68,115]],
    10:[[32,31],[68,31],[50,45],[32,59],[68,59],[32,87],[68,87],[50,101],[32,115],[68,115]]
  };
  const plates = new Map();
  const svgNS = "http://www.w3.org/2000/svg";
  const suitFiles = ["spades", "hearts", "clubs", "diamonds"];
  const liveCards = new WeakMap();
  const warm = new Map();
  let activeDeck = "default";
  let generation = 0, prepared = null;

  const backFile = deck => deck === "russian" ? "russian-back.webp" : deck + "-back.svg";
  const editionFor = deck => deck === "bee" ? "english" : deck;

  // Hold just this deck's decoded sheets. Starting in the lobby gives even
  // the first cards out of the pack a chance to paint in the same frame.
  function artwork(deck, preview) {
    const files = [];
    if (deck === "default" || (deck === "russian" && !preview)) files.push("art/classic-courts.webp?v=0.3.0");
    if (deck !== "default") {
      const base = "art/decks/" + editionFor(deck) + "-";
      const suits = preview ? preview.map(i=>suitFiles[i]) : suitFiles;
      files.push("art/decks/" + backFile(deck), ...suits.map(suit => base + suit + ".webp"));
      if (!preview && deck !== "russian") files.push(base + "joker-black.webp", base + "joker-red.webp");
    }
    return files;
  }

  function preload(src, cache) {
    if (cache?.has(src)) return cache.get(src).loaded;
    const image = new Image();
    image.decoding = "async";
    if (!cache) image.fetchPriority = "low";
    image.src = src;
    const decoded = image.decode ? image.decode() : new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
    });
    const loaded = decoded.then(() => true, () => {
      // Keep the vector indices usable on failure. Retry on the next deal.
      if (cache?.get(src)?.image === image) cache.delete(src);
      return false;
    });
    cache?.set(src, {image, loaded});
    return loaded;
  }

  // Only the three sample cards. Leave the decoded sheets in the browser
  // cache without retaining other editions for the lifetime of the menu.
  function preparePreview(deck, king, queen) {
    for (const src of artwork(deck, [king, queen])) preload(src);
  }

  function ready() {
    if (!prepared) {
      const id = generation;
      prepared = Promise.all(artwork(activeDeck).map(src=>preload(src, warm))).then(results => {
        const ok=results.every(Boolean);
        if (!ok && generation===id) prepared=null;
        return ok;
      });
    }
    return prepared;
  }

  function printedPlate(file, rows = 1, row = 0) {
    const print = document.createElement("span");
    print.className = "deck-illustration";
    print.setAttribute("aria-hidden", "true");
    print.style.backgroundImage = 'url("art/decks/' + file + '")';
    print.style.backgroundSize = "100% " + rows * 100 + "%";
    if (rows > 1) print.style.backgroundPosition = "center " + row * 100 / (rows - 1) + "%";
    return print;
  }

  function printCard(node, deck, {card, rank}) {
    node.dataset.edition = deck;
    if (!card) {
      node.replaceChildren(deck === "default" ? TableBack.art() : printedPlate(backFile(deck)));
      return;
    }
    if (deck === "default" || (deck === "russian" && (card.rank < 11 || card.suit === -1))) {
      node.replaceChildren(face(card, rank));
      return;
    }
    const historical = deck === "atlas" || deck === "russian";
    const edition = editionFor(deck);
    const first = deck === "russian" ? 11 : 6;
    const artwork = card.suit === -1
      ? printedPlate(edition + "-joker-" + (card.id === "2-6" ? "black" : "red") + ".webp")
      : printedPlate(edition + "-" + suitFiles[card.suit] + ".webp", 15 - first, card.rank - first);
    const marks = cardPrint();
    const value = historical ? cyrillicRanks[card.rank] || rank : rank;
    marks.append(...indices(card, value, deck === "russian"));
    // Keep rank and suit visible until the opaque sprite arrives or if it fails.
    // The original 1911 indices shrink to 3px in a phone hand, so show the
    // larger Cyrillic marks above those scans, including on the four aces.
    if (deck === "russian") node.replaceChildren(artwork, marks);
    else node.replaceChildren(marks, artwork);
  }

  function prepare(node, deck, info) {
    if (deck === undefined) liveCards.set(node, info);
    printCard(node, JokerGame.normalizeDeck(deck, activeDeck), info);
    return node;
  }

  function setDeck(deck) {
    const next = JokerGame.normalizeDeck(deck);
    const changed = activeDeck !== next;
    if (changed) { warm.clear(); prepared=null; generation++; }
    activeDeck = next;
    ready();
    if (!changed) return;
    // Keep the hand's event listeners and the existing opponent fans in place.
    // Explicitly selected previews have their own edition.
    for (const node of document.querySelectorAll(".card[data-edition]")) {
      const info = liveCards.get(node);
      if (info) printCard(node, next, info);
    }
  }

  function pip(suit, x, y, scale = 1, inverted = false) {
    return '<path transform="translate(' + x + ' ' + y + ') rotate(' + (inverted ? 180 : 0) + ') scale(' + (scale*.96) + ' ' + (scale*1.08) + ')" d="' + suitPaths[suit] + '"/>';
  }

  function indices(card, rank, framed = false) {
    const upper = document.createElementNS(svgNS,"g");
    const value = document.createElementNS(svgNS,"text");
    if (card.suit === -1) {
      Array.from("JOKER").forEach((letter,i) => {
        const line = document.createElementNS(svgNS,"tspan");
        line.setAttribute("x","10");
        line.setAttribute("y",String(15+i*11));
        line.textContent = letter;
        value.append(line);
      });
      value.setAttribute("class","joker-index");
      upper.innerHTML = '<path class="joker-foil" d="m10 65 2.4 4.2L10 73.4l-2.4-4.2Z"/>';
    } else {
      value.setAttribute("class","rank-index");
      value.setAttribute("x","11");
      value.setAttribute("y","24");
      value.setAttribute("textLength",String(String(rank).length > 1 ? 20 : 15));
      value.setAttribute("lengthAdjust","spacingAndGlyphs");
      value.textContent = rank;
      upper.innerHTML = pip(card.suit,11,34,.72);
    }
    upper.append(value);
    if (framed) {
      upper.setAttribute("transform", "translate(5 -2)");
      const field = document.createElementNS(svgNS,"path");
      field.setAttribute("d", "M-6 1H28V29Q28 46 11 46H-6Z");
      field.setAttribute("fill", "#f3ead2");
      field.setAttribute("stroke", "#b79968");
      field.setAttribute("stroke-width", ".65");
      upper.prepend(field);
    }
    const lower = upper.cloneNode(true);
    lower.setAttribute("transform","rotate(180 50 73)" + (framed ? " translate(5 -2)" : ""));
    return [upper,lower];
  }

  function illustration(column, row) {
    const picture = document.createElement("span");
    picture.className = "court-picture";
    picture.setAttribute("aria-hidden","true");
    // The local atlas has four columns and four rows with no gutters.
    picture.style.backgroundPosition = (column * 100 / 3) + "% " + (row * 100 / 3) + "%";
    return picture;
  }

  function cardPrint() {
    const print = document.createElementNS(svgNS,"svg");
    print.setAttribute("viewBox","0 0 100 146");
    print.setAttribute("class","card-print");
    print.setAttribute("aria-hidden","true");
    print.setAttribute("focusable","false");
    return print;
  }

  function face(card, rank) {
    const joker = card.suit === -1;
    const jokerColor = card.id === "2-6" ? 1 : 0;
    const key = joker ? "joker-" + jokerColor : [card.suit,card.rank,rank].join("-");
    if (!plates.has(key)) {
      const plate = document.createDocumentFragment();
      const print = cardPrint();
      if (joker) {
        plate.append(illustration(jokerColor,3));
      } else if (card.rank === 14) {
        print.innerHTML = pip(card.suit,50,73,2.1);
      } else if (card.rank >= 11) {
        plate.append(illustration(card.suit,card.rank-11));
      } else {
        print.innerHTML = pips[card.rank].map(([x,y]) => pip(card.suit,x,y,1.1,y>73)).join("");
      }
      print.append(...indices(card,rank));
      plate.append(print);
      plates.set(key,plate);
    }
    return plates.get(key).cloneNode(true);
  }

  function create(card, {interactive = false, label, rank, deck} = {}) {
    const node = document.createElement(interactive ? "button" : "span");
    node.className = "card";
    node.dataset.cardId = card.id;
    if (interactive) node.type = "button";
    else node.setAttribute("role","img");
    const joker = card.suit === -1;
    if (card.suit === 1 || card.suit === 3) node.classList.add("red");
    if (joker) node.classList.add("joker",card.id === "2-6" ? "joker-silver" : "joker-gold");
    node.setAttribute("aria-label",label || (joker ? "Джокер" : (ranksSpoken[card.rank] || card.rank) + ", " + suitNames[card.suit]));
    return prepare(node, deck, {card, rank:rank || rankNames[card.rank] || card.rank});
  }

  function back({deck} = {}) {
    const node = document.createElement("span");
    node.className = "card card-back";
    node.setAttribute("role","img");
    node.setAttribute("aria-label","Рубашка карты");
    return prepare(node, deck, {});
  }
  return Object.freeze({create, back, setDeck, ready, preparePreview});
})();
