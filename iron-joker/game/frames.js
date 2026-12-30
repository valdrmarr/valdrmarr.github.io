// A single outstanding browser frame. Timers and server deadlines keep their own clocks.
// Work added while a frame is being delivered belongs to the next browser frame.
window.TableFrames = (() => {
  "use strict";
  let handle = null, nextId = 0, pageActive = true, draining = false;
  let reads = [], paints = [], previousReads = [], previousPaints = [];
  const pending = new Map();
  function arm() {
    if (handle === null && !draining && pageActive && !document.hidden && pending.size) {
      handle = window.requestAnimationFrame(deliver);
    }
  }
  function enqueue(queue, callback) {
    if (typeof callback !== "function") throw new TypeError("Expected a frame callback");
    const id = ++nextId;
    pending.set(id, callback);
    queue.push(id);
    arm();
    return id;
  }
  function dropIfEmpty() {
    if (pending.size) return;
    if (handle !== null) window.cancelAnimationFrame(handle);
    handle = null;
    reads.length = paints.length = 0;
  }
  function run(queue, time) {
    for (const id of queue) {
      const callback = pending.get(id);
      if (!callback) continue;
      pending.delete(id);
      // One failed paint must not prevent other clients from receiving their frame.
      try { callback(time); }
      catch (error) {
        if (typeof window.reportError === "function") window.reportError(error);
        else console.error(error);
      }
    }
  }
  function deliver(time) {
    handle = null;
    if (document.hidden || !pageActive) return;
    draining = true;
    const first = reads, second = paints;
    reads = previousReads; paints = previousPaints;
    try {
      run(first, time);
      run(second, time);
    } finally {
      first.length = second.length = 0;
      previousReads = first;
      previousPaints = second;
      draining = false;
      arm();
    }
  }
  function sync() {
    if (pageActive && !document.hidden) { arm(); return; }
    if (handle !== null) window.cancelAnimationFrame(handle);
    handle = null;
  }
  document.addEventListener("visibilitychange",sync);
  window.addEventListener("pagehide",()=>{pageActive=false;sync();});
  window.addEventListener("pageshow",()=>{pageActive=true;sync();});
  return Object.freeze({
    request:fn=>enqueue(paints,fn),
    measure:fn=>enqueue(reads,fn),
    cancel(id){pending.delete(id);dropIfEmpty();}
  });
})();
