// The lobby and the room host share preferences. A running game owns its own copy.
const TableOptions = (() => {
  "use strict";
  const decks = {
    default: {
      name: "Ирон Джокер",
      description: "Тёплая бумага, строгая гравюра и два джокера в золоте и серебре. На тёмной рубашке тонкий латунный узор."
    },
    bee: {
      name: "Пчёлка USA",
      description: "Синяя ромбовидная сетка и две встречные пчёлы на рубашке. Фигуры в традиционном американском стиле."
    },
    standard: {
      name: "Стандартная",
      description: "Красная орнаментальная рубашка, привычные английские индексы и симметричные фигуры в четырёх цветах."
    },
    atlas: {
      name: "Атласная · 1863",
      description: "Герои с эскизов Адольфа Шарлеманя в оттенках охры, синего и алого. Знакомые русские буквы и розовая рубашка."
    },
    russian: {
      name: "Русский стиль · 1911",
      description: "Портреты с исторических карт в парадных нарядах. Детали костюмов перекликаются с золотым орнаментом рубашки."
    }
  };
  const catalog = document.getElementById("deck-catalog");
  const list = document.getElementById("deck-choices");
  const pickers = document.querySelectorAll(".deck-picker");
  const key = "iron-joker.table-options";
  let deckId = "default";
  let penalty = 500;

  function penaltyNote(value) {
    const base = JokerGame.penaltyForSet(value, 1);
    return base === value ? "Штанга −" + base + " во всех пульках."
      : "Штанга −" + base + ", в «Параде слонов» −" + value + ".";
  }

  function name(id) {
    return JokerGame.deckIds.includes(id) ? decks[id].name : decks.default.name;
  }

  function save() {
    try { localStorage.setItem(key, JSON.stringify({deckId, penalty})); } catch {}
  }

  function label(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function preview(id) {
    const fan = document.createElement("span");
    fan.className = "deck-preview";
    fan.setAttribute("aria-hidden", "true");
    const king = {id:"preview-king", suit:0, rank:13};
    const queen = {id:"preview-queen", suit:1, rank:12};
    if (id === "atlas" || id === "russian") {
      king.suit = id === "atlas" ? 3 : 1;
      queen.suit = 2;
    }
    fan.append(TableCards.back({deck:id}), TableCards.create(king, {deck:id}), TableCards.create(queen, {deck:id}));
    return fan;
  }

  function showDeck() {
    TableCards.setDeck(deckId);
    for (const picker of pickers) {
      const copy = document.createElement("span");
      copy.append(label("small", "Колода"), label("strong", name(deckId)));
      picker.replaceChildren(preview(deckId), copy);
    }
  }

  function openCatalog() {
    // Load the other editions only when the catalog is opened.
    if (!list.childElementCount) {
      for (const id of JokerGame.deckIds) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.deckId = id;
        const copy = document.createElement("span");
        copy.append(label("strong", name(id)), label("small", decks[id].description));
        button.append(preview(id), copy);
        button.addEventListener("click", () => {
          deckId = id;
          showDeck();
          save();
          catalog.close();
        });
        list.append(button);
      }
    }
    for (const button of list.children) {
      button.setAttribute("aria-pressed", String(button.dataset.deckId === deckId));
    }
    catalog.showModal();
    const selected = list.querySelector('[aria-pressed="true"]');
    selected.focus({preventScroll:true});
    selected.scrollIntoView({block:"nearest"});
  }

  function bindPenalty(prefix) {
    const group = document.getElementById(prefix + "penalty-picker");
    for (const value of JokerGame.penalties) {
      const row = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = prefix + "penalty";
      input.value = value;
      input.checked = value === penalty;
      input.setAttribute("aria-label", penaltyNote(value));
      const copy = document.createElement("span");
      const base = JokerGame.penaltyForSet(value, 1);
      copy.append(label("strong", "−" + base),
        label("small", base === value ? "Во всех пульках" : "На слонах −" + value));
      row.append(input, copy);
      group.append(row);
    }
    group.addEventListener("change", event => {
      penalty = Number(event.target.value);
      const other = prefix ? "penalty" : "room-penalty";
      document.querySelector('input[name="' + other + '"][value="' + penalty + '"]').checked = true;
      save();
    });
  }

  function init(saved) {
    let options;
    try { options = JSON.parse(localStorage.getItem(key)); } catch {}
    deckId = JokerGame.deckIds.includes(options?.deckId) ? options.deckId : saved?.deckId ?? "default";
    penalty = JokerGame.penalties.includes(options?.penalty) ? options.penalty : saved?.penalty ?? 500;
    bindPenalty("");
    bindPenalty("room-");
    for (const picker of pickers) picker.addEventListener("click", openCatalog);
    showDeck();
  }
  return Object.freeze({name, penaltyNote, init, get deckId() { return deckId; }});
})();
