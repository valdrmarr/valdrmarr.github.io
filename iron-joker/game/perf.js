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
  const flightRows = document.getElementById("perf-flights");
  const kinds = {lottery:"Жребий", deal:"Раздача", trump:"Козырь", play:"Ход", pickup:"Взятка"};
  // One lazy histogram per row, at most 87 KiB altogether. Compute the
  // nearest-rank percentile only when the report is visible.
  const limit = 2000;
  const empty = () => ({count:0, frames:0, ms:0, max:0, slow:0, verySlow:0, bins:null});
  const records = labels.map(empty);
  const flights = Object.fromEntries(Object.keys(kinds).map(name=>[name,empty()]));
  const pending = [], periods = [], stoppedAt = new WeakMap();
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
  function record(row, delta, threshold) {
    if (!row.bins) row.bins = new Uint32Array(limit + 1);
    row.bins[Math.min(limit,Math.round(delta))]++;
    row.ms += delta;
    row.count++;
    row.max = Math.max(row.max,delta);
    if (delta > threshold) row.slow++;
    if (delta > 100) row.verySlow++;
  }

  function follow(kind, clock, delay, duration, signal) {
    const item = {row:flights[kind], clock, delay, duration, signal};
    pending.push(item);
    // A whole flight can finish during a single missed frame. Cleanup calls
    // cancel(), which would erase its native start time before the next rAF.
    clock.finished?.then(()=>{
      if (!signal.aborted) item.finishedStart = clock.startTime;
    },()=>{});
    // run() also aborts its signal on normal completion. Clip at the actual
    // stop time instead of losing the last interval on a late callback.
    if (!stoppedAt.has(signal) && signal.addEventListener) {
      stoppedAt.set(signal,Infinity);
      signal.addEventListener("abort",()=>stoppedAt.set(signal,performance.now()),{once:true});
    }
  }
  // Read the real start time after the browser commits the animation.
  // A packet may be retimed before its first frame. Coalesce overlapping
  // cards on its shared clock, but leave the gaps between ace draws empty.
  function sampleFlights(time) {
    let kept = 0;
    for (const item of pending) {
      const {clock, row, signal} = item;
      const finished = Number.isFinite(item.finishedStart);
      if (!finished && (signal.aborted || clock.playState === "idle")) continue;
      const epoch = finished ? item.finishedStart : clock.startTime;
      if (!Number.isFinite(epoch) || (!finished && clock.pending)) {
        pending[kept++] = item;
        continue;
      }
      const begin = epoch + item.delay, end = begin + item.duration;
      const last = periods.at(-1);
      if (last && last.row === row && last.signal === signal && begin <= last.end && end >= last.begin) {
        last.begin = Math.min(last.begin,begin);
        last.end = Math.max(last.end,end);
      } else periods.push({begin,end,row,signal});
    }
    pending.length = kept;
    kept = 0;
    for (const period of periods) {
      const {begin,row,signal} = period;
      const end = signal.aborted ? Math.min(period.end,stoppedAt.get(signal) ?? 0) : period.end;
      if (end <= begin) continue;
      if (time >= begin && time < end) row.frames++;
      const delta = Math.min(time,end) - Math.max(previous,begin);
      if (delta > 0) record(row,delta,25);
      if (time < end) periods[kept++] = period;
    }
    periods.length = kept;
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

  function writeRow(body, label, row) {
    const tr = document.createElement("tr");
    const values = row.count ? [Math.round(1000*row.frames/row.ms),percentile(row),Math.round(row.max),row.slow] : ["—","—","—","—"];
    for (const content of [label,...values]) {
      const cell = document.createElement("td");
      cell.textContent = content;
      tr.append(cell);
    }
    body.append(tr);
  }
  function report() {
    panel.hidden = !control.checked;
    if (panel.hidden || !rules.open || !active || document.hidden) return;
    if (flightRows) {
      const body = document.createDocumentFragment();
      for (const [name,label] of Object.entries(kinds)) writeRow(body,label,flights[name]);
      flightRows.replaceChildren(body);
    }
    const body = document.createDocumentFragment();
    let total = 0, slow = 0, verySlow = 0;
    records.forEach((row,index) => {
      total += row.count;
      slow += row.slow;
      verySlow += row.verySlow;
      writeRow(body,labels[index],row);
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
      if (pending.length || periods.length) sampleFlights(time);
      const delta = time - previous, row = records[lastStage];
      row.frames++;
      record(row,delta,50);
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
    pending.length = periods.length = 0;
    if (typeof TableMotion !== "undefined") TableMotion.observeFlights?.(meter.hidden ? null : follow);
    report();
    if (!meter.hidden) {
      meter.textContent = "Замер FPS…";
      startObserver();
      id = window.TableFrames.request(sample);
    }
  }
  document.getElementById("perf-reset").addEventListener("click", () => {
    stopObserver();
    for (const row of [...records,...Object.values(flights)]) Object.assign(row,empty());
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

