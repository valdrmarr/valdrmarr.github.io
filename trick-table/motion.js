// Card flights use viewport coordinates so the same paths follow the table on phones and desktops.
const TableMotion = (() => {
  "use strict";

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const seatAt = index => document.querySelector('#seats .seat[data-seat="' + index + '"]');
  const handCards = () => [...document.querySelectorAll("#hand .card[data-card-id]")];
  const deck = () => document.querySelector("[data-deck]");
  function playerAnchor(seat) {
    const hand = seat?.querySelector("[data-hand-source]");
    return hand && !hand.hidden ? hand : seat?.querySelector(".avatar") || seat;
  }
  const easeOut = "cubic-bezier(.16,.76,.22,1)";
  const travel = "cubic-bezier(.3,.06,.22,1)";
  let active;

  function cancel() {
    active?.abort();
  }

  reduced.addEventListener("change", cancel);
  window.addEventListener("pagehide", cancel);
  window.addEventListener("resize", cancel);
  document.addEventListener("visibilitychange", () => { if (document.hidden) cancel(); });

  function wait(ms, signal) {
    if (signal.aborted || ms <= 0) return Promise.resolve();
    return new Promise(resolve => {
      function stop() {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        resolve();
      }
      const timer = setTimeout(stop, ms);
      signal.addEventListener("abort", stop, {once: true});
    });
  }

  async function animate(element, keys, options, signal) {
    if (!element || signal.aborted) return;
    const effect = element.animate(keys, options);
    const stop = () => effect.cancel();
    signal.addEventListener("abort", stop, {once: true});
    try { await effect.finished; }
    catch (error) { if (error.name !== "AbortError") throw error; }
    finally {
      signal.removeEventListener("abort", stop);
      effect.cancel();
    }
  }

  // The bounding box of a fanned card includes the empty space around its corners.
  // Keep the unrotated dimensions separately for a seamless hand-off at both ends.
  function footprint(element) {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    let matrix = new DOMMatrix();
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      const transform = getComputedStyle(node).transform;
      if (transform !== "none") matrix = new DOMMatrix(transform).multiply(matrix);
    }
    return {
      x: rect.left + rect.width / 2, y: rect.top + rect.height / 2,
      w: element.offsetWidth * Math.hypot(matrix.a, matrix.b),
      h: element.offsetHeight * Math.hypot(matrix.c, matrix.d),
      r: Math.atan2(matrix.b, matrix.a) * 180 / Math.PI
    };
  }

  function handLayout() {
    return new Map(handCards().map(card => [card.dataset.cardId, footprint(card)]));
  }

  function settleHand(previous, signal) {
    return Promise.all(handCards().map(card => {
      const from = previous.get(card.dataset.cardId);
      const to = footprint(card);
      if (!from || !to || Math.abs(from.x - to.x) + Math.abs(from.y - to.y) < 1) return;
      const resting = getComputedStyle(card).transform;
      const base = resting === "none" ? "" : resting;
      return animate(card, [
        {transform: "translate(" + (from.x - to.x) + "px," + (from.y - to.y) + "px) " +
          "rotate(" + (from.r - to.r) + "deg) " + base},
        {transform: resting}
      ], {duration: 210, easing: easeOut}, signal);
    }));
  }

  function temporaryHide(element) {
    if (!element) return () => {};
    const original = element.style.visibility;
    element.style.visibility = "hidden";
    return () => { element.style.visibility = original; };
  }

  function makeBack() {
    const back = window.TableCards.back();
    back.style.cssText = "position:absolute;inset:0;width:100%;height:100%;margin:0;transform:none;backface-visibility:hidden";
    return back;
  }

  // The printed artwork scales as one SVG in the hand, the flight and the slot.
  function makeFace(element) {
    const copy = element.cloneNode(true);
    copy.removeAttribute("id");
    copy.style.cssText += ";position:absolute;inset:0;margin:0;width:100%;height:100%;min-width:0;min-height:0;" +
      "max-width:none;max-height:none;transform:none;rotate:none;translate:none;scale:none;" +
      "visibility:visible;opacity:1;filter:none;animation:none;transition:none;pointer-events:none;" +
      "backface-visibility:hidden;outline:none";
    return copy;
  }

  function at(point, w, h, r) {
    return {x: point.x, y: point.y, w, h, r};
  }

  function mix(a, b, t) { return a + (b - a) * t; }

  async function fly(layer, from, to, {face, flip, via, duration}, signal) {
    if (!from || !to || signal.aborted) return;
    const width = Math.max(1, face?.offsetWidth || to.w);
    const height = Math.max(1, face?.offsetHeight || to.h);
    const object = document.createElement("div");
    object.className = "card-flight";
    object.style.cssText = "position:absolute;top:0;left:0;transform-origin:center;pointer-events:none;" +
      "width:" + width + "px;height:" + height + "px;will-change:transform";
    const planes = document.createElement("div");
    planes.style.cssText = "position:absolute;inset:0;transform-style:preserve-3d";
    const front = face ? makeFace(face) : null;
    if (front) planes.append(front);
    if (!front || flip) {
      const back = makeBack();
      if (front) back.style.transform = "rotateY(180deg)";
      planes.append(back);
    }
    object.append(planes);
    layer.append(object);
    const pose = p => "translate3d(" + (p.x - width / 2) + "px," + (p.y - height / 2) + "px,0)" +
      " rotate(" + p.r + "deg) scale(" + p.w / width + "," + p.h / height + ")";
    const mid = via || {
      x: mix(from.x, to.x, .52), y: mix(from.y, to.y, .52) - Math.min(20, Math.hypot(to.x-from.x,to.y-from.y) * .075),
      w: mix(from.w, to.w, .52) * 1.035, h: mix(from.h, to.h, .52) * 1.035, r: mix(from.r, to.r, .52)
    };
    const endOpacity = flip === "hide" || !face ? .08 : 1;
    const moving = animate(object, [
      {transform: pose(from), opacity: 1},
      {transform: pose(mid), opacity: 1, offset: via ? .48 : .5},
      {transform: pose(to), opacity: endOpacity}
    ], {duration, easing: travel, fill: "both"}, signal);
    const turning = front && flip ? animate(planes,
      flip === "show" ? [{transform:"rotateY(180deg)"},{transform:"rotateY(0deg)"}]
        : [{transform:"rotateY(0deg)"},{transform:"rotateY(180deg)"}],
      {duration, easing: travel, fill:"both"}, signal) : null;
    try { await Promise.all([moving, turning]); }
    finally { object.remove(); }
  }

  function countText(n) {
    return n + (n === 1 ? " карта" : n >= 2 && n <= 4 ? " карты" : " карт");
  }

  // Paint the final fan once so the cards already in flight have stable landing
  // positions. Reveal the new faces and counters strictly in dealing order.
  async function deal(events, paint, layer, signal) {
    const first = events[0];
    const counts = first.state.players.map(p => p.hand.length);
    counts[first.seat]--;
    const previous = handLayout();
    paint(events[events.length - 1]);
    const slots = new Map(handCards().map(card => [card.dataset.cardId, card]));
    const source = deck();
    const emptied = source?.classList.contains("empty");
    if (emptied) source.classList.remove("empty");
    const start = footprint(source);
    const counters = first.state.players.map((_, index) => seatAt(index)?.querySelector("[data-deal-count]"));
    function showCount(index) {
      const label = countText(counts[index]);
      if (counters[index]) counters[index].textContent = label;
      const handCount = document.getElementById("hand-count");
      if (index === 0 && handCount) handCount.textContent = label;
    }
    counts.forEach((_, index) => showCount(index));
    const settling = settleHand(previous, signal);
    const cards = events.map(async (event, i) => {
      const own = event.seat === 0 ? slots.get(event.card.id) : null;
      const show = temporaryHide(own);
      try {
        await wait(i * 58, signal);
        if (signal.aborted) return;
        const anchor = footprint(own || playerAnchor(seatAt(event.seat)));
        if (start && anchor) {
          const w = Math.max(24, Math.min(start.w, 49));
          const from = at(start, w, w * 1.44, -7);
          const to = own ? anchor : at(anchor, w * .6, w * .88, (event.seat - 2) * 13);
          await fly(layer, from, to, {face:own, flip:own ? "show" : null, duration:255}, signal);
        }
        counts[event.seat] = event.state.players[event.seat].hand.length;
        showCount(event.seat);
      } finally { show(); }
    });
    try { await Promise.all([settling, ...cards]); }
    finally { if (emptied) source.classList.add("empty"); }
  }

  async function play(event, paint, layer, signal) {
    const previous = handLayout();
    const previousSeat = footprint(playerAnchor(seatAt(event.seat)));
    paint(event);
    const seat = seatAt(event.seat);
    const face = seat?.querySelector(".slot .card");
    const finish = footprint(face);
    const lottery = event.type === "lottery";
    const anchor = lottery ? footprint(deck()) : previousSeat || footprint(playerAnchor(seat));
    if (!finish || !anchor) return;
    const own = !lottery && event.seat === 0 && previous.get(event.card.id);
    const width = Math.min(finish.w * .78, Math.max(28, anchor.w * .9));
    const start = own || at(anchor, width, width * finish.h / finish.w, (event.seat - 2) * 11);
    const show = temporaryHide(face);
    try {
      await Promise.all([
        settleHand(previous, signal),
        fly(layer, start, finish, {face, flip:own ? null : "show", duration:lottery ? 210 : 270}, signal)
      ]);
    } finally { show(); }
    await wait(lottery ? 30 : 100, signal);
  }

  async function collect(winner, layer, signal) {
    const target = footprint(playerAnchor(seatAt(winner)));
    const pile = [...document.querySelectorAll("#seats .slot .card")]
      .map(face => ({face, from:footprint(face)})).filter(item => item.from);
    if (!target || !pile.length) return;
    const cx = pile.reduce((sum, item) => sum + item.from.x, 0) / pile.length;
    const cy = pile.reduce((sum, item) => sum + item.from.y, 0) / pile.length;
    await Promise.all(pile.map(async ({face, from}, index) => {
      const show = temporaryHide(face);
      const via = {x:cx + index * 1.7,y:cy - index * 1.8,w:from.w*.9,h:from.h*.9,r:-7 + index * 2};
      const end = at(target, from.w * .3, from.h * .3, (winner - 2) * 8);
      try { await fly(layer, from, end, {face, flip:"hide", via, duration:510}, signal); }
      finally { show(); }
    }));
  }

  async function accent(element, signal) {
    await animate(element, [
      {scale:"1"}, {scale:"1.09",offset:.42}, {scale:"1"}
    ], {duration:270,easing:easeOut}, signal);
  }

  async function run(frames, paint, {collectSeat = null} = {}) {
    cancel();
    if (reduced.matches || document.hidden || !Element.prototype.animate) return;
    const controller = new AbortController();
    const {signal} = controller;
    active = controller;
    const layer = document.createElement("div");
    layer.setAttribute("aria-hidden", "true");
    layer.inert = true;
    layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:1000;overflow:hidden";
    document.body.append(layer);
    try {
      if (Number.isInteger(collectSeat)) await collect(collectSeat, layer, signal);
      for (let i = 0; i < frames.length && !signal.aborted; i++) {
        const event = frames[i];
        if (event.type === "deal") {
          let next = i + 1;
          while (frames[next]?.type === "deal") next++;
          await deal(frames.slice(i, next), paint, layer, signal);
          i = next - 1;
        } else if (event.type === "play" || event.type === "lottery") {
          await play(event, paint, layer, signal);
        } else {
          paint(event);
          if (event.type === "bid" || event.type === "trick") {
            const seat = seatAt(event.seat);
            await accent(seat?.querySelector(event.type === "bid" ? "[data-bid], small, .avatar" : ".avatar"), signal);
            await wait(event.type === "bid" ? 65 : 120, signal);
          } else if (event.type === "trump") {
            const face = document.querySelector("[data-indicator] .card");
            const finish = footprint(face);
            const source = footprint(deck());
            if (event.card && finish && source) {
              const show = temporaryHide(face);
              try {
                const table = document.querySelector(".felt-body").getBoundingClientRect();
                const centre = {x:table.left+table.width*.5,y:table.top+table.height*.43,w:finish.w*1.6,h:finish.h*1.6,r:0};
                const from = at(source,finish.w,finish.h,-6);
                await fly(layer,from,centre,{face,flip:"show",duration:310},signal);
                await fly(layer,centre,finish,{face,duration:280},signal);
              }
              finally { show(); }
            } else await accent(document.getElementById("trump"), signal);
          }
        }
      }
    } finally {
      controller.abort();
      layer.remove();
      if (active === controller) active = null;
    }
  }

  return {run, cancel};
})();
