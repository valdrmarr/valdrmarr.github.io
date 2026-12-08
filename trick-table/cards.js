// Court portraits and both jester engravings are adapted from AustinGabriel's
// Public Domain Playing Cards (CC0 1.0; bonus jesters no. 1 and no. 3).
// https://github.com/AustinGabriel/Public-Domain-and-CC0-Playing-Cards/tree/3765067c32fcef42a30e87022332db729658e7cd
window.TableCards = (() => {
  "use strict";
  const suitNames = ["пики", "червы", "трефы", "бубны"];
  const rankNames = {11:"J", 12:"Q", 13:"K", 14:"A"};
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

  function pip(suit, x, y, scale = 1, inverted = false) {
    return '<path transform="translate(' + x + ' ' + y + ') rotate(' + (inverted ? 180 : 0) + ') scale(' + (scale*.96) + ' ' + (scale*1.08) + ')" d="' + suitPaths[suit] + '"/>';
  }

  function indices(card, rank) {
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
    const lower = upper.cloneNode(true);
    lower.setAttribute("transform","rotate(180 50 73)");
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

  function face(card, rank) {
    const joker = card.suit === -1;
    const jokerColor = card.id === "2-6" ? 1 : 0;
    const key = joker ? "joker-" + jokerColor : [card.suit,card.rank,rank].join("-");
    if (!plates.has(key)) {
      const plate = document.createDocumentFragment();
      const print = document.createElementNS(svgNS,"svg");
      print.setAttribute("viewBox","0 0 100 146");
      print.setAttribute("class","card-print");
      print.setAttribute("aria-hidden","true");
      print.setAttribute("focusable","false");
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

  function create(card, {interactive = false, label, rank} = {}) {
    const node = document.createElement(interactive ? "button" : "span");
    node.className = "card";
    node.dataset.cardId = card.id;
    if (interactive) node.type = "button";
    else node.setAttribute("role","img");
    const joker = card.suit === -1;
    if (card.suit === 1 || card.suit === 3) node.classList.add("red");
    if (joker) node.classList.add("joker",card.id === "2-6" ? "joker-silver" : "joker-gold");
    node.setAttribute("aria-label",label || (joker ? "Джокер" : (ranksSpoken[card.rank] || card.rank) + ", " + suitNames[card.suit]));
    node.append(face(card,rank || rankNames[card.rank] || card.rank));
    return node;
  }

  function back() {
    const node = document.createElement("span");
    node.className = "card card-back";
    node.setAttribute("role","img");
    node.setAttribute("aria-label","Рубашка карты");
    node.append(window.TableBack.art());
    return node;
  }
  return Object.freeze({create, back});
})();
