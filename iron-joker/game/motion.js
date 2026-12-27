// Card flights use viewport coordinates so the same paths follow the table on phones and desktops.
const TableMotion = (() => {
  "use strict";

  const reduced = () => window.TableMotionPrefs.reduced();
  const seatFor = player => document.querySelector('#seats .seat[data-player="' + player + '"]');
  const handCards = () => [...document.querySelectorAll("#hand .card[data-card-id]")];
  const deck = () => document.querySelector("[data-deck]");
  function playerAnchor(seat) {
    const hand = seat?.querySelector("[data-hand-source]");
    return hand && !hand.hidden ? hand : seat?.querySelector(".avatar") || seat;
  }
  const easeOut = "cubic-bezier(.333333,1,.666667,1)";
  const easeInExpo = "cubic-bezier(.95,.05,.795,.035)";
  let active;

  // Animation timings share a clock. Thinking time is in real milliseconds.
  const pace = 1.5;
  const gameDuration = milliseconds => milliseconds * pace;
  // Only the opening draw for the first ace runs 1.5× faster. Keep its
  // shuffle, flip, resting face and winner cue on the same clock, including
  // when motion is reduced. Normal deals and turn timers use their own pace.
  const aceSpeed = 1.5;
  const aceTiming = Object.freeze({
    shuffle:400 / aceSpeed, flight:420 / aceSpeed,
    hold:310 / aceSpeed, winner:240 / aceSpeed
  });
  const cutSlide = 90;
  const returnTurn = 180;
  const revealPause = view => view.set === 1 && view.indicator && !reduced()
    ? 725 - cutSlide - returnTurn : 725;

  // Only the fourth landing leads into a winner cue and an automatic pickup.
  function landingHoldScale(event) {
    return event.type === "play" && event.state.trick.length === 4 ? .5 : 1;
  }

  function landingAngle(card, seat) {
    const seed = card.rank * 17 + (card.suit + 1) * 11 + seat * 13;
    return ((seed % 33) - 16) / 4;
  }

  function cancel() {
    active?.abort();
  }

  window.addEventListener("tablemotionchange", () => {
    checkClockAgain = true;
    if (reduced()) cancel();
  });
  window.addEventListener("pagehide", cancel);
  document.addEventListener("visibilitychange", () => { if (document.hidden) { checkClockAgain = true; cancel(); } });

  function wait(ms, signal) {
    return waitReal(gameDuration(ms), signal);
  }

  function waitReal(ms, signal) {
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

  // Some embedded browsers expose animate() but snap to the last frame. Test
  // for real intermediate motion once on touch screens before dealing.
  let verifiedClock = null;
  let checkClockAgain = false;
  const touchTable = globalThis.navigator?.maxTouchPoints > 0 || globalThis.matchMedia?.("(any-pointer:coarse)")?.matches;
  // Mobile GPUs gain little from a second blurred shadow. Also help
  // low-spec desktops and machines under load without sniffing the UA.
  const limited = touchTable || globalThis.navigator?.deviceMemory <= 4 || globalThis.navigator?.hardwareConcurrency <= 4;
  let compactUntil = 0;
  let retryAfter = Infinity;
  let retried = false;
  async function checkAnimationClock(layer, signal) {
    if (verifiedClock && !checkClockAgain && performance.now() < retryAfter) return;
    if (checkClockAgain) retried = false;
    retryAfter = Infinity;
    checkClockAgain = false;
    if (!Element.prototype.animate || !window.Animation || !("finished" in Animation.prototype) ||
        typeof window.KeyframeEffect?.prototype.setKeyframes !== "function") {
      verifiedClock = "frames";
      return;
    }
    if (!touchTable) {
      verifiedClock = "native";
      return;
    }
    const probe = document.createElement("i");
    probe.style.cssText = "position:absolute;width:1px;height:1px;pointer-events:none";
    layer.append(probe);
    let effect, frame, timeout;
    try {
      // The invisible track outlasts the sample deadline. A busy renderer
      // may deliver its first callback late, even with working animations.
      effect = probe.animate([{transform:"translateX(0px)"}, {transform:"translateX(100px)"}],
        {duration:1200, fill:"both", easing:"linear"});
      effect.finished.catch(() => {});
      await new Promise(resolve => {
        function settle(clock) {
          clearTimeout(timeout);
          cancelAnimationFrame(frame);
          signal.removeEventListener("abort", stop);
          if (!signal.aborted) verifiedClock = clock;
          resolve();
        }
        function stop() { settle(null); }
        let samples = 0;
        function sample(deadline = false) {
          if (signal.aborted) return stop();
          try {
            const value = getComputedStyle(probe).transform;
            const x = value === "none" ? 0 : new DOMMatrix(value).m41;
            if (x > .1 && x < 99.9) return settle("native");
            // A real snap, even on the first frame, is conclusive.
            if (x >= 99.9 || effect.playState === "finished") return settle("frames");
            if (deadline) {
              // No running frame yet. Don't pin a busy device to the JS
              // clock for all three replies after a slow human preview.
              if (!retried) retryAfter = performance.now() +
                (samples < 2 || effect.pending || !(effect.currentTime > 0) ? 0 : 3000);
              retried = true;
              return settle("frames");
            }
            samples++;
            frame = requestAnimationFrame(() => sample());
          } catch { settle("frames"); }
        }
        signal.addEventListener("abort", stop, {once:true});
        timeout = setTimeout(() => sample(true), 160);
        frame = requestAnimationFrame(() => sample());
      });
    } catch { verifiedClock = "frames"; }
    finally { effect?.cancel(); probe.remove(); }
  }

  const frameEffects = new Set();
  let frameRequest = 0;
  function drawEffects(now) {
    frameRequest = 0;
    for (const draw of frameEffects) draw(now);
    if (frameEffects.size) frameRequest = requestAnimationFrame(drawEffects);
  }

  // Invert the x coordinate of a CSS cubic-bezier so the fallback follows
  // exactly the same easing and the same authored keyframes as the compositor.
  const easingCurves = new Map();
  function easingCurve(name = "linear") {
    if (easingCurves.has(name)) return easingCurves.get(name);
    let curve = t => t;
    const control = name === "ease-in-out" ? [.42,0,.58,1] : name.match(/^cubic-bezier\(([^)]+)\)$/)?.[1].split(",").map(Number);
    if (control) {
      const [x1,y1,x2,y2] = control;
      const axis = (s,p,q) => 3*(1-s)*(1-s)*s*p + 3*(1-s)*s*s*q + s*s*s;
      // The easing is constant for all flights. Cache a small lookup table,
      // leaving each display frame just a pair of reads and an interpolation.
      const samples = Array.from({length:161}, (_,i) => {
        if (i===0 || i===160) return i/160;
        const x = i/160;
        let lo=0, hi=1;
        for (let k=0;k<14;k++) {
          const mid=(lo+hi)/2;
          if (axis(mid,x1,x2)<x) lo=mid; else hi=mid;
        }
        return axis((lo+hi)/2,y1,y2);
      });
      curve = t => { const i=Math.min(159,Math.floor(t*160)); return mix(samples[i],samples[i+1],t*160-i); };
    }
    easingCurves.set(name,curve);
    return curve;
  }

  // All flight/flip frames share their transform function list. For a hand
  // settling from a compound transform to its CSS matrix, normalize matrices.
  function interpolateValue(property, a, b) {
    if (a === b) return () => a;
    const numbers = /-?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?/gi;
    const shape = value => String(value).replace(numbers, "#");
    if (shape(a) !== shape(b)) {
      if (property !== "transform") return t => t < .5 ? a : b;
      const matrix = value => "matrix3d(" + Array.from(new DOMMatrix(value === "none" ? undefined : value).toFloat64Array()).join(",") + ")";
      a = matrix(a);
      b = matrix(b);
    }
    const pieces = String(a).split(numbers), starts = String(a).match(numbers)?.map(Number) || [];
    const ends = String(b).match(numbers)?.map(Number) || [];
    return t => {
      let output = pieces[0];
      for (let i=0;i<starts.length;i++) output += (starts[i] === ends[i] ? starts[i] : Math.round(mix(starts[i],ends[i],t)*100000)/100000) + pieces[i+1];
      return output;
    };
  }

  function frameAnimation(element, keys, options, startTime) {
    const properties = [...new Set(keys.flatMap(key => Object.keys(key)))].filter(p => p !== "offset" && p !== "easing");
    const resting = Object.fromEntries(properties.map(p => [p,element.style[p]]));
    const ease = easingCurve(options.easing);
    let tracks, resolve;
    const finished = new Promise(done => { resolve = done; });
    function setKeyframes(frames) {
      tracks = properties.map(property => {
        const points = frames.flatMap((f,i) => f[property] === undefined ? [] :
          [{t:f.offset ?? i/(frames.length-1), value:f[property], ease:easingCurve(f.easing)}]);
        if (points[0].t > 0) points.unshift({t:0, value:getComputedStyle(element)[property], ease:easingCurve()});
        if (points.at(-1).t < 1) points.push({t:1, value:getComputedStyle(element)[property]});
        const blends = points.slice(1).map((p,i) => interpolateValue(property,points[i].value,p.value));
        // Most 120 Hz frames are still in the previous segment. Reset only
        // when an easing reverses direction or the trajectory is reframed.
        let i=0;
        return t => {
          while (i && t<points[i].t) i--;
          while (i+2<points.length && t>points[i+1].t) i++;
          const start=points[i], end=points[i+1];
          const f = end.t>start.t ? (t-start.t)/(end.t-start.t) : 1;
          element.style[property] = blends[i](start.ease(Math.max(0,Math.min(1,f))));
        };
      });
    }
    setKeyframes(keys);
    // A group of flight tracks shares its first paint timestamp, even
    // if preparing SVG faces took a frame. Standalone effects keep the
    // time at which they were requested so a late callback can finish.
    let started = startTime == null ? performance.now() : undefined;
    function draw(now) {
      started ??= Math.max(startTime ?? now, now);
      render(Math.max(0,Math.min(1,(now-started)/options.duration)));
    }
    function render(progress) {
      const t = ease(progress);
      for (const track of tracks) track(t);
      if (progress === 1) { frameEffects.delete(draw); resolve(); }
    }
    render(0);
    frameEffects.add(draw);
    if (!frameRequest) frameRequest = requestAnimationFrame(drawEffects);
    return {finished, effect:{setKeyframes, getComputedTiming:()=>({endTime:options.duration})}, finish:() => render(1), cancel() {
      frameEffects.delete(draw); Object.assign(element.style,resting); resolve();
    }};
  }

  function startAnimation(element, keys, options, startTime) {
    if (verifiedClock === "native") {
      try { return element.animate(keys,options); }
      catch { verifiedClock = "frames"; }
    }
    return frameAnimation(element,keys,options,startTime);
  }

  async function finishTogether(effects, signal, onLand, duration, grace = 600) {
    // A stalled compositor or suspended rAF must not block the next room
    // revision. Only release this visual group. Never reissue a game action.
    let timeout, release;
    const interrupted = new Promise(resolve => { release = resolve; });
    const abort = () => release(false);
    const completed = Promise.all(effects.map(effect => effect.finished));
    try {
      signal.addEventListener("abort", abort, {once:true});
      if (signal.aborted) abort();
      // The exact duration is known for a flight and its shadow. Querying
      // computed timing after attaching each layer can force a style flush.
      const end = duration ?? Math.max(0, ...effects.map(animation => {
        const time = animation.effect?.getComputedTiming?.().endTime;
        return Number.isFinite(time) ? time : 2500;
      }));
      timeout = setTimeout(() => release(true), Math.ceil(end) + grace);
      const timedOut = await Promise.race([completed.then(() => false), interrupted]);
      if (signal.aborted) return;
      if (timedOut) {
        checkClockAgain = true;
        for (const effect of effects) {
          try { effect.finish(); } catch { /* detached target */ }
        }
      }
      onLand?.();
    }
    catch (error) { if (error.name !== "AbortError") throw error; }
    finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      for (const effect of effects) effect.cancel();
      if (!frameEffects.size && frameRequest) {
        cancelAnimationFrame(frameRequest);
        frameRequest = 0;
      }
    }
  }

  function animate(element, keys, options, signal) {
    if (!element || signal.aborted) return;
    const duration = gameDuration(options.duration);
    return finishTogether([startAnimation(element, keys, {...options, duration})], signal, null, duration);
  }

  // Decorative motion uses the same clocks as card flights. A fresh lobby
  // can animate immediately, before the table has tested the native clock.
  function animateArtwork(element, keys, options, signal) {
    if (signal.aborted) return Promise.resolve();
    return finishTogether([startAnimation(element,keys,{...options,fill:"both"})],signal);
  }

  let fanController;
  function closeLobbyFan() {
    fanController?.abort();
    fanController = null;
  }

  function openLobbyFan() {
    closeLobbyFan();
    const deck = document.getElementById("lobby-deck");
    if (!deck?.children.length || deck.closest("[hidden]") || reduced() || document.hidden) return;
    const controller = new AbortController();
    fanController = controller;
    const folded = "translate(-6%,5%) rotate(-5deg)";
    deck.style.setProperty("--folded-pose",folded);
    deck.classList.add("opening");
    // Let the browser paint the stacked cards before starting the clock.
    // Initial script/layout work on a phone must not consume the entrance.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(open); });
    function settle() {
      cancelAnimationFrame(frame);
      deck.classList.remove("opening");
      deck.style.removeProperty("--folded-pose");
    }
    controller.signal.addEventListener("abort",settle,{once:true});
    async function open() {
      const cards = [...deck.children];
      const targets = cards.map(card => getComputedStyle(card).getPropertyValue("--rest-pose").trim());
      const effects = cards.map((card,i) => {
        const delay = 65*i, duration = 800+delay;
        return startAnimation(card, [
          {transform:folded,offset:0},
          {transform:folded,offset:delay/duration,easing:"cubic-bezier(.25,.65,.25,1)"},
          {transform:targets[i],offset:1}
        ], {duration,fill:"both"});
      });
      await finishTogether(effects,controller.signal,settle);
      if (fanController === controller) closeLobbyFan();
    }
  }

  window.addEventListener("tablemotionchange",openLobbyFan);
  window.addEventListener("pagehide",closeLobbyFan);
  document.addEventListener("visibilitychange",() => { if (document.hidden) closeLobbyFan(); else openLobbyFan(); });

  // Siblings share the same chain of transforms. Keep these snapshots within
  // one synchronous read pass only, never across a paint or an animation.
  function measureGroup() {
    const parents = new Map();
    return element => footprint(element, parents);
  }

  // The bounding box of a fanned card includes the empty space around its corners.
  // Keep the unrotated dimensions separately for a seamless hand-off at both ends.
  function axes(node, parents) {
    const saved = parents?.get(node);
    if (saved) return saved;
    const {transform, rotate} = getComputedStyle(node);
    const up = node.parentElement;
    let matrix = up && up !== document.body ? axes(up, parents).matrix : new DOMMatrix();
    // Both operations return a fresh matrix. Siblings can safely reuse
    // the composed parent axes, including the rotated landscape viewport.
    if (rotate && rotate !== "none") matrix = matrix.rotate(parseFloat(rotate));
    if (transform && transform !== "none") matrix = matrix.multiply(new DOMMatrix(transform));
    const result = {matrix, resting:transform};
    parents?.set(node,result);
    return result;
  }
  function footprint(element, parents) {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const {matrix,resting} = axes(element,parents);
    const width = element.offsetWidth, height = element.offsetHeight;
    return {
      x: rect.left + rect.width / 2, y: rect.top + rect.height / 2,
      width, height, resting,
      w: width * Math.hypot(matrix.a, matrix.b),
      h: height * Math.hypot(matrix.c, matrix.d),
      r: Math.atan2(matrix.b, matrix.a) * 180 / Math.PI
    };
  }

  function handLayout() {
    const measure = measureGroup();
    return new Map(handCards().map(card => [card.dataset.cardId, measure(card)]));
  }

  function releasePose(card) {
    const pose = footprint(card);
    if (!pose) return null;
    const {x,y,w,h,r} = pose;
    return {id:card.dataset.cardId, pose:{x,y,w,h,r}};
  }

  function settleHand(previous, signal, slots, measured) {
    // Measure the fan in one pass. Starting a transform before measuring
    // the next card can force a separate style/layout update per card.
    if (!previous.size || signal.aborted) return;
    const shifts = [], measure = measureGroup();
    for (const card of slots || handCards()) {
      const from = previous.get(card.dataset.cardId);
      if (!from || card.classList.contains("dragging")) continue;
      const to = measured ? measured.get(card) : measure(card);
      if (!to || Math.abs(from.x - to.x) + Math.abs(from.y - to.y) < 1) continue;
      shifts.push({card, from, to, resting:to.resting});
    }
    if (!shifts.length) return;
    const timing = {duration:gameDuration(210), easing:easeOut};
    const started = performance.now();
    const effects = shifts.map(({card, from, to, resting}) => {
      const base = resting === "none" ? "" : resting;
      return startAnimation(card, [
        {transform: "translate(" + (from.x - to.x) + "px," + (from.y - to.y) + "px) " +
          "rotate(" + (from.r - to.r) + "deg) " + base},
        {transform: "translate(0px,0px) rotate(0deg) " + base}
      ], timing, started);
    });
    return finishTogether(effects, signal, null, timing.duration);
  }

  function temporaryHide(element) {
    if (!element) return () => {};
    const original = element.style.visibility;
    element.style.visibility = "hidden";
    return () => { element.style.visibility = original; };
  }

  function makeBack() {
    const back = window.TableCards.back();
    back.style.cssText = "position:absolute;inset:0;width:100%;height:100%;margin:0;transform:none";
    return back;
  }

  // The printed artwork scales as one SVG in the hand, the flight and the slot.
  function makeFace(element) {
    const copy = element.cloneNode(true);
    copy.removeAttribute("id");
    copy.style.cssText += ";position:absolute;inset:0;margin:0;width:100%;height:100%;min-width:0;min-height:0;" +
      "max-width:none;max-height:none;transform:none;rotate:none;translate:none;scale:none;" +
      "visibility:visible;opacity:1;filter:none;animation:none;transition:none;pointer-events:none;" +
      "z-index:auto;outline:none";
    return copy;
  }

  function at(point, w, h, r) {
    return {x: point.x, y: point.y, w, h, r};
  }

  function mix(a, b, t) { return a + (b - a) * t; }

  // Use the entire flight for the flip. The first and last fifth accelerate
  // and brake quadratically. The middle runs at constant angular velocity,
  // including the edge-on frame. The tangent at each join is 225° per turn.
  // A given device draws as many samples as its display clock allows.
  function halfTurn(start, end, from, to, tilt) {
    const points = [0,.2,.3,.4,.45,.5,.55,.6,.7,.8,1];
    return points.map(t => {
      const progress = t === 0 || t === 1 ? t : (t - .1) * 1.25;
      const offset = t === 1 ? end : mix(start, end, t);
      const angle = mix(from, to, progress);
      const roll = tilt ? Math.round(100 * tilt * Math.sin(Math.PI * progress)) / 100 : 0;
      const ease = t === 0 ? "cubic-bezier(.333333,0,.666667,.333333)"
        : t === .8 ? "cubic-bezier(.333333,.666667,.666667,1)" : "linear";
      return [offset, angle, roll, ease];
    });
  }
  // Keep the full angle, including the last frame. A concealed card tips
  // around X through 270° into the hand. The exposed trump stays face up.
  const handTurn = [[0,180,0], ...halfTurn(.12, 1, 180, 360, 0)];
  const playedTurn = [...halfTurn(0, .96, 180, 0, -5), [1,0,0]];
  const lowTurn = [...halfTurn(0,.40,180,0,-5), ...halfTurn(.56,1,0,180,5)];

  // The same angles drive the two-sided card and its narrowing shadow.
  function turnPath(flip) {
    if (flip === "deal") return handTurn;
    if (flip === "play") return playedTurn;
    if (flip === "show-then-turn-down") return lowTurn;
    if (flip === "show") {
      const end = .9;
      return [[0,180,0],[end*.27,176,-3],[end*.67,89,-8],[end*.9,12,-3],[end,0,0],[1,0,0]];
    }
    if (flip === "hide" || flip === "turn-down") {
      return [[0,0,0],[.18,4,2],[.52,90,8],[.8,170,3],[.91,180,0],[1,180,0]];
    }
    return null;
  }

  function travelPath(from, to, {pose, via, slam, insert, fade, drawSide, drop, opponent}) {
    let path, easing;
    if (drop) {
      // The player has already lifted the card. Settle straight onto the
      // felt, even if the release is almost exactly over the slot.
      path = [{transform:pose(from)}, {transform:pose(to)}];
      easing = "cubic-bezier(.25,.12,.25,1)";
    } else if (slam) {
      const lifted = {
        x:mix(from.x, to.x, .7), y:mix(from.y, to.y, .7) - 20,
        w:from.w * 1.15, h:from.h * 1.15, r:mix(from.r, to.r, .7)
      };
      path = [
        {transform:pose(from), easing:opponent ? "cubic-bezier(.28,.31,.52,1)" : easeOut},
        {transform:pose(lifted), offset:opponent ? .55 : .4, easing:opponent ? "cubic-bezier(.4,0,.75,.35)" : easeInExpo},
        {transform:pose(to)}
      ];
      easing = "linear";
    } else if (insert) {
      const distance = Math.max(1, Math.hypot(to.x - from.x, to.y - from.y));
      const beyond = {...to, x:to.x + 2 * (to.x-from.x)/distance, y:to.y + 2 * (to.y-from.y)/distance};
      path = [
        {transform:pose(from), easing:"cubic-bezier(.27,.12,.19,1)"},
        {transform:pose(beyond), offset:.83, easing:easeOut},
        {transform:pose(to)}
      ];
      easing = "linear";
    } else if (via) {
      // Keep every printed face visible as the pile forms. Only fade when
      // the gathered cards reach the winner, including a face-down joker.
      path = [
        {transform:pose(from), opacity:1},
        {transform:pose(via), offset:.4, opacity:1},
        {opacity:1, offset:.77},
        {transform:pose(to), opacity:0}
      ];
      easing = "cubic-bezier(.77,0,.175,1)";
    } else {
      const distance = Math.hypot(to.x - from.x, to.y - from.y);
      // The pack is southeast of the table card. Curve the two long
      // draws around it and keep the short draws close to a straight line.
      const bendX = drawSide === 2 ? to.w * 1.08 : drawSide === 3 ? to.w * .17 : 0;
      const bendY = drawSide === 1 ? to.w * 1.14 : drawSide === 0 ? to.w * .16 :
        drawSide == null ? -Math.min(46, Math.max(12, distance * .16)) : 0;
      path = Array.from({length:13}, (_, i) => {
        const t = i / 12;
        const arc = 4 * t * (1 - t);
        const scale = 1 + .055 * arc;
        return {offset:t, transform:pose({
          x:mix(from.x, to.x, t) + bendX * arc,
          y:mix(from.y, to.y, t) + bendY * arc,
          w:mix(from.w, to.w, t) * scale, h:mix(from.h, to.h, t) * scale, r:mix(from.r, to.r, t)
        })};
      });
      easing = opponent ? "cubic-bezier(.25,.36,.33,1)" : easeOut;
    }
    if (fade) {
      // Avoid reading the newly appended plane's default opacity in the
      // animation fallback, which would flush layout for each flying card.
      path[0].opacity = 1;
      path[path.length - 2].opacity = 1;
      path.at(-1).opacity = .08;
    }
    return {path, easing};
  }

  function flightBody(face, flip, flipAxis, compact) {
    const object = document.createElement("div");
    object.className = "card-flight";
    const planes = document.createElement("div");
    planes.className = "card-flight-planes";
    const front = face ? makeFace(face) : null;
    if (front) {
      if (flip) front.style.transform = "translateZ(.5px)";
      planes.append(front);
    }
    if (!front || flip) {
      const back = makeBack();
      if (front) back.style.transform = (flipAxis === "x" ? "rotateX(180deg)" : "rotateY(180deg)") + " translateZ(.5px)";
      planes.append(back);
    }
    let shadow;
    if (compact) object.classList.add("compact-flight");
    else {
      shadow = document.createElement("div");
      shadow.className = "card-flight-shadow";
      object.append(shadow);
    }
    object.append(planes);
    return {object, planes, shadow};
  }

  async function fly(layer, from, to, {face, size, origin, flip, flipAxis = "y", via, duration, slam = false, insert = false, onLand, landing, departure, drawSide, drop = false, backs, preview = false}, signal) {
    if (!from || !to || signal.aborted) return;
    const width = Math.max(1, (size?.width ?? face?.offsetWidth) || Math.max(from.w,to.w));
    const height = Math.max(1, (size?.height ?? face?.offsetHeight) || Math.max(from.h,to.h));
    // At most five staggered flights overlap at normal speed. Reuse plain
    // backs within this packet only, never interactive cards or printed faces.
    const opponent = flip === "play" || flip === "show-then-turn-down";
    // A cold preview may have to run in JS. Don't delay all replies behind
    // a separate blurred shadow while the native clock is still unavailable.
    const compact = (preview && verifiedClock !== "native") ||
      ((opponent || via) && (limited || verifiedClock === "frames" || performance.now() < compactUntil));
    const body = backs?.pop() || flightBody(face,flip,flipAxis,compact);
    const {object, planes, shadow} = body;
    object.style.width = width + "px";
    object.style.height = height + "px";
    if (!origin) origin = layer.getBoundingClientRect();
    layer.append(object);
    const pose = p => "translate3d(" + (p.x - origin.left - width / 2) + "px," + (p.y - origin.top - height / 2) + "px,0)" +
      " rotate(" + p.r + "deg) scale(" + p.w / width + "," + p.h / height + ")";
    const trajectory = {pose, via, slam, insert, drawSide, drop, fade:flip === "hide" || !face,
      opponent};
    const {path, easing} = travelPath(from, to, trajectory);
    const turn = face && turnPath(flip);
    const horizontalEdge = flipAxis === "x";
    const rotation = turn && turn.map(([offset,angle,tilt,easing="linear"]) => ({
      offset, easing, transform:"perspective(520px) " + (horizontalEdge
        ? "rotateX(" + angle + "deg) rotateY(" + tilt + "deg)"
        : "rotateY(" + angle + "deg) rotateX(" + tilt + "deg)")
    }));
    const shadowPath = turn || [[0,0],[slam ? .4 : .5,0],[1,0]];
    const shade = shadow && shadowPath.map(([offset,angle,,easing="linear"]) => {
      const lift = drop ? 1 - offset : insert ? 0 : 4 * offset * (1-offset);
      const projection = Math.max(.12, Math.abs(Math.cos(angle*Math.PI/180)));
      const scale = horizontalEdge ? ".98," + projection : projection + ",.98";
      return {offset, easing, transform:"translate(" + (1+3*lift) + "px," + (2+8*lift) + "px) scale(" + scale + ")",
        opacity:(.27-.1*lift)*(.55+.45*projection)};
    });
    const timing = {duration:gameDuration(duration), easing:"linear", fill:"both"};
    const started = performance.now();
    const moving = startAnimation(object,path, {...timing,easing}, started);
    const effects = [moving];
    if (shadow) effects.push(startAnimation(shadow,shade,timing,started));
    if (rotation) effects.push(startAnimation(planes,rotation,timing,started));
    function reframe() {
      const bounds = layer.getBoundingClientRect();
      if (bounds.width === origin.width && bounds.height === origin.height) return;
      const next = landing?.();
      if (next) {
        origin = bounds;
        moving.effect.setKeyframes(travelPath(departure?.() || from, next, trajectory).path);
      } else if (Math.abs(bounds.width - origin.width) > 80) {
        // A rotation can move both ends of a short, intermediate cut or tuck.
        // Settle just this flight. The remaining deals keep their own clocks.
        effects.forEach(effect => effect.finish());
      }
    }
    window.addEventListener("resize", reframe);
    try {
      // A missed native completion must not add another entire move
      // between bot replies. Do not shorten the flight or the hold itself.
      await finishTogether(effects, signal, onLand, timing.duration, compact ? 260 : 600);
    }
    finally {
      window.removeEventListener("resize", reframe);
      object.remove();
      if (backs && !signal.aborted && backs.length < 5) backs.push(body);
    }
  }

  async function tuck(layer, seat, from, to, back, card, own, onLand, signal) {
    const seats = document.getElementById("seats");
    const covers = [...seats.querySelectorAll(".slot > .card")].filter(cover => cover !== back);
    const bounds = covers.map(card => card.getBoundingClientRect());
    const dx = [0,-1,0,1][seat], dy = [1,0,-1,0][seat];
    const lip = {...to};
    if (dx) {
      const edge = dx < 0 ? Math.min(to.x, ...bounds.map(r => r.left)) : Math.max(to.x, ...bounds.map(r => r.right));
      lip.x = edge + dx * (to.w * .56 + 3);
    } else {
      const edge = dy < 0 ? Math.min(to.y, ...bounds.map(r => r.top)) : Math.max(to.y, ...bounds.map(r => r.bottom));
      lip.y = edge + dy * (to.h * .55 + 3);
    }
    // Turn the actual print face down outside the edge. The exposed back then
    // slides in the real table's stacking context below the existing pile.
    const face = window.TableCards.create(card);
    await fly(layer, from, lip, {face, flip:own ? "turn-down" : "show-then-turn-down", duration:own ? 325 : 470}, signal);
    if (signal.aborted) return;
    const below = document.createElement("div");
    below.className = "tuck-layer";
    below.setAttribute("aria-hidden", "true");
    below.inert = true;
    below.style.zIndex = back.parentElement.style.zIndex;
    seats.append(below);
    TableFeedback.declare("low");
    const lift = "perspective(440px) translate(" + -dx * 2 + "px," + (-3-dy) + "px) rotateX(" + -dy * 6 + "deg) rotateY(" + dx * 6 + "deg)";
    const lifted = covers.map(card => card.parentElement).filter(Boolean);
    try {
      // Fade a static shadow under each lifted card. Interpolating a blur
      // radius on every frame would repaint the engraved face on mobile.
      for (const slot of lifted) slot.classList.add("tuck-lift");
      await Promise.all([
        fly(below, lip, to, {face:back, size:to, insert:true, duration:260, onLand}, signal),
        ...covers.map(card => animate(card, [
          {transform:"none"},
          {transform:lift, offset:.26},
          {transform:lift, offset:.64},
          {transform:"none"}
        ], {duration:260, easing:"ease-in-out"}, signal))
      ]);
    } finally {
      for (const slot of lifted) slot.classList.remove("tuck-lift");
      below.remove();
    }
  }

  function countText(n) {
    return n + (n === 1 ? " карта" : n >= 2 && n <= 4 ? " карты" : " карт");
  }

  function startsFreshDeck(frames) {
    if (frames[0]?.type === "lottery") return frames[0].state.lottery.length === 1;
    const first = frames.find(frame => frame.type === "deal");
    return first && first.state.players.reduce((count, p) => count + p.hand.length, 0) === 1;
  }

  async function shuffle(layer, signal, still, duration = 400) {
    TableFeedback.shuffle();
    const source = deck();
    const pos = footprint(source);
    if (still || !pos) return wait(duration, signal);
    const reveal = temporaryHide(source);
    const packets = [-1,1].map(side => {
      const packet = window.TableCards.back();
      packet.style.cssText = "position:absolute;pointer-events:none;left:" + (pos.x - pos.w / 2) +
        "px;top:" + (pos.y - pos.h / 2) + "px;width:" + pos.w + "px;height:" + pos.h +
        "px;box-shadow:0 1px #e1d3bc,0 2px #8f806b,0 3px #d4c7b1,0 5px 6px #100c0980";
      layer.append(packet);
      const pose = (spread, rise, tilt) => "translate(" + side * pos.w * spread + "px," +
        rise + "px) rotate(" + (pos.r + side * tilt) + "deg)";
      return animate(packet, [
        {transform:pose(0,0,0)}, {transform:pose(.64,-5,13), offset:.33},
        {transform:pose(.37,-7,7), offset:.54}, {transform:pose(.12,-2,3), offset:.8},
        {transform:pose(0,0,0)}
      ], {duration, easing:"ease-in-out"}, signal).finally(() => packet.remove());
    });
    try { await Promise.all(packets); }
    finally { reveal(); }
  }

  // Lift the top packet while a single back slides through the cut. Only turn
  // the exposed card on the stretch between the cut and the centre of the felt.
  async function cutForTrump(layer, face, returning, signal) {
    const pack = footprint(deck());
    const display = footprint(face);
    if (!pack || !display) return;
    const lip = {...pack, x:pack.x - pack.w * 1.08, y:pack.y + pack.h * .13, r:pack.r - 3};
    const back = window.TableCards.back();
    const lid = window.TableCards.back();
    const origin = layer.getBoundingClientRect();
    Object.assign(lid.style, {
      position:"absolute", zIndex:"1", left:(pack.x - origin.left - pack.w/2) + "px",
      top:(pack.y - origin.top - pack.h/2) + "px", width:pack.w + "px", height:pack.h + "px",
      transform:"rotate(" + pack.r + "deg)", boxShadow:"0 1px #e1d3bc, 0 2px #8f806b, 0 4px 5px #100c0980"
    });
    layer.append(lid);
    const show = temporaryHide(face);
    async function slide(from, to) {
      await Promise.all([
        fly(layer, from, to, {face:back, origin, size:pack, insert:true, duration:cutSlide}, signal),
        animate(lid, [
          {translate:"0 0"}, {translate:"2px -4px", offset:.35},
          {translate:"2px -4px", offset:.68}, {translate:"0 0"}
        ], {duration:cutSlide, easing:"ease-in-out"}, signal)
      ]);
    }
    try {
      TableFeedback.move();
      if (returning) {
        await fly(layer, display, lip, {face, origin, size:display, flip:"turn-down", flipAxis:"x", duration:returnTurn}, signal);
        await slide(lip, pack);
      } else {
        await slide(pack, lip);
        await fly(layer, lip, display, {face, origin, size:display, flip:"show", flipAxis:"x", duration:295-cutSlide, onLand:TableFeedback.reveal}, signal);
      }
    } finally { lid.remove(); show(); }
  }

  // Paint the final fan once so the cards already in flight have stable landing
  // positions. Reveal the new faces and counters strictly in dealing order.
  async function deal(events, paint, layer, signal) {
    const first = events[0];
    const counts = first.state.players.map(p => p.hand.length);
    counts[first.seat]--;
    const indicator = document.querySelector("[data-indicator] .card");
    const fromReveal = counts.every(count=>count===3) && first.seat===first.state.leader &&
      !!indicator && indicator.dataset.cardId===first.state.indicator?.id;
    const exposed = fromReveal && first.state.set !== 1 ? footprint(indicator) : null;
    if (fromReveal && first.state.set === 1) {
      await cutForTrump(layer, indicator, true, signal);
      if (signal.aborted) return;
    }
    const previous = handLayout();
    paint(events[events.length - 1]);
    const slots = new Map(handCards().map(card => [card.dataset.cardId, card]));
    const source = deck();
    const emptied = source?.classList.contains("empty");
    if (emptied) source.classList.remove("empty");
    // The entire packet shares a deck and four destinations. Reuse coordinates
    // while the viewport is stable instead of walking every ancestor per card.
    const anchors = new Map(), backs = [];
    const anchorAt = el => {
      if (!anchors.has(el)) anchors.set(el,footprint(el));
      return anchors.get(el);
    };
    const seats = first.state.players.map((_, index) => seatFor(index));
    const destinations = seats.map(playerAnchor);
    const counters = seats.map(seat => seat?.querySelector("[data-deal-count]"));
    const handCount = document.getElementById("hand-count");
    function showCount(index) {
      const label = countText(counts[index]);
      const counter = counters[index];
      if (counter && counter.textContent !== label) counter.textContent = label;
      if (index === 0 && handCount && handCount.textContent !== label) handCount.textContent = label;
    }
    counts.forEach((_, index) => showCount(index));
    // New fan slots are fixed for the whole packet. Read them together
    // before hiding or launching anything, so arrivals need no reflow.
    const measure = measureGroup();
    anchors.set(source, measure(source));
    for (const card of slots.values()) anchors.set(card, measure(card));
    for (let i=1; i<destinations.length; i++) anchors.set(destinations[i],measure(destinations[i]));
    let origin = layer.getBoundingClientRect();
    const onResize = () => { anchors.clear(); origin = null; };
    window.addEventListener("resize",onResize);
    const settling = settleHand(previous, signal, slots.values(), anchors);
    const packetStart = performance.now();
    const cards = events.map(async (event, i) => {
      const own = event.seat === 0 ? slots.get(event.card?.id) : null;
      const exposedSource = i===0 ? exposed : null;
      const show = temporaryHide(own);
      try {
        // Anchor every launch to one packet clock, independent of how long
        // it took to construct the previous flight or service network events.
        await waitReal(packetStart + gameDuration(i * 58) - performance.now(), signal);
        if (signal.aborted) return;
        TableFeedback.deal();
        const seat = seats[event.seat];
        const position = Number(seat.dataset.seat);
        const anchor = anchorAt(own || destinations[event.seat]);
        const start = anchorAt(source);
        if ((exposedSource || start) && anchor) {
          const w = Math.max(24, Math.min(start?.w || anchor.w, 49));
          const from = exposedSource || start;
          const angle = ((i + position) % 7) - 3;
          const arrive = point => own || !point ? point : at(point, w * .6, w * .88, angle);
          const face = exposedSource ? indicator : own;
          const flip = exposedSource ? (own ? null : "hide") : (own ? "deal" : null);
          if (!origin) origin = layer.getBoundingClientRect();
          await fly(layer, from, arrive(anchor), {face,origin,size:exposedSource || (own ? anchor : null),
            backs:face ? null : backs,
            flip,flipAxis:own || position%2===0 ? "x" : "y",duration:250,
            departure:exposedSource ? null : () => footprint(source),
            landing:() => arrive(footprint(own || playerAnchor(seat)))}, signal);
        }
        if (signal.aborted) return;
        counts[event.seat] = event.state.players[event.seat].hand.length;
        showCount(event.seat);
      } finally { show(); }
    });
    try { await Promise.all([settling, ...cards]); }
    finally {
      window.removeEventListener("resize",onResize);
      if (emptied) source.classList.add("empty");
    }
  }

  function strike(signal, holdScale = 1) {
    TableFeedback.impact(true, !reduced(), "high");
    return animate(document.querySelector(".game-shell"), [
      {transform:"translate(0,0)"}, {transform:"translate(-2px,2px)", offset:.16},
      {transform:"translate(1.5px,-1px)", offset:.45}, {transform:"translate(-.6px,.4px)", offset:.73},
      {transform:"translate(0,0)"}
    ], {duration:105 * holdScale, easing:"linear"}, signal);
  }

  async function sweep(event, paint, layer, signal) {
    // Measure both sources before painting the empty hands. A guest sees the
    // two actual backs in the caller's fan, never the caller's hidden hand.
    const seat = seatFor(event.seat);
    const own = event.seat === 0;
    const hand = own && handLayout();
    const backs = own ? [] : [...seat.querySelectorAll("[data-hand-source] > .card:not([hidden])")].map(measureGroup());
    const anchor = footprint(playerAnchor(seat));
    paint(event);
    const faces = [...seat.querySelectorAll(".sweep-pair > .card")];
    const destinations = faces.map(measureGroup());
    const origin = layer.getBoundingClientRect();
    const reveal = faces.map(temporaryHide);
    const flipAxis = Number(seat.dataset.seat) % 2 === 0 ? "x" : "y";
    TableFeedback.declare("high");
    try {
      await Promise.all(faces.map((face, i) => {
        const from = (own ? hand.get(face.dataset.cardId) : backs[i]) || anchor;
        return fly(layer, from, destinations[i], {
          face, origin, size:destinations[i], flip:own ? null : "play", flipAxis, duration:200, slam:true,
          landing:() => footprint(face), onLand:reveal[i]
        }, signal);
      }));
    } finally { reveal.forEach(show => show()); }
    // One contact and one pickup for the whole pair, even on a remote seat.
    if (!signal.aborted) await strike(signal);
  }

  async function play(event, paint, layer, signal, released) {
    const preparing = performance.now();
    const lottery = event.type === "lottery";
    const previous = !lottery && event.seat === 0 ? handLayout() : null;
    const previousSeat = !lottery && !released && !previous?.get(event.card.id) && footprint(playerAnchor(seatFor(event.seat)));
    paint(event);
    const tableDraw = lottery && event.seat == null;
    const seat = tableDraw ? null : seatFor(event.seat);
    const slot = tableDraw ? document.getElementById("lottery-table") : seat?.querySelector(".slot");
    const face = slot?.lastElementChild;
    const finish = footprint(face);
    const own = released || previous?.get(event.card.id);
    const anchor = lottery ? footprint(deck()) : own || previousSeat || footprint(playerAnchor(seat));
    if (!finish || !anchor) return;
    // If even preparing one move exceeds a 60 Hz frame, shed decorative
    // work for this trick. Never replace the renderer during a flight.
    if (!limited && !lottery && performance.now() - preparing > 1000 / 60) compactUntil = performance.now() + 5000;
    const width = Math.min(finish.w * .78, Math.max(28, anchor.w * .9));
    const position = tableDraw ? 0 : Number(seat.dataset.seat);
    const start = own || (lottery ? anchor : at(anchor, width, width * finish.h / finish.w, (position - 2) * 11));
    const mode = !lottery && event.card.suit === -1 ? event.state.trick.find(entry => entry.seat === event.seat)?.mode : null;
    const slam = mode === "high";
    const duration = released ? Math.min(210, 135 + .25 * Math.hypot(finish.x-start.x, finish.y-start.y))
      : lottery ? aceTiming.flight : slam ? 200 : 250;
    const holdScale = landingHoldScale(event);
    if (lottery) TableFeedback.draw();
    else if (slam) TableFeedback.declare(mode);
    const origin = mode === "low" ? null : layer.getBoundingClientRect();
    const show = temporaryHide(face);
    let shake;
    function contact() {
      show();
      if (lottery) TableFeedback.tap();
      else if (slam) shake = strike(signal, holdScale);
      else TableFeedback.impact(false, !reduced(), mode);
    }
    try {
      await Promise.all([
        previous && settleHand(previous, signal),
        mode === "low" ? tuck(layer, position, start, finish, face, event.card, own, contact, signal)
          : fly(layer, start, finish, {face, origin, size:finish, flip:own ? null : lottery ? "show" : "play", flipAxis:position%2===0 ? "x" : "y",
            duration, slam, drop:!!released, preview:!!own, onLand:contact,
            drawSide:lottery && !tableDraw ? position : null,
            landing:() => footprint(face), departure:lottery ? () => footprint(deck()) : null}, signal)
      ]);
    } finally { show(); }
    await Promise.all([shake, wait(lottery ? aceTiming.hold : 150 * holdScale, signal)]);
  }

  async function collect(winner, layer, signal) {
    const seat = seatFor(winner);
    const measure = measureGroup();
    const target = measure(seat?.querySelector(".avatar") || playerAnchor(seat));
    const pile = [...document.querySelectorAll("#seats .slot .card")]
      .map(face => ({face, from:measure(face)})).filter(item => item.from)
      .sort((a,b) => Number(a.face.parentElement.style.zIndex) - Number(b.face.parentElement.style.zIndex));
    if (!target || !pile.length) return;
    const origin = layer.getBoundingClientRect();
    TableFeedback.collect();
    const cx = pile.reduce((sum, item) => sum + item.from.x, 0) / pile.length;
    const cy = pile.reduce((sum, item) => sum + item.from.y, 0) / pile.length;
    await Promise.all(pile.map(async ({face, from}, index) => {
      const show = temporaryHide(face);
      const offset = index - (pile.length - 1) / 2;
      const via = {x:cx + offset * 2,y:cy - offset * 2,w:from.w*.94,h:from.h*.94,r:offset * 6};
      const end = at(target, from.w * .31, from.h * .31, -9);
      try { await fly(layer, from, end, {face, origin, size:from, via, duration:400 / pace}, signal); }
      finally { show(); }
    }));
  }

  async function accent(element, duration, signal) {
    await animate(element, [
      {scale:"1"}, {scale:"1.09",offset:.42}, {scale:"1"}
    ], {duration,easing:easeOut}, signal);
  }

  // Deal number and bid order are shared by all viewers, even when seat IDs
  // are rotated. Keep the same pace online without using the shuffle RNG.
  const bidPauses = [2250, 2570, 2360, 2650, 2100, 2480, 2190];
  async function showBid(event, paint, signal) {
    const {seat, state} = event;
    if (!event.automatic && !state.humanSeats.includes(seat)) {
      // The engine has recorded the bid and may already be in the play phase.
      // Reconstruct just this decision without exposing it in the score sheet.
      const players = state.players.slice();
      players[seat] = {...players[seat], bid:null};
      const prior = players.filter(player => player.bid !== null).length;
      const index = (state.round * players.length + prior) % bidPauses.length;
      paint({type:"bidThinking", seat, state:{...state, players, phase:"bid", turn:seat}});
      await waitReal(bidPauses[index], signal);
      if (signal.aborted) return;
    }
    paint(event);
    TableFeedback.bid(event.bid);
    // The number accents independently. Preserve the original decision pace.
    await waitReal(270, signal);
  }

  async function run(frames, paint, {collectSeat = null, holdOpenTrump = false, release = null} = {}) {
    cancel();
    if (document.hidden) return;
    const controller = new AbortController();
    const {signal} = controller;
    active = controller;
    const layer = document.createElement("div");
    layer.setAttribute("aria-hidden", "true");
    layer.inert = true;
    layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:1000;overflow:hidden";
    document.body.append(layer);
    try {
      const still = reduced();
      const first = frames[0];
      const released = release && first?.type === "play" && first.seat === 0 && !first.automatic &&
        first.card.id === release.id ? release.pose : null;
      // Replace the hand card with the flight in this same paint. A cold
      // clock probe can otherwise leave the reset fan visible for a frame.
      if (!still && !released) await checkAnimationClock(layer, signal);
      if (signal.aborted) return;
      if (startsFreshDeck(frames)) {
        // Loading normally finishes during the shuffle. A stalled request
        // must never hold an online turn hostage. Rank and suit remain live.
        const openingShuffle = first?.type === "lottery" ? aceTiming.shuffle : undefined;
        await Promise.all([shuffle(layer, signal, still, openingShuffle), Promise.race([TableCards.ready(), wait(1000, signal)])]);
      }
      if (signal.aborted) return;
      if (still) {
        if (Number.isInteger(collectSeat)) {
          TableFeedback.collect();
          const pile = [...document.querySelectorAll("#seats .slot .card")];
          await Promise.all(pile.map(card => animateArtwork(card, [{opacity:1}, {opacity:0}], {duration:140}, signal)));
        }
        for (const event of frames) {
          if (signal.aborted) break;
          if (event.type === "bid") {
            await showBid(event, paint, signal);
            continue;
          }
          paint(event);
          if (event.type === "lottery") {
            TableFeedback.deal();
            await wait(aceTiming.flight + aceTiming.hold, signal);
          } else if (event.type === "deal") {
            TableFeedback.deal();
            await wait(58, signal);
          } else if (event.type === "trump" && event.card) {
            TableFeedback.reveal();
            if (holdOpenTrump && event.state.set === 1) await wait(revealPause(event.state), signal);
          } else if (event.type === "sweep") {
            TableFeedback.declare("high");
            if (TableFeedback.audible()) await wait(90, signal);
            if (!signal.aborted) TableFeedback.impact(true, false, "high");
          } else if (event.type === "play") {
            const holdScale = landingHoldScale(event);
            const mode = event.card.suit === -1 ? event.state.trick.find(entry => entry.seat === event.seat)?.mode : null;
            if (mode) {
              TableFeedback.declare(mode);
              if (TableFeedback.audible()) await wait(90 * holdScale, signal);
              if (signal.aborted) break;
            }
            TableFeedback.impact(mode === "high", false, mode);
            // Give the declaration and its suit a readable beat even in silence.
            if (mode) await wait(600 * holdScale, signal);
            else if (TableFeedback.audible()) await wait(170 * holdScale, signal);
          }
        }
        return;
      }
      if (frames[0]?.type === "lottery") {
        // Draw above every pile, even during a mid-flight rotation.
        layer.style.position = "absolute";
        layer.style.zIndex = "42";
        document.getElementById("seats").append(layer);
      }
      if (Number.isInteger(collectSeat)) await collect(collectSeat, layer, signal);
      for (let i = 0; i < frames.length && !signal.aborted; i++) {
        const event = frames[i];
        if (event.type === "deal") {
          let next = i + 1;
          while (frames[next]?.type === "deal") next++;
          await deal(frames.slice(i, next), paint, layer, signal);
          i = next - 1;
        } else if (event.type === "bid") {
          await showBid(event, paint, signal);
        } else if (event.type === "sweep") {
          await sweep(event, paint, layer, signal);
        } else if (event.type === "play" || event.type === "lottery") {
          await play(event, paint, layer, signal, i === 0 ? released : null);
        } else {
          paint(event);
          if (event.type === "trick") {
            await accent(seatFor(event.seat)?.querySelector(".avatar"), 135, signal);
            await wait(60, signal);
          } else if (event.type === "trump") {
            const face = document.querySelector("[data-indicator] .card");
            const finish = footprint(face);
            const source = footprint(deck());
            if (event.card && finish && source && event.state.set === 1) {
              await cutForTrump(layer, face, false, signal);
              if (holdOpenTrump) await wait(revealPause(event.state), signal);
            } else if (event.card && finish && source) {
              const show = temporaryHide(face);
              try {
                TableFeedback.move();
                await fly(layer,source,finish,{face,size:finish,flip:"show",flipAxis:"x",duration:295,onLand:TableFeedback.reveal},signal);
              }
              finally { show(); }
            } else await accent(document.getElementById("trump"), 135, signal);
          }
        }
      }
    } finally {
      controller.abort();
      layer.remove();
      if (active === controller) active = null;
    }
  }

  return {run, cancel, landingAngle, gameDuration, lotteryPause:aceTiming.winner, revealPause, startsFreshDeck, releasePose,
    openLobbyFan, closeLobbyFan, animateArtwork};
})();
