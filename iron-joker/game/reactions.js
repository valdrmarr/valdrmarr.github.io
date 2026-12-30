// Names are resolved in the viewer's seat order. Only preset IDs go over the wire.
(() => {
  "use strict";
  const rooms = window.TableRooms;
  if (!rooms?.onReaction || !rooms.react) return;
  const game = document.getElementById("game");
  const felt = game.querySelector(".felt-body");
  const intro = document.getElementById("set-intro");
  const decision = document.getElementById("decision");
  const faces = {
    wave:"Привет!", like:"Класс!", clap:"Браво!", fire:"Огонь!", laugh:"Смешно", wink:"Подмигнуть",
    wow:"Ого!", sweat:"Пронесло", think:"Думаю…", cry:"До слёз", devil:"Хитро!", heart:"Сердце"
  };
  const lines = {
    luck:"Всем удачи!", thanks:"Спасибо!", wait:"Секунду, думаю…", good:"Хороший ход!",
    extra:"Кому лишнюю?", joker:"Джокер из рукава!", oops:"Эх, штанга!", again:"Ещё партию?",
    hello:"Всем привет!", nice:"Красиво сыграно!", close:"Чуть-чуть не хватило!"
  };
  const general = ["luck","thanks","wait","good","extra","joker","oops","again"];
  const personal = {
    thanks:name => "Спасибо, " + name + "!",
    good:name => "Хороший ход, " + name + "!",
    bravo:name => "Браво, " + name + "!",
    clever:name => "Хитро, " + name + "!",
    saved:name => "Вот это взятка, " + name + "!",
    unlucky:name => "Не повезло, " + name + "!"
  };
  const legacy = {sad:"cry", facepalm:"sweat", angry:"devil"};
  const avatar = seat => felt.querySelector('[data-player="' + seat + '"] .avatar');
  const menu = document.createElement("section");
  menu.id = "reactions-menu";
  menu.setAttribute("role","dialog");
  menu.setAttribute("aria-labelledby","rx-title");
  const reader = document.createElement("span");
  reader.className = "sr";
  reader.setAttribute("role","status");
  const notice = document.createElement("div");
  notice.className = "rx-notice";
  notice.hidden = menu.hidden = true;
  felt.append(menu,reader,notice);
  const bubbles = new Map();
  let view, match, opener, timeout, noteTimer, queued, nextSend = 0;
  function message(id, seat, source) {
    if (lines[id]) return lines[id];
    const [key, offset] = id.split("-");
    const target = source.players[(seat + Number(offset)) % 4];
    if (!target) return "";
    return key === "premium" ? target.name + " идёт на премию!" : personal[key]?.(target.name);
  }
  function icon(id) {
    const img = document.createElement("img");
    img.alt = "";
    img.draggable = false;
    img.src = "art/reactions/" + id + ".svg" + (document.documentElement.dataset.motion === "reduced" ? "#still" : "");
    return img;
  }
  function dismiss(focus = false) {
    clearTimeout(timeout);
    if (!opener) return;
    const anchor = opener;
    opener = null;
    anchor.setAttribute("aria-expanded","false");
    menu.hidden = true;
    menu.replaceChildren();
    if (focus && !anchor.hidden) anchor.focus({preventScroll:true});
  }
  function remove(seat) {
    const current = bubbles.get(seat);
    if (!current) return;
    clearTimeout(current.timer);
    current.node.remove();
    bubbles.delete(seat);
  }
  function reset() {
    clearTimeout(queued);
    queued = null;
    dismiss();
    clearTimeout(noteTimer);
    notice.hidden = true;
    for (const seat of [...bubbles.keys()]) remove(seat);
    reader.textContent = "";
  }
  function note(text) {
    clearTimeout(noteTimer);
    reader.textContent = notice.textContent = text;
    notice.hidden = false;
    noteTimer = setTimeout(() => { notice.hidden = true; }, 1350);
  }
  // A message belongs to its speaker, even when it names someone else.
  // Test only rectangle boundaries and the nearest point to the speaker.
  // This avoids overlap without measuring on every frame of an animation.
  function nearestSpace(field, face, width, height, blocks, gap) {
    const x0 = field.left + gap, x1 = field.right - width - gap;
    const y0 = field.top + gap, y1 = field.bottom - height - gap;
    if (x1 < x0 || y1 < y0) return;
    const cx = (face.left + face.right - width) / 2;
    const cy = (face.top + face.bottom - height) / 2;
    const rows = [y0, y1, Math.max(y0,Math.min(y1,cy))];
    for (const b of blocks) rows.push(b.top - height - gap,b.bottom + gap);
    let best, score = Infinity;
    for (const y of rows) {
      if (y < y0 || y > y1 || (y-cy)**2 >= score) continue;
      let left = x0;
      const consider = right => {
        if (right < left) return;
        const x = Math.min(right,Math.max(left,cx));
        const cost = (x-cx)**2 + (y-cy)**2;
        if (cost < score) {
          best = {left:x,top:y,right:x+width,bottom:y+height};
          score = cost;
        }
      };
      for (const b of blocks) {
        if (b.bottom + gap <= y || b.top - height - gap >= y) continue;
        consider(Math.min(x1,b.left-width-gap));
        left = Math.max(left,b.right+gap);
        if (left > x1) break;
      }
      consider(x1);
    }
    return best;
  }
  const table = felt.querySelector("#seats");
  const placed = new WeakMap();
  const pending = new WeakMap();
  let frame;
  function place() {
    frame = 0;
    const nodes = [...felt.querySelectorAll(".bubble:not([hidden]),.rx-words")];
    // Protect in-progress bids and visible messages before admitting queued ones.
    const priority = n => n.classList.contains("bubble") ? 0 : pending.has(n) ? 2 : 1;
    nodes.sort((a,b) => priority(a)-priority(b));
    if (!nodes.length || game.hidden || !felt.clientWidth) return;
    const rects = new Map();
    function rect(el) {
      if (!rects.has(el)) rects.set(el,el.getBoundingClientRect());
      return rects.get(el);
    }
    const field = rect(felt);
    const scale = field.width / felt.clientWidth;
    if (!scale) return;
    const blocks = [];
    for (const el of document.querySelectorAll("#game :is(.avatar,.plaque,.premium-crown,.dealer-chip,.joker-call,.back-fan,[data-deck]:not(.empty),.slot .card,#trump,#indicator,#hand,.table-tools,#decision,#reactions-menu,.rx-notice),.nav-group")) {
      if (el.classList.contains("back-fan") && el.style.opacity==="0") continue;
      const r = rect(el);
      if (r.width && r.height && r.top < field.bottom && r.bottom > field.top &&
          getComputedStyle(el).visibility !== "hidden") blocks.push(r);
    }
    const changes = [];
    for (const node of nodes) {
      const face = rect(node.closest(".seat").querySelector(".avatar"));
      const parent = node.offsetParent;
      if (!parent) continue;
      const base = rect(parent);
      const w = node.offsetWidth * scale, h = node.offsetHeight * scale;
      const old = placed.get(node);
      const stable = old && old.width === w && old.height === h &&
        old.x === face.left && old.y === face.top && old.fw === field.width && old.fh === field.height &&
        blocks.every(b => b.right + 3 <= old.left || b.left >= old.right + 3 ||
                          b.bottom + 3 <= old.top || b.top >= old.bottom + 3);
      if (!stable) blocks.sort((a,b) => a.left - b.left);
      const spot = stable ? old : nearestSpace(field,face,w,h,blocks,9 * scale) ||
        nearestSpace(field,face,w,h,blocks,4 * scale);
      if (spot) {
        blocks.push(spot);
        placed.set(node,{...spot,width:w,height:h,x:face.left,y:face.top,fw:field.width,fh:field.height});
      }
      changes.push({node,spot,dx:base.left/scale+parent.clientLeft,dy:base.top/scale+parent.clientTop});
    }
    for (const {node,spot,dx,dy} of changes) {
      const visibility = spot ? "visible" : "hidden";
      if (node.style.visibility !== visibility) node.style.visibility = visibility;
      if (!spot) continue;
      const x = (spot.left/scale-dx)+"px", y = (spot.top/scale-dy)+"px";
      if (node.style.getPropertyValue("--speech-x") !== x) node.style.setProperty("--speech-x",x);
      if (node.style.getPropertyValue("--speech-y") !== y) node.style.setProperty("--speech-y",y);
      if (pending.has(node)) {
        const {seat,duration} = pending.get(node);
        pending.delete(node);
        const entry = bubbles.get(seat);
        clearTimeout(entry.timer);
        entry.timer = setTimeout(() => remove(seat),duration);
        node.classList.add("rx-placed");
      }
    }
  }
  function schedulePlacement() {
    if (frame || (!bubbles.size && !table?.querySelector(".bubble:not([hidden])"))) return;
    if (window.requestAnimationFrame) frame = requestAnimationFrame(place);
    else place();
  }
  if (table) {
    const observer = new MutationObserver(schedulePlacement);
    observer.observe(felt,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","data-seat"]});
    if (window.ResizeObserver) new ResizeObserver(schedulePlacement).observe(felt);
    window.addEventListener("resize",schedulePlacement);
    document.fonts?.addEventListener("loadingdone",schedulePlacement);
  }
  function show({seat,id}, source=view, bot=false) {
    if (!match || game.hidden || !intro.hidden || document.hidden || !source?.players[seat] ||
        source.humanSeats.includes(seat) === bot || !rooms.reactionIds.includes(id)) return false;
    const anchor = avatar(seat);
    if (!anchor) return false;
    const face = faces[id] ? id : legacy[id];
    const label = face ? faces[face] : message(id,seat,source);
    if (!label) return false;
    remove(seat);
    const node = document.createElement("span");
    node.className = "rx-bubble " + (face ? "rx-face" : "rx-words");
    node.setAttribute("aria-hidden","true");
    node.dataset.emote = id;
    if (face) node.append(icon(face));
    else node.textContent = label;
    const duration = face ? 3800 : 4100;
    node.style.setProperty("--rx-duration",duration+"ms");
    anchor.append(node);
    reader.textContent = source.players[seat].name + " — " + label;
    // Emoji occupy the portrait itself and never compete for speech space.
    if (face) {
      node.classList.add("rx-placed");
      bubbles.set(seat,{node,bot,timer:setTimeout(() => remove(seat),duration)});
      return true;
    }
    // Start the visible lifetime only when there is room, with a bounded
    // wait if an open menu or a very short viewport fills the entire table.
    pending.set(node,{seat,duration});
    bubbles.set(seat, {node,bot,timer:setTimeout(() => remove(seat),10000)});
    schedulePlacement();
    return true;
  }

  // Only react to completed tricks. The ordering of the four face-up cards
  // stays the same when the host rotates player indices for each guest.
  // No hidden cards, real-time clock, network send or shuffle RNG is used.
  function comment(event) {
    const state = event.state;
    const last = state.lastTrick;
    if (!last || last.round !== state.round) return;
    const {cards, winner} = last;
    const bot = s => !state.humanSeats.includes(s) && !state.players[s].takenOver;
    const winning = state.players[winner];
    const played = cards.find(c => c.seat === winner);
    if (!played) return;
    const trick = state.players.reduce((sum,p) => sum + p.won, 0);
    const step = state.round * state.count + trick;
    if (event.type === "trick" && trick === state.count) return;
    let hash = step + 1;
    for (const {card} of cards) hash = Math.imul(hash ^ ((card.suit + 1) * 16 + card.rank), 16777619);
    hash = (hash ^ (hash >>> 16)) >>> 0;
    const chance = hash % 100;
    const pick = (seat,...ids) => ({step, seat, id:ids[(hash >>> 9) % ids.length]});
    if (event.type === "score") {
      const missed = cards.find(({seat}) => bot(seat) && state.players[seat].bid > 0 && !state.players[seat].won);
      if (missed && chance < 70) return pick(missed.seat,"oops","facepalm","sad");
      if (bot(winner) && winning.won === winning.bid && (winning.bid >= 4 || state.set === 3) && chance < 65)
        return pick(winner,"fire","clap");
    }
    if (event.type === "sweep" && chance < 60) {
      const amazed = cards.find(({seat}) => bot(seat) && seat !== winner);
      if (amazed) return pick(amazed.seat,"wow","clap");
    }
    // The first overtrick is painful. Repeated overtricks need no commentary.
    if (bot(winner) && winning.won === winning.bid + 1 && chance < 38)
      return pick(winner,"extra","facepalm","sad");
    if (played.card.suit === -1 && played.mode === "high" && chance < 43) {
      const trumped = cards.find(({seat,card,mode}) => seat !== winner && bot(seat) &&
        (state.format !== "pairs" || seat % 2 !== winner % 2) &&
        ((card.rank === 14 && (card.suit === state.trump || card.suit === cards[0].card.suit)) ||
         (card.suit === -1 && mode === "high")));
      if (trumped) return pick(trumped.seat,"joker","angry","wow");
    }
    if (state.format === "pairs" && winning.bid > 0 && winning.won === winning.bid && chance < 17) {
      const partner = (winner + 2) % 4;
      if (bot(partner)) return pick(partner,"good","clap");
    }
  }
  let through=-1, lastStep=-Infinity, lastLine, lastRound, roundCount;
  function observe(event) {
    if (!["trick","sweep","score"].includes(event.type)) return;
    const choice = comment(event);
    if (!choice || choice.step <= through) return;
    through = choice.step;
    if (event.state.round !== lastRound) {
      lastRound = event.state.round;
      roundCount = 0;
    }
    if (choice.step - lastStep < 3 || roundCount >= 2 || lastLine === choice.id) return;
    lastStep = choice.step;
    lastLine = choice.id;
    roundCount++;
    // Human reactions always take priority over an optional bot comment.
    if (!bubbles.size) show(choice, event.state, true);
  }
  function resetMatch() {
    reset();
    through = -1;
    lastStep = -Infinity;
    lastLine = lastRound = undefined;
    roundCount = nextSend = 0;
    match = view = null;
    for (const action of felt.querySelectorAll(".portrait-action")) action.hidden = true;
  }
  function activate(key, state) {
    if (key !== match) resetMatch();
    match = key;
    if (!match) return;
    const previous = view;
    view = state;
    view.players.forEach((player,i) => {
      if (previous?.players[i].name === player.name) return;
      const action = avatar(i)?.querySelector(".portrait-action");
      if (!action) return;
      if (action === opener) dismiss();
      action.setAttribute("aria-label",i ? "Реплики для " + player.name : "Мои реакции");
      action.hidden = false;
    });
    for (const [seat,bubble] of bubbles) if (view.humanSeats.includes(seat) === bubble.bot) remove(seat);
  }
  function solo(state) {
    if (state && !state.online && !game.hidden) activate("solo",state);
  }
  window.TableReactions = Object.freeze({observe, solo, reset:resetMatch});
  rooms.onReaction(reaction => show(reaction));
  rooms.onReactionError?.(text => {
    if (match && match!=="solo" && !game.hidden && intro.hidden && !document.hidden) note(text);
  });
  rooms.on(({room,status,view:state}) => {
    if (match === "solo" && !room?.started) return;
    const key = room?.started && room.reactions && status === "ready" && state?.online &&
      state.humanSeats.includes(0) && !game.hidden ? room.code + "/" + room.seat + "/" + room.matchNumber : null;
    activate(key,state);
  });
  function send(id) {
    if (!match || !intro.hidden || game.hidden || document.hidden) return;
    if (match[0] === "J" && rooms.reactionWait) {
      // A slow frame can compress two distinct taps. Keep one intent, never a burst.
      if (queued != null) return note("Одна реплика уже ждёт отправки");
      const delay = rooms.reactionWait();
      if (delay > 0) {
        const expires = Date.now() + 4000;
        const target = Number(id.split("-")[1]);
        const name = view.players[target]?.name;
        queued = setTimeout(() => {
          queued = null;
          if (Date.now() >= expires || view?.players[target]?.name !== name) return note("Реплика отменена");
          notice.hidden = true;
          send(id);
        }, delay);
        return note("Реплика отправится через " + Math.ceil(delay/1000) + " с");
      }
    } else if (Date.now() < nextSend) return note("Секунду между репликами");
    if (!(match === "solo" ? show({seat:0,id}) : rooms.react(id))) {
      note("Не удалось отправить реакцию");
      return;
    }
    nextSend = Date.now() + rooms.reactionDelay;
  }
  function option(id,label,face=false) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.reaction = id;
    if (face) {
      button.className = "rx-emoji";
      button.title = label;
      button.setAttribute("aria-label",label);
      button.append(icon(id));
    } else {
      button.className = "rx-phrase";
      button.textContent = label;
    }
    menu.append(button);
  }
  function open(anchor,seat,keyboard) {
    if (opener === anchor) return dismiss(keyboard);
    dismiss();
    const name = view.players[seat].name;
    const heading = document.createElement("h2");
    heading.id = "rx-title";
    heading.textContent = seat ? "Реплики для " + name : "За столом";
    const close = document.createElement("button");
    close.className = "rx-close";
    close.type = "button";
    close.setAttribute("aria-label","Закрыть реплики");
    close.textContent = "×";
    menu.append(heading,close);
    if (seat) {
      for (const key of Object.keys(personal)) option(key + "-" + seat,personal[key](name));
    } else {
      for (const [id,label] of Object.entries(faces)) option(id,label,true);
      for (const id of general) option(id,lines[id]);
    }
    opener = anchor;
    anchor.setAttribute("aria-expanded","true");
    menu.hidden = false;
    menu.scrollTop = 0;
    // Position in local coordinates, even inside a scaled WebView.
    const box = felt.getBoundingClientRect();
    const rect = (anchor.closest(".identity") || anchor).getBoundingClientRect();
    const scale = felt.clientHeight / box.height || 1;
    const room = felt.clientHeight - menu.offsetHeight - 6;
    const above = (rect.top - box.top) * scale - menu.offsetHeight - 12;
    const below = (rect.bottom - box.top) * scale + 12;
    const desired = above >= 6 ? above : below <= room ? below : room / 2;
    menu.style.top = Math.round(Math.max(6,Math.min(room,desired))) + "px";
    if (keyboard) menu.querySelector("[data-reaction]").focus({preventScroll:true});
    else timeout = setTimeout(() => dismiss(),12000);
  }
  felt.addEventListener("click", event => {
    const button = event.target.closest(".portrait-action,.premium-crown");
    if (!button || button.hidden || !match || !intro.hidden || game.hidden) return;
    const seat = Number(button.closest(".seat").dataset.player);
    if (button.classList.contains("premium-crown")) {
      dismiss();
      if (seat) send("premium-" + seat);
    } else open(button,seat,!event.detail);
  });
  menu.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || menu.hidden || !match) return;
    dismiss(!event.detail);
    if (button.dataset.reaction) send(button.dataset.reaction);
  });
  function outside(event) {
    if (!menu.hidden && !menu.contains(event.target) && !opener.contains(event.target)) dismiss();
  }
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("focusin", outside);
  document.addEventListener("keydown", event => {
    if (menu.hidden || event.key !== "Escape") return;
    event.preventDefault();
    dismiss(true);
  });
  window.addEventListener("resize", () => dismiss());
  window.addEventListener("tablemotionchange",reset);
  document.addEventListener("visibilitychange", reset);
  const overlays = new MutationObserver(() => {
    if (!intro.hidden) reset();
    else if (!decision.hidden) dismiss();
  });
  for (const element of [intro,decision]) overlays.observe(element,{attributes:true,attributeFilter:["hidden"]});
})();
