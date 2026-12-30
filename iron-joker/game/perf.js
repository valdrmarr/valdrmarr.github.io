// The optional probe measures browser callbacks, not display presentation.
// No frame loop or performance observer runs when the meter is hidden.
(() => {
  "use strict";
  const control = document.getElementById("fps-enabled");
  const meter = document.getElementById("fps-meter");
  const rules = document.getElementById("rules"), game = document.getElementById("game");
  const panel = document.getElementById("perf-summary"), rows = document.getElementById("perf-data");
  const extra = document.getElementById("perf-extra");
  const labels = ["Лобби","Раздача","Заказ","Ход","Боты","Итоги"];
  // One lazy histogram per stage, at most 48 KiB altogether. Compute the
  // nearest-rank percentile only when the report is visible.
  const limit = 2000;
  const records = labels.map(() => ({count:0, ms:0, max:0, slow:0, verySlow:0, bins:null}));
  let id = null, previous = null, start, lastStage, frames, worst, active = true;
  let observer = null, observerType = "", blocked = 0, observedFrom = 0;

  function measuring() {
    return active && control.checked && !document.hidden && !rules.open;
  }
  function stage() {
    if (game.hidden) return 0;
    if (typeof botTurns !== 'undefined' && botTurns.busy) return 4;
    switch (game.dataset.phase) {
      case "lottery": case "dealing": case "reveal": return 1;
      case "trump": case "bid": return 2;
      case "round": case "end": return 5;
      default:return 3;
    }
  }
  function percentile(row) {
    let rank = Math.ceil(row.count * .95);
    for (let ms = 0; ms < limit; ms++) {
      rank -= row.bins[ms];
      if (rank <= 0) return ms;
    }
    return "≥" + limit;
  }

  // Never request buffered entries, source URLs, attribution or script data.
  // Count one source only. A Long Task gives an estimate beyond its first 50 ms.
  function accumulate(entries, until) {
    for (const entry of entries) {
      if (!(entry.startTime >= observedFrom && entry.startTime + entry.duration <= until)) continue;
      const ms = observerType === "long-animation-frame" ? entry.blockingDuration : entry.duration - 50;
      if (Number.isFinite(ms) && ms > 0) blocked += ms;
    }
  }
  function startObserver() {
    const Observer = window.PerformanceObserver;
    const types = Observer?.supportedEntryTypes;
    if (!types) return;
    for (const type of ["long-animation-frame", "longtask"]) {
      if (!types.includes(type) || (observerType && observerType !== type)) continue;
      let candidate;
      try {
        candidate = new Observer(list => {
          if (candidate === observer && measuring()) accumulate(list.getEntries(), Infinity);
        });
        observedFrom = performance.now();
        candidate.observe({type});
        observer = candidate;
        observerType = type;
        return;
      } catch { candidate?.disconnect(); }
    }
  }
  function stopObserver() {
    if (!observer) return;
    const pending = observer;
    observer = null;
    try { if (pending.takeRecords) accumulate(pending.takeRecords(), performance.now()); }
    finally { pending.disconnect(); }
  }

  function report() {
    panel.hidden = !control.checked;
    if (panel.hidden || !rules.open || !active || document.hidden) return;
    const body = document.createDocumentFragment();
    let total = 0, slow = 0, verySlow = 0;
    records.forEach((row,index) => {
      total += row.count;
      slow += row.slow;
      verySlow += row.verySlow;
      const tr = document.createElement("tr");
      const values = row.count ? [Math.round(1000*row.count/row.ms),percentile(row),Math.round(row.max),row.slow] : ["—","—","—","—"];
      for (const content of [labels[index],...values]) {
        const cell = document.createElement("td");
        cell.textContent = content;
        tr.append(cell);
      }
      body.append(tr);
    });
    rows.replaceChildren(body);
    const timing = observerType === "long-animation-frame" ? "Блокировки по LoAF — " + Math.round(blocked) + " мс."
      : observerType === "longtask" ? "Оценка блокировок по Long Tasks — " + Math.round(blocked) + " мс."
      : "Браузер не сообщает о блокировках.";
    extra.textContent = total
      ? "P95 — время, в которое уложились 95% интервалов. Всего дольше 50 мс — " + slow +
        ", из них дольше 100 мс — " + verySlow + ". " + timing
      : "Для замера закройте меню и вернитесь к игре.";
  }
  function sample(time) {
    id = null;
    if (!measuring()) return;
    if (previous == null) start = time;
    else if (time > previous) {
      const delta = time - previous, row = records[lastStage];
      if (!row.bins) row.bins = new Uint32Array(limit + 1);
      row.bins[Math.min(limit,Math.round(delta))]++;
      row.ms += delta;
      row.count++;
      row.max = Math.max(row.max,delta);
      if (delta > 50) row.slow++;
      if (delta > 100) row.verySlow++;
      worst = Math.max(worst, delta);
      frames++;
      const span = time - start;
      if (span >= 1000) {
        const fps = Math.round(1000 * frames / span);
        meter.textContent = fps + " FPS · макс. " + Math.round(worst) + " мс";
        start = time;
        frames = worst = 0;
      }
    }
    previous = time;
    lastStage = stage();
    id = window.TableFrames.request(sample);
  }
  function update() {
    if (id !== null) window.TableFrames.cancel(id);
    stopObserver();
    id = previous = null;
    worst = frames = 0;
    meter.hidden = !measuring();
    report();
    if (!meter.hidden) {
      meter.textContent = "Замер FPS…";
      startObserver();
      id = window.TableFrames.request(sample);
    }
  }
  document.getElementById("perf-reset").addEventListener("click", () => {
    stopObserver();
    for (const row of records) {
      row.count = row.ms = row.max = row.slow = row.verySlow = 0;
      row.bins = null;
    }
    blocked = 0;
    observerType = "";
    update();
  });
  control.addEventListener("change",update);
  new MutationObserver(update).observe(rules,{attributes:true,attributeFilter:["open"]});
  document.addEventListener("visibilitychange",update);
  window.addEventListener("pagehide",()=>{active=false;update();});
  window.addEventListener("pageshow",()=>{active=true;update();});
  window.addEventListener("tablemotionchange",update);
  update();
})();

