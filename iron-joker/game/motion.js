// Card flights use viewport coordinates so the same paths follow the table on phones and desktops.
const TableMotion = (() => {
  "use strict";

  const requestFrame = fn => window.TableFrames?.request ? window.TableFrames.request(fn) : requestAnimationFrame(fn);
  const cancelFrame = id => window.TableFrames?.cancel ? window.TableFrames.cancel(id) : cancelAnimationFrame(id);
  const measureFrame = fn => window.TableFrames?.measure ? window.TableFrames.measure(fn) : requestFrame(fn);
  const reduced = () => window.TableMotionPrefs.reduced();
  const seatFor = player => document.querySelector('#seats .seat[data-player="' + player + '"]');
  const handCards = () => [...document.querySelectorAll("#hand .card[data-card-id]")];
  const deck = () => document.querySelector("[data-deck]");
  function playerAnchor(seat) {
    const hand = seat?.querySelector("[data-hand-source]");
    return hand && !hand.hidden ? hand : seat?.querySelector(".avatar") || seat;
  }
  function measuredAnchor(seat,read=footprint) {
    return read(playerAnchor(seat)) || read(seat?.querySelector(".avatar") || seat);
  }
  const easeOut = "cubic-bezier(.333333,1,.666667,1)";
  const easeInExpo = "cubic-bezier(.95,.05,.795,.035)";
  let active, flightProbe;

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
    const began = performance.now();
    try {
      // The invisible track outlasts the sample deadline. A busy renderer
      // may deliver its first callback late, even with working animations.
      effect = probe.animate([{transform:"translateX(0px)"}, {transform:"translateX(100px)"}],
        {duration:1200, fill:"both", easing:"linear"});
      effect.finished.catch(() => {});
      await new Promise(resolve => {
        let done = false;
        function settle(clock) {
          if (done) return;
          done = true;
          clearTimeout(timeout);
          if (frame != null) cancelFrame(frame);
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
            if (x >= 99.9 || effect.playState === "finished") {
              // Under a long startup stall even a working probe can finish
              // before the first sample. A premature finish is a real snap.
              if (!samples && performance.now()-began >= 1200) {
                if (!retried) retryAfter = 0;
                retried = true;
                return settle("native");
              }
              return settle("frames");
            }
            if (deadline) {
              // A missed first refresh says nothing about intermediate motion.
              // Check again on the next packet instead of running an entire
              // deal on the main thread because startup was busy.
              if (effect.pending || (samples<2 && !(effect.currentTime > 0))) {
                if (!retried) retryAfter = 0;
                retried = true;
                return settle("native");
              }
              // No running frame yet. Don't pin a busy device to the JS
              // clock for all three replies after a slow human preview.
              if (!retried) retryAfter = performance.now() +
                (samples < 2 || effect.pending || !(effect.currentTime > 0) ? 0 : 3000);
              retried = true;
              return settle("frames");
            }
            samples++;
            frame = requestFrame(() => sample());
          } catch { settle("frames"); }
        }
        signal.addEventListener("abort", stop, {once:true});
        timeout = setTimeout(() => sample(true), 160);
        frame = requestFrame(() => sample());
      });
    } catch { verifiedClock = "frames"; }
    finally { effect?.cancel(); probe.remove(); }
  }

  const frameEffects = new Set();
  let frameRequest = null;
  function drawEffects(now) {
    frameRequest = null;
    for (const draw of frameEffects) {
      try { draw(now); }
      catch {
        // A detached layer must not stall the rest of the shared clock.
        frameEffects.delete(draw);
        draw.release();
      }
    }
    if (frameEffects.size) frameRequest = requestFrame(drawEffects);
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

  // Parse each control point once, including the points shared by adjacent
  // segments. The fallback runs on the main thread in older WebViews.
  function splitValue(value) {
    const parts = String(value).split(/(-?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?)/gi);
    for (let i=1;i<parts.length;i+=2) parts[i] = Number(parts[i]);
    return parts;
  }
  function matrixParts(value) {
    const matrix = new DOMMatrix(value === "none" ? undefined : value);
    return splitValue("matrix3d(" + Array.from(matrix.toFloat64Array()).join(",") + ")");
  }
  function interpolateValue(property, a, b) {
    if (a.value === b.value) return () => a.value;
    const first = a.value, last = b.value;
    if (typeof first === "number" && typeof last === "number") {
      return t => String(Math.round(mix(first,last,t)*100000)/100000);
    }
    let from = a.parts ??= splitValue(first), to = b.parts ??= splitValue(last);
    if (from.length !== to.length || from.some((v,i)=>!(i%2) && v!==to[i])) {
      if (property !== "transform") return t => t < .5 ? first : last;
      from = a.matrix ??= matrixParts(first);
      to = b.matrix ??= matrixParts(last);
    }
    // Fold fixed units, perspective and axes into the surrounding strings.
    // Only the components that move need work on a display callback.
    const text = [from[0]], starts = [], ends = [];
    for (let i=1; i<from.length; i+=2) {
      if (from[i]===to[i]) text[text.length-1] += from[i] + from[i+1];
      else {
        starts.push(from[i]);
        ends.push(to[i]);
        text.push(from[i+1]);
      }
    }
    return t => {
      let output = text[0];
      for (let i=0;i<starts.length;i++) output += Math.round(mix(starts[i],ends[i],t)*100000)/100000 + text[i+1];
      return output;
    };
  }

  // Cached shade/turn arrays are immutable and fully specified. Compile
  // their interpolation functions once. Each live element keeps its own
  // cursor and inline-style snapshot, never another card’s current pose.
  const reusableFrames = new WeakSet();
  const programs = new WeakMap();
  function compileFrames(element, frames, properties) {
    if (programs.has(frames)) return programs.get(frames);
    const definitions = properties.map(property => {
      const points = frames.flatMap((f,i) => f[property] === undefined ? [] :
        [{t:f.offset ?? i/(frames.length-1), value:f[property], ease:easingCurve(f.easing)}]);
      if (points[0].t > 0) points.unshift({t:0, value:getComputedStyle(element)[property], ease:easingCurve()});
      if (points.at(-1).t < 1) points.push({t:1, value:getComputedStyle(element)[property]});
      const blends = points.slice(1).map((p,i) => interpolateValue(property,points[i],p));
      return {property, points, blends};
    });
    if (reusableFrames.has(frames)) programs.set(frames, definitions);
    return definitions;
  }

  function frameAnimation(element, keys, options, startTime) {
    const properties = [...new Set(keys.flatMap(key => Object.keys(key)))].filter(p => p !== "offset" && p !== "easing");
    const resting = Object.fromEntries(properties.map(p => [p,element.style[p]]));
    const ease = easingCurve(options.easing);
    let tracks, resolve;
    const finished = new Promise(done => { resolve = done; });
    function setKeyframes(frames) {
      tracks = compileFrames(element, frames, properties).map(({property,points,blends}) => {
        // Most 120 Hz frames are still in the previous segment. Reset only
        // when an easing reverses direction or the trajectory is reframed.
        let i=0, last;
        return t => {
          while (i && t<points[i].t) i--;
          while (i+2<points.length && t>points[i+1].t) i++;
          const start=points[i], end=points[i+1];
          const f = end.t>start.t ? (t-start.t)/(end.t-start.t) : 1;
          const value = blends[i](start.ease(Math.max(0,Math.min(1,f))));
          if (last !== value) { element.style[property] = value; last = value; }
        };
      });
    }
    setKeyframes(keys);
    // A group of flight tracks shares its first paint timestamp, even
    // if preparing SVG faces took a frame. Standalone effects keep the
    // time at which they were requested so a late callback can finish.
    const delay = Math.max(0,options.delay || 0);
    const due = (startTime ?? performance.now()) + delay;
    let started = startTime == null ? due : undefined;
    const promote = properties.includes("transform") &&
      (element.classList?.contains("card") || element.classList?.contains("card-flight-planes"));
    function release() {
      frameEffects.delete(draw);
      if (promote) element.classList.remove("raf-transform");
      resolve();
    }
    function draw(now) {
      if (delay && now < due) return;
      started ??= Math.max(due, now);
      render(Math.max(0,Math.min(1,(now-started)/options.duration)));
    }
    function render(progress) {
      const t = ease(progress);
      for (const track of tracks) track(t);
      if (progress === 1) release();
    }
    draw.release = release;
    try {
      if (promote) element.classList.add("raf-transform");
      if (!delay) render(0);
      frameEffects.add(draw);
      if (frameRequest == null) frameRequest = requestFrame(drawEffects);
    } catch (error) {
      release();
      Object.assign(element.style,resting);
      throw error;
    }
    return {finished, get startTime() { return started == null ? null : started-delay; },
      effect:{setKeyframes, getComputedTiming:()=>({endTime:delay+options.duration})}, finish:() => render(1), cancel() {
      release(); Object.assign(element.style,resting);
    }};
  }

  const effectTimes=new WeakMap();
  // Leave native animations pending until their first composited frame.
  // Forcing startTime to the JS submission time on a busy WebView can
  // spend the entire flight preparing its first frame.
  const canSchedule = () => verifiedClock==="native" && "ready" in Animation.prototype &&
    document.timeline?.currentTime != null;
  function startAnimation(element, keys, options, epoch) {
    if (verifiedClock === "native") {
      let animation;
      try {
        animation = element.animate(keys,options);
        if (!animation?.finished?.then || typeof animation.cancel!=="function") throw Error("Incomplete animation");
        if (Number.isFinite(options.duration) && options.iterations==null && !options.endDelay) {
          effectTimes.set(animation,options.duration+(options.delay || 0));
        }
        if (epoch != null && document.timeline?.currentTime != null) {
          try { animation.startTime = epoch; } catch { /* WebView owns the timeline. */ }
        }
        return animation;
      } catch {
        if (animation) discardPending([animation]);
        // Fall back for this property only.
      }
    }
    return frameAnimation(element,keys,options,epoch);
  }

  function cancelEffects(effects) {
    for (const effect of effects) {
      try { effect.cancel(); } catch { /* A removed target can reject cancellation. */ }
    }
    if (!frameEffects.size && frameRequest != null) {
      cancelFrame(frameRequest);
      frameRequest = null;
    }
  }

  function discardPending(effects) {
    for (const effect of effects) {
      try { effect?.finished?.catch(()=>{}); } catch {}
      try { effect?.ready?.catch(()=>{}); } catch {}
    }
    cancelEffects(effects);
  }

  async function finishTogether(effects, signal, onLand, duration, grace = 600) {
    // A stalled compositor or suspended rAF must not block the next room
    // revision. Only release this visual group. Never reissue a game action.
    let timeout, release, watching=true;
    const interrupted = new Promise(resolve => { release = resolve; });
    const abort = () => release(false);
    const completed = Promise.all(effects.map(effect => effect.finished));
    try {
      signal.addEventListener("abort", abort, {once:true});
      if (signal.aborted) abort();
      // The exact duration is known for a flight and its shadow. Querying
      // computed timing after attaching each layer can force a style flush.
      const end = duration ?? Math.max(0, ...effects.map(animation => {
        const time = effectTimes.get(animation) ?? animation.effect?.getComputedTiming?.().endTime;
        return Number.isFinite(time) ? time : 2500;
      }));
      const pending = effects.find(a=>a.pending && a.ready);
      function arm(wait){
        clearTimeout(timeout);
        timeout = setTimeout(() => release(true), Math.ceil(wait) + grace);
      }
      arm(end + (pending ? 1600 : 0));
      if (pending) pending.ready.then(()=>{
        if(watching && !signal.aborted) arm(end);
      },()=>{});
      const timedOut = await Promise.race([completed.then(() => false), interrupted]);
      watching=false;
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
      watching=false;
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      cancelEffects(effects);
    }
  }

  function animate(element, keys, options, signal, observeStart) {
    if (!element || signal.aborted) return;
    const duration = gameDuration(options.duration);
    const track=startAnimation(element, keys, {...options, duration});
    if (observeStart && track.ready) track.ready.then(()=>{
      if (signal.aborted || !Number.isFinite(track.startTime)) return;
      try { observeStart(track.startTime+duration); }
      catch { checkClockAgain=true; } // The normal run loop still owns the hand.
    },()=>{});
    return finishTogether([track], signal, null, duration);
  }

  // Decorative motion uses the same clocks as card flights. A fresh lobby
  // can animate immediately, before the table has tested the native clock.
  async function animateArtwork(element, keys, options, signal) {
    if (signal.aborted) return;
    try { await finishTogether([startAnimation(element,keys,{...options,fill:"both"})],signal); }
    catch { checkClockAgain = true; }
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
    let frame = requestFrame(() => { frame = requestFrame(open); });
    function settle() {
      cancelFrame(frame);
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
    const parents = new Map(), boxes = new Map();
    return element => {
      if (!boxes.has(element)) boxes.set(element,footprint(element, parents));
      return boxes.get(element);
    };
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
  function footprint(element, parents, dx = 0, dy = 0) {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const {matrix,resting} = axes(element,parents);
    const width = element.offsetWidth, height = element.offsetHeight;
    return {
      x: rect.left + rect.width / 2 + dx * matrix.a + dy * matrix.c,
      y: rect.top + rect.height / 2 + dx * matrix.b + dy * matrix.d,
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

  function releasePose(card, dx = 0, dy = 0) {
    let pose;
    try { pose = footprint(card, null, dx, dy); } catch { return null; }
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
    const started = canSchedule() ? null : performance.now();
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
    copy.classList?.remove?.("raf-transform");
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

  // During rotation, all overlapping flights share one read per layer.
  // Read the new endpoints before changing any running keyframes.
  const flights = new Map();
  // The score screen and the deal share the same slots, but labels and
  // badges can move a fan. Recheck all endpoints once after the browser
  // has laid out the announced trump, before the flight window opens.
  function validateTargets(layer) {
    const members=flights.get(layer);
    if(!members?.size)return;
    const read=measureGroup(),bounds=layer.getBoundingClientRect(),writes=[];
    for(const target of members) {
      const change=target(bounds,read,true);
      if(change)writes.push(change);
    }
    for(const apply of writes)apply();
  }
  let resizeFrame = null, resizeWrite = null;
  function queueResize() {
    if (resizeFrame != null) return;
    // Queue both phases now. TableFrames defers requests made inside a
    // measurement to the following frame, which is too late for rotation.
    const writes = [];
    function apply() {
      resizeWrite = null;
      for (const write of writes) {
        try { write(); } catch { /* The animation may already have ended. */ }
      }
    }
    resizeFrame = measureFrame(() => {
      resizeFrame = null;
      const measure = measureGroup();
      for (const [layer, members] of flights) {
        const bounds = layer.getBoundingClientRect();
        for (const read of members) {
          try {
            const update = read(bounds,measure);
            if (update) writes.push(() => { if (members.has(read)) update(); });
          } catch { /* A detached target keeps its original trajectory. */ }
        }
      }
      if (!window.TableFrames?.measure) apply();
    });
    if (window.TableFrames?.measure) resizeWrite = requestFrame(apply);
  }
  function trackFlight(layer, read) {
    if (!flights.size) window.addEventListener("resize", queueResize);
    if (!flights.has(layer)) flights.set(layer, new Set());
    const members = flights.get(layer);
    members.add(read);
    return () => {
      members.delete(read);
      if (!members.size) flights.delete(layer);
      if (!flights.size) {
        window.removeEventListener("resize", queueResize);
        if (resizeFrame != null) cancelFrame(resizeFrame);
        if (resizeWrite != null) cancelFrame(resizeWrite);
        resizeFrame = resizeWrite = null;
      }
    };
  }

  // The shape of a turn and its shadow is independent of screen geometry.
  const flightStyles = new Map();
  function flightStyle(flip, flipAxis, slam, drop, insert) {
    const key = [flip,flipAxis,slam,drop,insert].join("|");
    if (flightStyles.has(key)) return flightStyles.get(key);
    const turn = turnPath(flip);
    const horizontalEdge = flipAxis === "x";
    const rotation = turn && turn.map(([offset,angle,tilt,easing="linear"]) => ({
      offset, easing, transform:"perspective(520px) " + (horizontalEdge
        ? "rotateX(" + angle + "deg) rotateY(" + tilt + "deg)"
        : "rotateY(" + angle + "deg) rotateX(" + tilt + "deg)")
    }));
    const shadowPath = turn || [[0,0],[slam ? .4 : .5,0],[1,0]];
    const shade = shadowPath.map(([offset,angle,,easing="linear"]) => {
      const lift = drop ? 1 - offset : insert ? 0 : 4 * offset * (1-offset);
      const projection = Math.max(.12, Math.abs(Math.cos(angle*Math.PI/180)));
      const scale = horizontalEdge ? ".98," + projection : projection + ",.98";
      return {offset, easing, transform:"translate(" + (1+3*lift) + "px," + (2+8*lift) + "px) scale(" + scale + ")",
        opacity:(.27-.1*lift)*(.55+.45*projection)};
    });
    reusableFrames.add(shade);
    if (rotation) reusableFrames.add(rotation);
    const style = {rotation, shade};
    flightStyles.set(key,style);
    return style;
  }

  function flightBody(face, flip, flipAxis) {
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
    const shadow = document.createElement("div");
    shadow.className = "card-flight-shadow";
    object.append(shadow);
    object.append(planes);
    return {object, planes, shadow, front};
  }

  function motionLayer(){
    const node=document.createElement("div");
    node.setAttribute("aria-hidden","true");
    node.inert=true;
    node.style.cssText="position:fixed;inset:0;pointer-events:none;z-index:1000;overflow:hidden;contain:layout paint";
    return node;
  }

  // Let the renderer encounter the card materials once under the opaque
  // tabletop. Use public examples only. No draw, timer or deal waits for
  // this optional pass. The small tile goes away after its first paints.
  let sampled=false,scheduledSample=null;
  function prepareSurface(phase){
    // A resumed table can receive a drag before it has animated anything.
    // A drop must replace the finger in the same paint, so verify the native
    // clock on entry. A new move can cancel this empty run without waiting.
    if(phase==="play" && !verifiedClock && !active && !document.hidden && !reduced()){
      run([],()=>{}).catch(()=>{checkClockAgain=true;});
    }
    if(sampled || scheduledSample!=null || reduced() || document.hidden || !window.TableCards?.create ||
        !window.CSS?.supports?.("contain","strict")) return;
    // The initial table layout, seats and first input get the first paint.
    // Do not add another SVG tree in their render task. This pass is optional
    // and the original cards remain available even if the device never idles.
    if(window.requestIdleCallback){
      scheduledSample=window.requestIdleCallback(deadline=>{
        scheduledSample=null;
        if(document.hidden || reduced() || document.getElementById("game")?.hidden)return;
        if(deadline.timeRemaining()<5)return prepareSurface();
        mountSamples();
      });
    } else if(phase!=="lottery"){
      // Without an idle callback the opening frame already needs the
      // table and the actual first draw. Do not render a second, hidden
      // set of sample cards in that same frame.
      requestFrame(()=>{if(!sampled&&!reduced()&&!document.hidden)mountSamples();});
    }
  }
  function mountSamples(){
    const shell=document.querySelector("#game .game-shell");
    const felt=shell?.querySelector(".felt-body");
    if(!felt || !window.matchMedia?.("(orientation: portrait) and (max-width:760px), (orientation:landscape) and (min-aspect-ratio:6/5) and (max-height:900px)")?.matches)return;
    // A blur cached at a fixed example width still makes the GPU raster
    // the entire shadow stack on the first landing. Use the real fan size.
    // Its CSS block size is 1.6 card widths, including safe-area layouts.
    // Read before adding anything. The viewport rectangle can be rotated.
    const lane=document.getElementById("player-hand");
    const measured=lane?parseFloat(getComputedStyle(lane).height)/1.6:0;
    const width=measured>0&&Number.isFinite(measured)?measured:55;
    sampled=true;
    const tile=document.createElement("div");
    tile.className="ij-card-materials";
    tile.setAttribute("aria-hidden","true");
    tile.inert=true;
    tile.style.cssText="position:absolute;grid-area:1/1;inset:0;margin:auto;width:min(260px,90%);height:min(90%,"+
      Math.max(160,Math.ceil(width*1.46+38))+"px);contain:strict;overflow:hidden;z-index:-1;pointer-events:none";
    const fan=document.createElement("div");
    fan.className="ij-warm-hand";
    fan.style.cssText="position:absolute;inset:0;--hand-card:"+width+"px";
    for(const [i,suit,rank] of [[1,3,14],[2,2,13]]){
      const face=window.TableCards.create({id:suit<0?"2-6":suit+"-"+rank,suit,rank},{deck:"default",interactive:true});
      face.style.cssText="position:absolute;top:17px;width:var(--hand-card);left:"+(i*34-26)+"px;transform-origin:50% 95%;transform:translateY(3.84px);rotate:"+((i-2)*.9)+"deg";
      fan.append(face);
    }
    // A slow first composite can miss the face-up part of a short flip.
    // Give the court atlas and foil a persistent face-up sample as well.
    const silver=window.TableCards.create({id:"2-6",suit:-1,rank:15},{deck:"default",interactive:true});
    const still=flightBody(silver,"deal","x");
    still.object.className="ij-sample-flight";
    still.object.style.cssText="position:absolute;left:157px;top:17px;width:"+Math.round(width)+
      "px;height:"+Math.round(width*1.46)+"px;contain:size layout style;will-change:transform;transform:rotate(8deg)";
    still.planes.style.transform="perspective(520px) rotateX(330deg)";
    tile.append(still.object,fan);
    let timer,removed=false;
    const clear=()=>{
      if(removed)return;
      removed=true;
      clearTimeout(timer);
      window.removeEventListener("pagehide",clear);
      document.removeEventListener("visibilitychange",clear);
      window.removeEventListener("tablemotionchange",clear);
      tile.remove();
    };
    try{
      shell.insertBefore(tile,felt);
      window.addEventListener("pagehide",clear,{once:true});
      document.addEventListener("visibilitychange",clear,{once:true});
      window.addEventListener("tablemotionchange",clear,{once:true});
      timer=setTimeout(clear,850);
    }catch{clear();}
  }

  // Between hands prepare only public artwork. No identity, rank or future
  // ordering ever enters the reserve. A full packet uses exactly 36 backs.
  let reserve=null;
  const stagedLayers=new WeakMap();
  // Only unlabelled, detached backs survive between hands. The stock
  // depends on the edition, never on which card or player will be next.
  const spares=[];
  let spareEdition=null,spareRequest=null;
  function stopSpares(drop=false){
    if(spareRequest!=null)window.cancelIdleCallback(spareRequest);
    spareRequest=null;
    if(drop){spares.length=0;spareEdition=null;}
  }
  function makeSpare(){
    const body=flightBody(null,null,"y");
    body.object.style.opacity="0";
    return body;
  }
  function collectSpare(body){
    if(spares.length>=36 || document.hidden || reduced())return;
    const back=body.planes.lastElementChild;
    if(!back?.classList?.contains("card-back") || back.dataset.edition!==spareEdition)return;
    body.front?.remove();
    if(body.planes.childElementCount!==1)return;
    body.front=body.frontFor=body.compiled=null;
    back.style.transform="none";
    body.planes.classList.remove("flat-flight");
    // Staged backs must be transparent until the next packet takes over.
    body.object.style.opacity="0";
    body.object.style.transform="";
    spares.push(body);
  }
  function prepareSpares(){
    if(window.TableGL?.ready && spareEdition==="default")return;
    if(spareRequest!=null || spares.length>=36)return;
    function run(deadline){
      spareRequest=null;
      if(document.hidden || reduced() || reserve || active)return;
      for(let i=0;i<3 && spares.length<36 && deadline.timeRemaining()>3;i++)spares.push(makeSpare());
      if(spares.length<36)spareRequest=window.requestIdleCallback(run);
    }
    spareRequest=window.requestIdleCallback(run);
  }
  function clearTracks(bodies){
    if(!bodies)return;
    for(const item of bodies){
      if(item.compiled)discardPending(item.compiled.tracks);
      item.compiled=null;
    }
  }
  function discardReserve(drop=true){
    stopSpares(drop);
    if(!reserve)return;
    if(reserve.id!=null)window.cancelIdleCallback(reserve.id);
    clearTracks(reserve.bodies);
    reserve.layer.remove();
    reserve=null;
  }
  function prepareDeck(view,prepareHand) {
    window.TableGL?.prepare?.(view);
    if (!window.requestIdleCallback || !window.cancelIdleCallback || !Element.prototype.animate ||
        !window.Animation || !("ready" in Animation.prototype)) return;
    const round=view.phase==="round" ? view.round+1 : view.round;
    const edition=deck()?.firstElementChild?.dataset.edition;
    if(edition!==spareEdition || document.hidden || reduced() || view.phase==="end")stopSpares(true);
    spareEdition=edition;
    if (!Number.isInteger(round) || round<12 || round>=20 || !["round","dealing"].includes(view.phase) ||
        document.hidden || reduced() || view.players.some(p=>p.hand.length)) {
      if(reserve)discardReserve(false);
      if (!active && view.phase==="play" && view.round>=11 && view.round<19 &&
          view.players.some(p=>p.hand.length>0) && view.players.every(p=>p.hand.length<=2) &&
          !document.hidden && !reduced())prepareSpares();
      return;
    }
    if (reserve?.round===round && reserve.edition===edition) {
      if (view.phase==="dealing" && reserve.phase==="round") {
        reserve.phase="dealing";
        reserve.refresh();
      }
      return;
    }
    discardReserve(false);
    if(active?.preparedDeck && view.phase==="dealing") return;
    const prep=reserve={round,edition,layer:motionLayer(),bodies:[],id:null,phase:view.phase};
    prep.bodies.prepareHand=prepareHand;
    const order=JokerGame.seatOrder(view);
    const head=view.phase==="round" ? order.indexOf(view.dealer)+2 : order.indexOf(view.leader);
    const seats=order.map(seatFor);
    function geometry(){
      const restore=[];
      try {
        const fan=document.getElementById("hand"), blanks=[];
        if(fan && !fan.childElementCount){
          const pitch=fan.style.getPropertyValue("--intervals");
          fan.style.setProperty("--intervals","8");
          restore.push(()=>{
            for(const blank of blanks)blank.remove();
            if(pitch)fan.style.setProperty("--intervals",pitch);else fan.style.removeProperty("--intervals");
          });
          for(let i=-4;i<=4;i++){
            const card=document.createElement("span");
            card.className="card";
            card.style.cssText="visibility:hidden;pointer-events:none";
            card.style.setProperty("--tilt",i*.9+"deg");
            card.style.setProperty("--drop",(.24*i*i)+"px");
            blanks.push(card);
          }
          fan.append(...blanks);
        }
        // A compact orientation can intentionally suppress the side fans.
        // Read all target rectangles in one pass and use the avatar in
        // that case instead of revealing hidden cards just to measure them.
        const read=measureGroup();
        const source=read(deck());
        const dest=seats.map(seat=>read(seat?.querySelector("[data-hand-source]") || playerAnchor(seat)) ||
          read(seat?.querySelector(".avatar") || seat));
        const positions=blanks.length ? blanks : handCards();
        return {source,dest,slots:positions.map(read),origin:prep.layer.getBoundingClientRect(),
          width:window.innerWidth,height:window.innerHeight,scale:window.devicePixelRatio};
      } finally { for(const run of restore)run(); }
    }
    let shape;
    prep.refresh=()=>{
      if (prep.bodies.shape || !prep.layer.isConnected) return;
      try{ shape=geometry(); }catch{ return; }
      if(shape.source && shape.dest.every(Boolean) && shape.slots.length===9 && shape.slots.every(Boolean)){
        prep.bodies.invalid=false;
        prep.bodies.shape=shape;
      }
    };
    function fill(deadline) {
      if (prep!==reserve) return;
      prep.id=null;
      if (document.hidden || reduced()) return discardReserve();
      if(deadline.timeRemaining()<=2){
        prep.id=window.requestIdleCallback(fill);
        return;
      }
      const batch=[];
      if(!prep.layer.isConnected)document.body.append(prep.layer);
      try { shape??=geometry(); } catch { return discardReserve(); }
      // The score screen may have different label widths. Its geometry
      // can compile provisional paths, never determine final landing points.
      prep.bodies.estimate=shape;
      if(!prep.bodies.invalid && prep.phase==="dealing" && shape.source && shape.dest.every(Boolean) &&
        shape.slots.length===9 && shape.slots.every(Boolean))prep.bodies.shape=shape;
      if(window.TableGL?.ready && edition==="default")return;
      while (batch.length<12 && prep.bodies.length<36 && deadline.timeRemaining()>2){
        const i=prep.bodies.length,position=(head+i)%4,own=order[position]===0;
        const body=spares.pop() || makeSpare();
        if (!own)body.planes.classList.add("flat-flight");
        const from=shape.source,anchor=own ? shape.slots[Math.floor(i/4)] : shape.dest[position];
        if(from && anchor){
          const w=Math.max(24,Math.min(from.w,49)),angle=((i+position)%7)-3;
          const to=own ? anchor : at(anchor,w*.6,w*.88,angle);
          const plan=prepareFlight(prep.layer,from,to,{origin:shape.origin,prepared:body,face:own,
            size:own ? anchor : null,flip:own?"deal":null,
            flipAxis:own||position%2===0?"x":"y",duration:250,compile:true}, {aborted:false});
          try { plan.start(null,[],gameDuration(58)*i); }
          catch { body.compiled=null; }
        }
        prep.bodies.push(body);
        batch.push(body.object);
      }
      if(batch.length){
        prep.layer.append(...batch);
      }
      if (prep.bodies.length<36) prep.id=window.requestIdleCallback(fill);
    }
    prep.id=window.requestIdleCallback(fill);
  }
  function takeDeck(frames) {
    if (!reserve || !frames.length) return;
    const index=frames.findIndex(e=>e.type==="deal"),first=frames[index];
    const packet=frames.slice(index,index+36);
    const valid=first && packet.length===36 && packet.every((e,i)=>e.type==="deal" &&
      e.state.round===reserve.round && e.state.players.length===4 &&
      e.state.players[e.seat]?.hand.length===1+Math.floor(i/4)) &&
      packet[35].state.players.every(p=>p.hand.length===9);
    if (!valid || first.state.round!==reserve.round ||
        reserve.edition!==deck()?.firstElementChild?.dataset.edition ||
        frames.filter(e=>e.type==="deal").length!==36 || reduced()) {
      discardReserve();
      return;
    }
    const {layer,bodies,id}=reserve;
    if(window.TableGL?.ready && reserve.edition==="default" && index<=1 &&
       packet.filter(e=>e.seat===0 && /^[0-3]-(?:[6-9]|1[0-4])$/.test(e.card?.id)).length===9){
      clearTracks(bodies);
      for(const body of bodies)body.object.remove();
      bodies.length=0;
      bodies.gl=true;
    }
    bodies.scoreTransition=reserve.phase==="round";
    if(bodies.scoreTransition || !bodies.shape)bodies.refresh=reserve.refresh;
    // Mobile viewport getters can flush the entire dirty table. Validate
    // them before the shuffle mutates it, then invalidate on resize.
    const extent=bodies.shape||bodies.estimate;
    if(extent && (extent.width!==window.innerWidth || extent.height!==window.innerHeight ||
        extent.scale!==window.devicePixelRatio))bodies.estimate=bodies.shape=null;
    if(id!=null)window.cancelIdleCallback(id);
    reserve=null;
    if(!layer.isConnected)document.body.append(layer);
    stagedLayers.set(layer,bodies);
    if(active)active.preparedDeck=bodies;
    return layer;
  }
  function invalidateGeometry(){
    if(reserve){reserve.bodies.estimate=reserve.bodies.shape=null;reserve.bodies.invalid=true;}
    if(active?.preparedDeck)active.preparedDeck.estimate=active.preparedDeck.shape=null;
  }
  window.addEventListener("orientationchange",invalidateGeometry);
  window.addEventListener("scroll",invalidateGeometry,{passive:true});
  document.fonts?.addEventListener?.("loadingdone",invalidateGeometry);
  window.addEventListener("pagehide",()=>discardReserve());
  document.addEventListener("visibilitychange",()=>{if(document.hidden)discardReserve()});
  window.addEventListener("tablemotionchange",()=>{if(reduced())discardReserve()});

  // Use spare time during the shuffle/cut to construct the original SVG
  // backs. No stylesheet resolution, layer promotion or layout until use.
  // The queue belongs to one already received packet and one deck edition.
  function warmBacks(frames,signal) {
    const stock=[];
    if (!canSchedule() || !window.requestIdleCallback || !window.cancelIdleCallback) return null;
    let limit=0,found=false;
    for (const e of frames) {
      if (e.type!=="deal") { if(found)break; continue; }
      found=true;
      if (e.seat!==0) limit++;
    }
    if (!limit || limit>36) return null;
    const edition=deck()?.firstElementChild?.dataset.edition;
    // The second packet can borrow the anonymous backs just released by
    // the first. Recheck the edition on take if the table was repainted.
    if (edition && edition===spareEdition) {
      while (stock.length<limit && spares.length) stock.push(spares.pop());
    }
    let id=null;
    function stop() {
      if(id!=null) window.cancelIdleCallback(id);
      id=null;
      signal.removeEventListener("abort",stop);
    }
    function fill(deadline) {
      id=null;
      if (signal.aborted) return;
      for (let i=0; i<3 && stock.length<limit && deadline.timeRemaining()>5; i++) {
        stock.push(flightBody(null,null,"y"));
      }
      if (stock.length<limit) id=window.requestIdleCallback(fill);
    }
    if (stock.length<limit) id=window.requestIdleCallback(fill);
    signal.addEventListener("abort",stop,{once:true});
    return function take(){
      stop();
      return !signal.aborted && edition===deck()?.firstElementChild?.dataset.edition ? stock : [];
    };
  }

  function fitFront(body,face,flip,axis){
    if(body.frontFor===face)return;
    const planes=body.planes,front=makeFace(face);
    if(flip){
      front.style.transform="translateZ(.5px)";
      planes.lastElementChild.style.transform=(axis==="x"?"rotateX(180deg)":"rotateY(180deg)")+" translateZ(.5px)";
      if(body.front)body.front.replaceWith(front);
      else planes.prepend(front);
    }else planes.replaceChildren(front);
    body.front=front;
    body.frontFor=face;
  }

  function retime(compiled,slot){
    if(!compiled || compiled.slot===slot)return compiled;
    try{
      for(const a of compiled.tracks){
        a.effect.updateTiming({delay:slot});
        const delay=a.effect.getTiming().delay;
        if(!Number.isFinite(delay) || Math.abs(delay-slot)>1e-5)throw Error("Unsupported timing change");
      }
      compiled.slot=slot;
      return compiled;
    }catch{
      discardPending(compiled.tracks);
      return null;
    }
  }
  // A played face belongs to its slot until the trick is picked up. Keep
  // its detached print, shadow and wrapper for that one pickup. A replaced
  // slot automatically drops the cache entry. A deck change can reprint a
  // slot in place, so check the artwork before reusing the flight.
  const playedFlights = new WeakMap();
  function takePlayedFlight(face) {
    const body = playedFlights.get(face);
    if (!body) return;
    playedFlights.delete(face);
    if (body.front.dataset.edition !== face.dataset.edition ||
        body.front.dataset.cardId !== face.dataset.cardId ||
        body.front.className !== face.className) return;
    body.frontFor = face;
    return body;
  }
  function prepareFlight(layer, from, to, {face, size, origin, flip, flipAxis = "y", via, duration, slam = false, insert = false, onLand, landing, departure, drawSide, drop = false, backs, prepared, plannedAt = 0,compile=false,glTile, toPile = false, kind = "play"}, signal) {
    if (!from || !to || signal.aborted) return;
    const width = Math.max(1, (size?.width ?? face?.offsetWidth) || Math.max(from.w,to.w));
    const height = Math.max(1, (size?.height ?? face?.offsetHeight) || Math.max(from.h,to.h));
    const opponent = flip === "play" || flip === "show-then-turn-down";
    if(glTile!=null){
      const pose=p=>"translate3d("+(p.x-origin.left-width/2)+"px,"+(p.y-origin.top-height/2)+"px,0) rotate("+p.r+"deg) scale("+p.w/width+","+p.h/height+")";
      const {path,easing}=travelPath(from,to,{pose,fade:!face});
      const {shade,rotation}=flightStyle(flip,flipAxis,false,false,false);
      return {path,easing,shade,rotation,width,height,tile:glTile,duration:gameDuration(duration)};
    }
    const body = prepared || backs?.pop() || flightBody(face,flip,flipAxis);
    const {object, planes, shadow} = body;
    if (!prepared) object.style.opacity = "";
    if (prepared && face && !compile) fitFront(body,face,flip,flipAxis);
    if (face && flip) planes.classList?.remove?.("flat-flight");
    else planes.classList?.add?.("flat-flight");
    if (body.w!==width) { object.style.width = width + "px"; body.w=width; }
    if (body.h!==height) { object.style.height = height + "px"; body.h=height; }
    if (!origin) origin = layer.getBoundingClientRect();
    const pose = p => "translate3d(" + (p.x - origin.left - width / 2) + "px," + (p.y - origin.top - height / 2) + "px,0)" +
      " rotate(" + p.r + "deg) scale(" + p.w / width + "," + p.h / height + ")";
    const trajectory = {pose, via, slam, insert, drawSide, drop, fade:flip === "hide" || !face,
      opponent};
    const signature = prepared ? [from.x,from.y,from.w,from.h,from.r,to.x,to.y,to.w,to.h,to.r,width,height,origin.left,origin.top,flipAxis,flip].join('/') : null;
    const cached=signature && body.compiled?.signature===signature ? body.compiled : null;
    const {path, easing} = cached?.curve || travelPath(from, to, trajectory);
    const {rotation, shade} = flightStyle(face ? flip : null, flipAxis, slam, drop, insert);
    let untrack;
    function start(epoch, effects, slot) {
      // All planes share an epoch. A late launch still plays its entire path.
      const index = effects.length;
      const packet = slot != null;
      const draw = packet && flip==="show";
      const delay = packet ? slot : plannedAt ? Math.max(0,plannedAt-epoch) : 0;
      const timing = {duration:gameDuration(duration), easing:"linear", fill:packet?"none":"both", delay};
      function schedulePath(keys) {
        if (!draw && (packet || delay) && !trajectory.fade) {
          keys[0].opacity = 1;
          keys[keys.length-1].opacity = 1;
        }
        return keys;
      }
      // Commit the resting transform at launch, after retargeting any
      // prebuilt curves. Park all packet cards at zero scale, including
      // the fading backs. An additional transparent resting style can
      // defer painting a card until takeoff or keep it invisible while
      // JS is busy. With fill:none only the original flight keyframes
      // control the fade and the parent hides both the face and shadow.
      if (packet && !compile) {
        object.style.transform = "scale(0)";
        if (!draw) object.style.opacity = "1";
      } else if ((delay || packet) && object.style.opacity!=="0") object.style.opacity = "0";
      const build=compile?{signature,curve:{path,easing},slot,tracks:[],flip,flipAxis}:null;
      if(packet && !build && body.compiled)body.compiled=retime(body.compiled,slot);
      const reusable=body.compiled && body.compiled.slot===slot && body.compiled.flip===flip &&
        body.compiled.flipAxis===flipAxis ? body.compiled : null;
      function submit(node,keys,options){
        if(build){
          const track=new Animation(new KeyframeEffect(node,keys,options),document.timeline);
          // Leave the new track idle until its real release.
          build.tracks.push(track);
          return track;
        }
        let effect=reusable && reusable.tracks[effects.length-index];
        if(effect){
          if (!cached && node===object) effect.effect.setKeyframes(keys);
          effect.play();
        }
        else effect=packet ? node.animate(keys,options) : startAnimation(node,keys,options,epoch);
        effects.push(effect);
        return effect;
      }
      const moving = submit(object,schedulePath(path), {...timing,easing,fill:packet?"none":delay?"forwards":"both"});
      submit(shadow,shade,timing);
      if (rotation) submit(planes,rotation,timing);
      if (build) { body.compiled=build;return; }
      // Observe the actual travel clock, never the shadow, the flip, the
      // shuffle or an idle animation compiled for a future deal.
      flightProbe?.(kind, moving, delay, timing.duration, signal);
      if (body.compiled && body.compiled!==reusable)discardPending(body.compiled.tracks);
      body.compiled=null;
      const end = effects.length;
      function reframe(bounds,read,verify=false) {
        const sameLayer=bounds.width===origin.width && bounds.height===origin.height &&
          bounds.left===origin.left && bounds.top===origin.top;
        if(sameLayer && !verify)return;
        const next = landing?.(read);
        if (next) {
          const source=departure?.(read)||from;
          if (sameLayer && verify && ["x","y","w","h","r"].every(k=>source[k]===from[k] && next[k]===to[k])) return;
          origin = bounds;
          const updated = travelPath(source, next, trajectory).path;
          return () => moving.effect.setKeyframes(schedulePath(updated));
        } else if (Math.abs(bounds.width - origin.width) > 80) {
          // A rotation can move both ends of a short, intermediate cut or tuck.
          // Settle just this flight. The remaining deals keep their own clocks.
          return () => { for (let n = index; n < end; n++) effects[n].finish(); };
        }
      }
      untrack = trackFlight(layer, reframe);
      return timing.delay + timing.duration;
    }
    function release() {
      untrack?.();
      object.remove();
      if (toPile && !signal.aborted && body.front) {
        // The pickup has one plane. Strip the reverse only after the full
        // flip and all its effects have been released from the live layer.
        if (flip) {
          planes.lastElementChild?.remove();
          body.front.style.transform = "none";
        }
        playedFlights.set(face,body);
      }
      if (backs && !signal.aborted && backs.length < 10) backs.push(body);
    }
    return {object, start, onLand, release, plannedAt};
  }

  // Build all faces and curves off the live tree. Simultaneous cards land
  // together, with one timeline origin, one abort hook and one watchdog.
  async function runFlights(layer, plans, signal) {
    if (!plans.length || signal.aborted) return;
    const effects = [];
    let submitted = false;
    try {
      if (plans.length === 1) layer.append(plans[0].object);
      else layer.append(...plans.map(plan => plan.object));
      const epoch = canSchedule() && !plans.some(p=>p.plannedAt) ? null : performance.now();
      let end = 0;
      for (const plan of plans) end = Math.max(end, plan.start(epoch,effects));
      const land = plans.length === 1 ? plans[0].onLand : () => {
        for (const plan of plans) plan.onLand?.();
      };
      submitted = true;
      await finishTogether(effects, signal, land, end);
    } finally {
      // An exception when constructing a later track must not leave any
      // already-started animation or frame callback in the shared queue.
      if (!submitted) cancelEffects(effects);
      for (const plan of plans) plan.release();
    }
  }

  function fly(layer, from, to, options, signal) {
    const plan = prepareFlight(layer, from, to, options, signal);
    return plan ? runFlights(layer, [plan], signal) : Promise.resolve();
  }

  // Submit the whole packet in one task. The browser chooses the common
  // start after layout and upload. No per-card startTime writes or JS
  // callbacks are needed for a card to leave the deck or to land.
  // The worker receives public backs and the nine local prints only. Keep
  // interactive buttons, masks, cue, counts and audio on the game's clock.
  function gpuPacket(layer,entries,gap,signal,arrival,early,resume){
    const effects=[],duration=entries[0].spec.duration;
    const cue=Math.max(performance.now(),early.at||0);
    const epoch=cue+early.leadIn;
    let pulse,ticket;
    function start(a,at){
      effects.push(a);
      a.finished.catch(()=>{});
      a.startTime=at;
      if(!Number.isFinite(a.startTime)||Math.abs(a.startTime-at)>.01)throw Error("Missing shared timeline");
    }
    try{
      for(let i=0;i<entries.length;i++){
        const node=entries[i].own;
        if(node)start(node.animate([{visibility:"hidden"},{visibility:"hidden"}],
          {duration:0,delay:i*gap+duration,fill:"backwards",easing:"linear"}),epoch);
      }
      if(early.trump){
        pulse=early.trump.animate(accentKeys(),{duration:early.leadIn,easing:easeOut});
        start(pulse,cue);
      }
      ticket=window.TableGL.start(layer,entries.map(e=>e.spec),epoch,gap,signal);
    }catch{ /* Fall through to the native tracks without a visible frame. */ }
    if(!ticket){discardPending(effects);return null;}
    flightProbe?.("deal", {startTime:epoch}, 0, duration+(entries.length-1)*gap, signal);
    if(pulse)early.cued=pulse.finished.then(()=>true,()=>false);
    let release;
    const rendering=ticket.then(kind=>{
      if(!signal.aborted && (kind==="resized" || kind==="failed"))release=resume(epoch);
    });
    const counters=(async()=>{
      await waitReal(epoch-performance.now(),signal);
      if(signal.aborted)return;
      if(!TableFeedback.scheduleDeal?.(entries.length,gap,Math.max(0,performance.now()-epoch),signal)){
        cardClock(entries.length,signal,epoch,gap).forEach(sound=>sound.then(()=>{
          if(!signal.aborted)TableFeedback.deal();
        }));
      }
      for(let i=0;i<entries.length;i++){
        await waitReal(epoch+duration+i*gap-performance.now(),signal);
        if(signal.aborted)return;
        arrival(i);
      }
    })();
    const masks=finishTogether(effects,signal,null,Math.max(0,epoch-performance.now())+duration+(entries.length-1)*gap);
    return Promise.all([rendering,counters,masks]).finally(()=>release?.());
  }

  function nativePacket(layer, entries, gap, signal, onArrival, onDraw, earliest, leadIn=0, early) {
    const effects=[], plans=[], landings=[], masks=[];
    // In a preloaded packet the first card needs its own epoch. Keeping a
    // zero delay on the first path avoids a compositor stall on takeover
    // from the pulse. If the shuffle already ended, use relative delays.
    const offset=early?.trump?0:leadIn;
    let end=0,ready,finished,pulse;
    function cleanup() {
      for (const p of plans) p.release();
    }
    try {
      for (const {own,plan} of entries) {
        plans.push(plan);
        const i=plans.length-1;
        const start=effects.length;
        end=plan.start(null,effects,offset+i*gap);
        landings.push(effects[start]);
        // Reveal the real card at the same time as its flying copy ends.
        if (own) {
          // Keep the same visibility state as the per-card path. Using
          // opacity here promotes neighbouring overlapping cards and
          // changes rasterisation of the printed indices in the fan.
          const mask=own.animate([{visibility:"hidden"},{visibility:"hidden"}],
            {duration:0,delay:end,fill:"backwards",easing:"linear"});
          masks.push(mask);
          effects.push(mask);
        }
      }
      if(early?.trump){
        // On an already announced table the trump label is final. Put its
        // full pulse on the same clock as the 36 paths, before the shuffle
        // ends. If any track rejects the common epoch, replay the cue alone.
        pulse=early.trump.animate(accentKeys(),{duration:leadIn,easing:easeOut});
        effects.push(pulse);
        early.cued=pulse.finished.then(()=>true,()=>false);
      }
      const waiting=[];
      for (const a of effects) {
        const pending=a?.ready;
        if (typeof a?.finished?.then!=="function" || typeof pending?.then!=="function" ||
            typeof a.cancel!=="function") throw Error("Incomplete Web Animations support");
        waiting.push(pending);
      }
      finished=landings.map(a=>a.finished);
      const pending=plans.filter(p=>p.object.parentNode!==layer);
      if (pending.length) layer.append(...pending.map(p=>p.object));
      ready=Promise.all(waiting);
    } catch {
      // Reject the entire packet before the first paint on partial WebViews.
      discardPending(effects);
      cleanup();
      return null;
    }
    const first=landings[0];
    let closed=false, rejected=false;
    const wake = async () => {
      if (signal.aborted || closed) return;
      // Do not spend the first flight preparing compositor layers. If the
      // shuffle is still running, shift the tracks as a group before paint.
      if (earliest!=null) {
        const epoch=Math.max(earliest,first.startTime??performance.now());
        try{
          for(const a of effects){
            const at=pulse && a!==pulse?epoch+leadIn:epoch;
            if(a.startTime===at)continue;
            a.startTime=at;
            if(!Number.isFinite(a.startTime)||Math.abs(a.startTime-at)>.01)
              throw Error("Shared start time unavailable");
          }
        } catch {
          rejected=closed=true;
          discardPending(effects);
          return;
        }
        const remaining=epoch-performance.now();
        if(remaining>0)await waitReal(remaining,signal);
        if (signal.aborted || closed) return;
      }
      const epoch=(first.startTime ?? performance.now())+offset;
      if(leadIn>0)await waitReal(epoch-performance.now(),signal);
      if (signal.aborted || closed) return;
      const now=performance.now();
      if (!onDraw && TableFeedback.scheduleDeal?.(entries.length,gap,Math.max(0,now-epoch),signal)) return;
      const sounds=cardClock(entries.length,signal,epoch,gap);
      sounds.forEach((sound,i)=>sound.then(()=>{
        if (!closed && !signal.aborted) { if (onDraw) onDraw(i); else TableFeedback.deal(); }
      }));
    };
    // Release a finished mask before later updates of the same card.
    masks.forEach(a=>a.finished.then(()=>{try{a.cancel();}catch{}},()=>{}));
    ready.then(()=>{
      if(leadIn && !closed && !signal.aborted){
        try { validateTargets(layer); } catch { /* Keep the last complete geometry. */ }
      }
      return wake();
    },()=>{});
    finished.forEach((result,i)=>result.then(()=>{
      if (!closed && !signal.aborted) onArrival(i);
    },()=>{}));
    // Bound a stalled pending play task as well as a lost finished event.
    const lead=earliest ? Math.max(0,earliest-performance.now()) : 0;
    return finishTogether(effects,signal,null,end+lead+(pulse?leadIn:0)).then(()=>!rejected).finally(()=>{
      closed=true;
      cleanup();
    });
  }

  // Each ace draw has a 420 ms flight and a 310 ms pause. Only schedule
  // consecutive, already received public draws. Live partial snapshots keep
  // the normal play path. Announcements and the dealer cue follow each draw.
  async function openingPacket(frames,paint,stage,layer,signal) {
    if (!stage || !canSchedule() || frames.length<2 || frames.length>36 ||
        frames.some((e,i)=>e.type!=="lottery" || e.state.phase!=="lottery" ||
          e.state.lottery.length!==i+1 || e.state.lottery[i]?.seat!==e.seat ||
          e.state.lottery[i]?.card?.id!==e.card?.id)) return false;
    const staged=stage(frames);
    if (!staged) return false;
    const {nodes,discard}=staged;
    signal.addEventListener("abort",discard,{once:true});
    try {
      const read=measureGroup(), source=deck(), start=read(source);
      const origin=layer.getBoundingClientRect();
      const entries=nodes.map((face,i)=>{
        const seat=frames[i].seat;
        const finish=read(face);
        const position=seat==null?0:Number(seatFor(seat).dataset.seat);
        return {own:face,plan:prepareFlight(layer,start,finish,{
          face,origin,size:finish,flip:"show",flipAxis:position%2===0?"x":"y",
          kind:"lottery",duration:aceTiming.flight,drawSide:seat==null?null:position,
          landing:measure=>measure(face),departure:measure=>measure(source)
        },signal)};
      });
      if (!entries.every(e=>e.plan)) return false;
      let next=0;
      function draw(i) {
        while (next<=i && !signal.aborted) {
          staged.commit(next);
          paint(frames[next++]);
          TableFeedback.draw();
        }
      }
      function land(i) { draw(i); TableFeedback.tap(); }
      const gap=gameDuration(aceTiming.flight)+gameDuration(aceTiming.hold);
      const batch=nativePacket(layer,entries,gap,signal,land,draw);
      if (!batch) return false;
      await batch;
      if (!signal.aborted) {
        draw(frames.length-1);
        await wait(aceTiming.hold,signal);
      }
      return true;
    } finally {
      signal.removeEventListener("abort",discard);
      discard();
    }
  }

  function measureTuck(seat, to, back) {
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
    return {seats, covers, lip, dx, dy};
  }

  async function tuck(layer, from, to, back, card, own, onLand, signal, origin, {seats,covers,lip,dx,dy}) {
    // Turn the actual print face down outside the edge. The exposed back then
    // slides in the real table's stacking context below the existing pile.
    const face = window.TableCards.create(card);
    await fly(layer, from, lip, {face, origin, flip:own ? "turn-down" : "show-then-turn-down", duration:own ? 325 : 470}, signal);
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
        fly(below, lip, to, {face:back, size:to, insert:true, duration:260, onLand, toPile:true}, signal),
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

  async function shuffle(layer, signal, still, duration = 400, observeStart) {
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
      ], {duration, easing:"ease-in-out"}, signal,side===1?observeStart:null).finally(() => packet.remove());
    });
    try { await Promise.all(packets); }
    finally { reveal(); }
  }

  // Lift the top packet while a single back slides through the cut. Only turn
  // the exposed card on the stretch between the cut and the centre of the felt.
  async function cutForTrump(layer, face, returning, signal, pack = footprint(deck()), display = footprint(face)) {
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
        fly(layer, from, to, {face:back, origin, size:pack, insert:true, duration:cutSlide, kind:"trump"}, signal),
        animate(lid, [
          {translate:"0 0"}, {translate:"2px -4px", offset:.35},
          {translate:"2px -4px", offset:.68}, {translate:"0 0"}
        ], {duration:cutSlide, easing:"ease-in-out"}, signal)
      ]);
    }
    try {
      TableFeedback.move();
      if (returning) {
        await fly(layer, display, lip, {face, origin, size:display, kind:"trump", flip:"turn-down", flipAxis:"x", duration:returnTurn}, signal);
        await slide(lip, pack);
      } else {
        await slide(pack, lip);
        await fly(layer, lip, display, {face, origin, size:display, kind:"trump", flip:"show", flipAxis:"x", duration:295-cutSlide, onLand:TableFeedback.reveal}, signal);
      }
    } finally { lid.remove(); show(); }
  }

  // A single frame clock starts every card at its original absolute offset.
  // When a slow frame spans two starts, launch both in order. The watchdog
  // also releases queued cards if WebView suspends rAF but not JS timers.
  function cardClock(count, signal, began, gap, mode = "cues") {
    const starts = [];
    const arrivals = Array.from({length:count}, () => new Promise(resolve => starts.push(resolve)));

    let next = 0, frame = null, watchdog;
    function stop() {
      if (frame != null) cancelFrame(frame);
      clearTimeout(watchdog);
      signal.removeEventListener("abort", stop);
      while (next < count) starts[next++]();
    }
    function tick(now) {
      frame = null;
      if (signal.aborted) return stop();
      const before = next;
      while (next < count && now - began >= next * gap) starts[next++]();
      if (next === count) return stop();
      // Only the per-card fallback still has flights to prepare. A late
      // audio cue in a submitted packet must not start an rAF polling loop
      // for the rest of the deal, even when several slots expired together.
      if (mode === "ahead" && next - before > 1) mode = "frame";
      if (mode !== "frame") {
        const remaining = began + next * gap - performance.now();
        watchdog = setTimeout(() => tick(performance.now()), Math.max(1,Math.ceil(remaining)));
        return;
      }
      if (before !== next) {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          if (frame != null) cancelFrame(frame);
          tick(performance.now());
        }, Math.max(1, began + next * gap - performance.now() + 100));
      }
      frame = requestFrame(tick);
    }
    signal.addEventListener("abort", stop, {once:true});
    tick(began);
    return arrivals;
  }

  // Paint the final fan once so the cards already in flight have stable landing
  // positions. Reveal the new faces and counters strictly in dealing order.
  async function deal(events, paint, layer, signal, warm, early) {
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
    const preview=stagedLayers.get(layer)?.preview;
    const previous = preview ? new Map() : handLayout();
    // Mount the final geometry, but keep the visible counters at their
    // current values. Writing 9 and immediately restoring 0 needlessly
    // invalidates all four plaques before we measure the deck.
    const last={...events[events.length - 1],dealCounts:counts.slice()};
    if (!early)paint(last);
    const slots = new Map(handCards().map(card => [card.dataset.cardId, card]));
    const source = deck();
    const emptied = early ? !last.state.remaining.length : source?.classList.contains("empty");
    if (emptied) source.classList.remove("empty");
    // The entire packet shares a deck and four destinations. Reuse coordinates
    // while the viewport is stable instead of walking every ancestor per card.
    const anchors = new Map(), backs = warm?.() || [];
    const mounted=stagedLayers.get(layer);
    stagedLayers.delete(layer);
    if(mounted && (!canSchedule() || events.length!==36)) {
      clearTracks(mounted);
      for(const body of mounted)body.object.remove();
      mounted.length=0;
    }
    const anchorAt = (el,seat) => {
      if (!anchors.has(el)) anchors.set(el,footprint(el) || (seat && footprint(seat.querySelector(".avatar") || seat)));
      return anchors.get(el);
    };
    const seats = first.state.players.map((_, index) => seatFor(index));
    const destinations = seats.map((seat,i)=>early && i!==0
      ? seat?.querySelector("[data-hand-source]") || playerAnchor(seat)
      : playerAnchor(seat));
    const counters = seats.map(seat => seat?.querySelector("[data-deal-count]"));
    const handCount = document.getElementById("hand-count");
    function writeCount(node, label) {
      if (!node) return;
      const text = node.firstChild;
      if (text?.nodeType === 3 && !text.nextSibling) {
        if (text.data !== label) text.data = label;
      } else if (node.textContent !== label) node.textContent = label;
    }
    function showCount(index) {
      const label = countText(counts[index]);
      writeCount(counters[index],label);
      if (index === 0) writeCount(handCount,label);
    }
    counts.forEach((_, index) => showCount(index));
    // New fan slots are fixed for the whole packet. Read them together
    // before hiding or launching anything, so arrivals need no reflow.
    // The empty table already laid out the nine exact CSS slots. Names
    // and ranks change, but the fan positions are determined by the index.
    const shape=mounted?.shape;
    const staged=shape && slots.size===9 &&
      seats.every(seat=>shape.dest[Number(seat?.dataset.seat)]);
    const measure = measureGroup();
    anchors.set(source,staged ? shape.source : measure(source));
    let j=0;
    for (const card of slots.values()) anchors.set(card,staged ? shape.slots[j++] : measure(card));
    for (let i=1; i<destinations.length; i++) anchors.set(destinations[i],staged ?
      shape.dest[Number(seats[i].dataset.seat)] : measure(destinations[i]) || measure(seats[i].querySelector(".avatar") || seats[i]));
    let origin = staged ? shape.origin : layer.getBoundingClientRect();
    if(!early)preview?.();
    else early.commit=()=>{
      if(signal.aborted)return;
      paint({...last,dealCounts:counts.slice()});
      if(emptied)source.classList.remove("empty");
      preview?.();
    };
    const onResize = () => { anchors.clear(); origin = null; };
    window.addEventListener("resize",onResize);
    const settling = settleHand(previous, signal, slots.values(), anchors);
    const gap = gameDuration(58);
    const arrival=i=>{
      const event=events[i];
      const count=event.state.players[event.seat].hand.length;
      if(count<=counts[event.seat])return;
      counts[event.seat]=count;
      showCount(event.seat);
    };
    function entry(event,i,own,packetStart,lead,glTile){
      const exposedSource = i===0 ? exposed : null;
      const seat = seats[event.seat];
      const position = Number(seat.dataset.seat);
      const anchor = anchorAt(own || destinations[event.seat],own?null:seat);
      const start = anchorAt(source);
      if (!(exposedSource || start) || !anchor) return;
      const w = Math.max(24, Math.min(start?.w || anchor.w, 49));
      const from = exposedSource || start;
      const angle = ((i + position) % 7) - 3;
      const arrive = point => own || !point ? point : at(point, w * .6, w * .88, angle);
      const face = exposedSource ? indicator : own;
      const flip = exposedSource ? (own ? null : "hide") : (own ? "deal" : null);
      if (!origin) origin = layer.getBoundingClientRect();
      return prepareFlight(layer, from, arrive(anchor), {face,origin,glTile,size:exposedSource || (own ? anchor : null),
        kind:"deal", prepared:packetStart==null ? mounted?.[i] : null,
        backs:face || (mounted && packetStart==null) ? null : backs, plannedAt:lead ? packetStart + i * gap : 0,
        flip,flipAxis:own || position%2===0 ? "x" : "y",duration:250,
        departure:exposedSource ? null : read => read(source),
        landing:read => arrive(read(own || playerAnchor(seat)) || (!own && read(seat.querySelector(".avatar") || seat)))}, signal);
    }
    if (events.length>1 && events.length<=36 && canSchedule()) {
      if(mounted?.gl && window.TableGL?.ready && early && (!early.leadIn || early.trump) &&
          !fromReveal && events.length===36 && slots.size===9 && !signal.aborted){
        const glEntries=events.map((event,i)=>{
          const own=event.seat===0?slots.get(event.card?.id):null;
          const [suit,rank]=own?own.dataset.cardId.split("-").map(Number):[];
          return {own,spec:entry(event,i,own,null,0,own?suit*9+rank-6:36)};
        });
        const resume=(epoch)=>{
          onResize();
          const plans=[],effects=[];
          const cleanup=()=>{discardPending(effects);for(const plan of plans)plan.release();};
          try{
            for(let i=0;i<events.length;i++){
              if(epoch+i*gap+glEntries[i].spec.duration<=performance.now())continue;
              const plan=entry(events[i],i,glEntries[i].own,null,0);
              if(!plan)continue;
              plans.push(plan);
              plan.start(null,effects,i*gap);
              layer.append(plan.object);
            }
            for(const effect of effects){
              effect.startTime=epoch;
              if(!Number.isFinite(effect.startTime)||Math.abs(effect.startTime-epoch)>.01)
                throw Error("Cannot resume at the current play time");
            }
            return cleanup;
          }catch{
            // The masks and counters own the deal even on a failed context
            // and a WebView with no seek support. Never issue another move.
            cleanup();
          }
        };
        const batch=glEntries.every(e=>e.spec) && glEntries.filter(e=>e.own).length===9 &&
          gpuPacket(layer,glEntries,gap,signal,arrival,early,resume);
        if(batch){
          try { await Promise.all([settling,batch]); }
          finally{
            window.removeEventListener("resize",onResize);
            if(emptied)source.classList.add("empty");
          }
          return;
        }
      }
      const entries=events.map((event,i)=>{
        const own=event.seat===0 ? slots.get(event.card?.id) : null;
        return {own,plan:entry(event,i,own,null,0)};
      });
      const batch=entries.every(e=>e.plan) && nativePacket(layer,entries,gap,signal,arrival,null,early?.at,early?.leadIn,early);
      if (batch) {
        try {
          const [,accepted]=await Promise.all([settling,batch]);
          if (accepted || signal.aborted) {
            if(!signal.aborted)for(const body of mounted || backs)collectSpare(body);
            return;
          }
        }
        finally {
          window.removeEventListener("resize",onResize);
          if (emptied) source.classList.add("empty");
        }
        window.addEventListener("resize",onResize);
        if(emptied)source.classList.remove("empty");
      }
      if(mounted)for(const body of mounted)body.object.remove();
    }
    if(early){
      await early.gate;
      if(signal.aborted){window.removeEventListener("resize",onResize);return;}
    }
    // Prepare the initial detached backs before starting the clock. Keep
    // them local to this packet so changing decks cannot reuse old artwork.
    const lead = verifiedClock === "native" ? 5 : 0;
    if (lead) {
      for (let i=0;i<Math.min(events.length,lead+1);i++) {
        if (events[i].seat!==0 && !(i===0 && exposed)) backs.push(flightBody(null,null,"y"));
      }
    }
    const packetStart = performance.now();
    // Prepare five future launches on the timeline. Audio keeps its actual slot.
    const launches = cardClock(events.length, signal, packetStart, gap, lead ? "ahead" : "frame");
    const cards = events.map(async (event, i) => {
      const own = event.seat === 0 ? slots.get(event.card?.id) : null;
      const show = temporaryHide(own);
      try {
        const sound = launches[i].then(() => { if (!signal.aborted) TableFeedback.deal(); });
        await launches[Math.max(0,i-lead)];
        if (signal.aborted) return;
        const plan=entry(event,i,own,packetStart,lead);
        if (plan) await runFlights(layer,[plan],signal);
        await sound;
        if (signal.aborted) return;
        arrival(i);
      } finally { show(); }
    });
    try { await Promise.all([settling, ...cards]); }
    finally {
      backs.length = 0;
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
    const anchor = measuredAnchor(seat);
    paint(event);
    const faces = [...seat.querySelectorAll(".sweep-pair > .card")];
    const destinations = faces.map(measureGroup());
    const origin = layer.getBoundingClientRect();
    const reveal = faces.map(temporaryHide);
    const flipAxis = Number(seat.dataset.seat) % 2 === 0 ? "x" : "y";
    TableFeedback.declare("high");
    try {
      const plans = faces.map((face, i) => {
        const from = (own ? hand.get(face.dataset.cardId) : backs[i]) || anchor;
        return prepareFlight(layer, from, destinations[i], {
          face, origin, size:destinations[i], flip:own ? null : "play", flipAxis, duration:200, slam:true, toPile:true,
          landing:read => read(face), onLand:reveal[i]
        }, signal);
      }).filter(Boolean);
      await runFlights(layer, plans, signal);
    } finally { reveal.forEach(show => show()); }
    // One contact and one pickup for the whole pair, even on a remote seat.
    if (!signal.aborted) await strike(signal);
  }

  // A touch click can arrive after :active has cleared. Hold the lift
  // through the snapshot. Starting a flight with a stale layout pose
  // would pull the lifted card back down on the very first visible frame.
  async function waitForLift(card,signal) {
    if (!card.getAnimations) return waitReal(120,signal);
    try {
      // A landscape tap can enter fullscreen and retarget the CSS lift.
      // Finish the new transition before measuring the resized hand.
      for (let i=0; i<2 && !signal.aborted; i++) {
        const lift = card.getAnimations().filter(a => a.playState !== "finished" &&
          (a.transitionProperty === "translate" || a.transitionProperty === "rotate"));
        if (!lift.length) break;
        await finishTogether(lift,signal);
      }
    } catch { /* A partial WebView can still use the current card pose. */ }
  }

  async function play(event, paint, layer, signal, released) {
    const lottery = event.type === "lottery";
    const previous = !lottery && event.seat === 0 ? handLayout() : null;
    const previousSeat = !lottery && !released && !previous?.get(event.card.id) && measuredAnchor(seatFor(event.seat));
    paint(event);
    const tableDraw = lottery && event.seat == null;
    const seat = tableDraw ? null : seatFor(event.seat);
    const slot = tableDraw ? document.getElementById("lottery-table") : seat?.querySelector(".slot");
    const face = slot?.lastElementChild;
    const measure = measureGroup();
    const finish = measure(face);
    const own = released || previous?.get(event.card.id);
    const anchor = lottery ? measure(deck()) : own || previousSeat || measuredAnchor(seat,measure);
    if (!finish || !anchor) return;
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
    const origin = layer.getBoundingClientRect();
    const tuckLayout = mode === "low" ? measureTuck(position, finish, face) : null;
    const remaining = previous?.size ? handCards() : null;
    const measured = remaining && new Map(remaining.map(card => [card, measure(card)]));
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
        previous && settleHand(previous, signal, remaining, measured),
        mode === "low" ? tuck(layer, start, finish, face, event.card, own, contact, signal, origin, tuckLayout)
          : fly(layer, start, finish, {face, origin, size:finish, flip:own ? null : lottery ? "show" : "play", flipAxis:position%2===0 ? "x" : "y",
            duration, slam, drop:!!released, onLand:contact, toPile:!lottery, kind:event.type,
            drawSide:lottery && !tableDraw ? position : null,
            landing:read => read(face), departure:lottery ? read => read(deck()) : null}, signal)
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
    const reveal = pile.map(({face}) => temporaryHide(face));
    try {
      const plans = pile.map(({face, from}, index) => {
        const offset = index - (pile.length - 1) / 2;
        const via = {x:cx + offset * 2,y:cy - offset * 2,w:from.w*.94,h:from.h*.94,r:offset * 6};
        const end = at(target, from.w * .31, from.h * .31, -9);
        return prepareFlight(layer, from, end, {face, origin, size:from, via, duration:400 / pace,
          kind:"pickup", prepared:takePlayedFlight(face)}, signal);
      }).filter(Boolean);
      await runFlights(layer, plans, signal);
    } finally { reveal.forEach(show => show()); }
  }

  function accentKeys(){
    return [{scale:"1"}, {scale:"1.09",offset:.42}, {scale:"1"}];
  }
  async function accent(element, duration, signal, observeStart) {
    await animate(element,accentKeys(),{duration,easing:easeOut},signal,observeStart);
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

  function preparePrints(prepared,packet,slots) {
    // Reassign the nine landing curves to the actual sorted hand. At rest
    // they describe geometry only. No future card was read while idle.
    const curves=prepared.filter(body=>body.compiled?.flip==="deal").map(body=>body.compiled);
    const ordered=[...slots.values()];
    const known=curves.length===9 && prepared.shape && ordered.length===9
      ? curves.map(({curve,signature})=>({curve,signature})) : null;
    for(let n=0;n<packet.length;n++){
      const e=packet[n],body=prepared[n];
      const face=e.seat===0 && slots.get(e.card?.id);
      if(!body || !face)continue;
      fitFront(body,face,"deal","x");
      const target=known?.[ordered.indexOf(face)], activeCurve=body.compiled;
      if(target && activeCurve?.flip==="deal" && activeCurve.signature!==target.signature){
        try {
          activeCurve.tracks[0].effect.setKeyframes(target.curve.path);
          Object.assign(activeCurve,target);
        } catch { /* Retarget normally inside prepareFlight. */ }
      }
    }
  }

  // Fill any gaps left by idle work. The same function constructs the
  // actual trajectories at launch and validates every cached position.
  function duringShuffle(prepared,packet,slots,layer,signal,end) {
    const ordered=[...slots.values()], order=JokerGame.seatOrder(packet[0].state);
    let cursor=0, timer=null,stopped=false;
    function stop(){
      stopped=true;
      if(timer!=null)clearTimeout(timer);
      signal.removeEventListener("abort",stop);
    }
    function piece(){
      timer=null;
      if(stopped||signal.aborted||stagedLayers.get(layer)!==prepared)return stop();
      const g=prepared.shape || prepared.estimate;
      const until=Math.min(performance.now()+4,end-12);
      const pending=[];
      while(cursor<packet.length && performance.now()<until){
        const i=cursor++, event=packet[i];
        const own=event.seat===0 && slots.get(event.card?.id);
        let body=prepared[i];
        if(!body){
          body=spares.pop() || makeSpare();
          if(own)fitFront(body,own,"deal","x");
          else body.planes.classList.add("flat-flight");
          prepared.push(body);
          pending.push(body.object);
        }
        const slot=(prepared.scoreTransition?0:gameDuration(135))+gameDuration(58)*i;
        if(body.compiled)body.compiled=retime(body.compiled,slot);
        if(!body.compiled && g?.source){
          const position=order.indexOf(event.seat);
          const w=Math.max(24,Math.min(g.source.w,49));
          const point=own?g.slots[ordered.indexOf(own)]:g.dest[position];
          if(!point || position<0)continue;
          const target=own?point:at(point,w*.6,w*.88,((i+position)%7)-3);
          const plan=prepareFlight(layer,g.source,target,{
            origin:g.origin,prepared:body,face:own || null,size:own ? target : null,
            flip:own?"deal":null,flipAxis:own||position%2===0?"x":"y",duration:250,compile:true
          },signal);
          try { plan?.start(null,[],slot); }
          catch { body.compiled=null; }
        }
      }
      if(pending.length)layer.append(...pending);
      if(cursor<packet.length && performance.now()+14<end)timer=setTimeout(piece,0);
      else stop();
    }
    signal.addEventListener("abort",stop,{once:true});
    prepared.stopFill=stop;
    piece();
  }

  async function run(frames, paint, {collectSeat = null, holdOpenTrump = false, release = null, stageLottery = null} = {}) {
    cancel();
    if (document.hidden) return;
    const controller = new AbortController();
    const {signal} = controller;
    active = controller;
    const retained=takeDeck(frames);
    if(retained)window.addEventListener("resize",invalidateGeometry);
    let early=null;
    const layer = retained || motionLayer();
    if (!retained) document.body.append(layer);
    // Start preparing on the compositor's actual shuffle (or trump cue)
    // start. Never set a card's start in the past. The visible counters and
    // hand still change at the controller's original transition.
    let preparing=true;
    function preload(endOfCue,printOnly=false,leadIn=0,trump=null) {
      const prepared=stagedLayers.get(layer);
      if(!preparing || early || signal.aborted || !prepared?.prepareHand || !canSchedule() ||
          Number.isInteger(collectSeat)) return;
      const start=frames[0].type==="trump" && !frames[0].card ? 1 : 0;
      const packet=frames.slice(start,start+36);
      if(packet.length!==36 || !packet.every(e=>e.type==="deal"))return;
      if(!prepared.preview)prepared.preview=prepared.prepareHand(packet[35].state,signal);
      if(!prepared.preview)return;
      const slots=new Map(handCards().map(node=>[node.dataset.cardId,node]));
      if(!prepared.gl && !prepared.prints) {
        preparePrints(prepared,packet,slots);
        prepared.prints=true;
      }
      if(printOnly){
        if(!prepared.gl)duringShuffle(prepared,packet,slots,layer,signal,endOfCue);
        return;
      }
      if(slots.size!==9)return;
      prepared.stopFill?.();
      if(leadIn && !prepared.shape && prepared.estimate?.slots.length===9 &&
          prepared.estimate.source && prepared.estimate.dest.every(Boolean) &&
          prepared.estimate.slots.every(Boolean))prepared.shape=prepared.estimate;
      prepared.refresh?.();
      let unlock;
      const gate=new Promise(ok=>{unlock=ok;});
      early={gate,unlock,at:endOfCue,leadIn,trump};
      early.task=deal(packet,paint,layer,signal,null,early);
      early.task.catch(()=>{});
    }
    let pressed;
    try {
      const still = reduced();
      const first = frames[0];
      const origin = release && first?.type === "play" && first.seat === 0 && !first.automatic &&
        first.card.id === release.id ? release : null;
      const released = origin?.pose;
      if (!still && origin?.tapped) {
        pressed = handCards().find(card=>card.dataset.cardId===origin.id);
        pressed?.classList.add("committed");
      }
      // Replace the hand card with the flight in this same paint. A cold
      // clock probe can otherwise leave the reset fan visible for a frame.
      if (!still && !released) await checkAnimationClock(layer, signal);
      if (pressed && !signal.aborted) await waitForLift(pressed,signal);
      if (signal.aborted) return;
      let warm=still || retained ? null : warmBacks(frames,signal);
      if (startsFreshDeck(frames)) {
        // Loading normally finishes during the shuffle. A stalled request
        // must never hold an online turn hostage. Rank and suit remain live.
        const openingShuffle = first?.type === "lottery" ? aceTiming.shuffle : undefined;
        const art=Promise.race([Promise.resolve(TableCards.ready()).catch(()=>false),wait(1000,signal)]);
        // A direct packet cannot take off behind a still-covered hand.
        // Use the same bounded decode barrier as the controller.
        const announced=first.type==="trump" && !first.card;
        const prepare=first.type==="deal" || announced ? end=>{
          const trump=announced && document.getElementById("trump");
          if(announced && (!trump || controller.preparedDeck?.scoreTransition)){
            preload(end,true);
            return;
          }
          art.then(()=>{
            if(performance.now()<end)preload(end,false,trump?gameDuration(135):0,trump);
          }).catch(()=>{checkClockAgain=true;});
        } : null;
        const mixing=shuffle(layer,signal,still,openingShuffle,prepare);
        await Promise.all([mixing,art]);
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
        if (collectSeat==null && await openingPacket(frames,paint,stageLottery,layer,signal)) return;
      }
      if (Number.isInteger(collectSeat)) await collect(collectSeat, layer, signal);
      for (let i = 0; i < frames.length && !signal.aborted; i++) {
        const event = frames[i];
        if (event.type === "deal") {
          let next = i + 1;
          while (frames[next]?.type === "deal") next++;
          preparing=false;
          if(early) {
            early.commit?.();
            early.unlock();
            await early.task;
            early=null;
          } else await deal(frames.slice(i, next), paint, layer, signal,warm);
          warm=null;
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
            if(!event.card) {
              const trump=document.getElementById("trump");
              if(i===0 && early?.trump){
                if(!await early.cued && !signal.aborted)await accent(trump,135,signal);
              }else if(i===0 && retained && trump && canSchedule() && controller.preparedDeck?.scoreTransition){
                // A live score screen changes the layout of every player.
                // Let the cue start as soon as the new geometry is visible.
                await accent(trump,135,signal,preload);
              }else if(i===0 && retained && trump && canSchedule()){
                // All tracks submitted before the same rendering update
                // share a timeline. The first 202.5 ms belong to the cue.
                preload(null,false,gameDuration(135));
                await accent(trump,135,signal);
              } else await accent(trump,135,signal);
              continue;
            }
            const face = document.querySelector("[data-indicator] .card");
            const finish = footprint(face);
            const source = footprint(deck());
            if (event.card && finish && source && event.state.set === 1) {
              await cutForTrump(layer, face, false, signal, source, finish);
              if (holdOpenTrump) await wait(revealPause(event.state), signal);
            } else if (event.card && finish && source) {
              const origin = layer.getBoundingClientRect();
              const show = temporaryHide(face);
              try {
                TableFeedback.move();
                await fly(layer,source,finish,{face,origin,size:finish,kind:"trump",flip:"show",flipAxis:"x",duration:295,onLand:TableFeedback.reveal},signal);
              }
              finally { show(); }
            } else await accent(document.getElementById("trump"), 135, signal,i===0?preload:null);
          }
        }
      }
    } finally {
      pressed?.classList.remove("committed");
      controller.abort();
      if(retained)window.removeEventListener("resize",invalidateGeometry);
      early?.unlock();
      clearTracks(controller.preparedDeck);
      stagedLayers.delete(layer);
      layer.remove();
      if (active === controller) active = null;
    }
  }

  return {run, cancel, landingAngle, gameDuration, lotteryPause:aceTiming.winner, revealPause, startsFreshDeck, releasePose,
    prepareDeck,discardReserve,prepareSurface,
    observeFlights(listener) { flightProbe = listener; },
    canSeek:()=>verifiedClock==="native" && !reduced(),
    openLobbyFan, closeLobbyFan, animateArtwork};
})();
