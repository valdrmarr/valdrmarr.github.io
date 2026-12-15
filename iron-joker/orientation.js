// The layout always follows the measured viewport. Native orientation changes
// leave the game, current WebSocket and WebView intact.
(() => {
  "use strict";
  const key = "iron-joker.orientation.v1";
  const modes = new Set(["auto", "portrait", "landscape"]);
  const controls = document.querySelectorAll("[data-orientation-choice]");
  const notes = document.querySelectorAll(".orientation-note");
  const expand = document.querySelectorAll(".orientation-full");
  const native = !!window.Capacitor?.isNativePlatform?.();
  let mode = "auto", revision = 0, ownedFullscreen = false, declined = false, volatile = false;
  try {
    const saved = localStorage.getItem(key);
    if (modes.has(saved)) mode = saved;
  } catch { volatile = true; }

  function paint() {
    controls.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.orientationChoice === mode)));
    const full = declined && !native && mode !== "auto" && !document.fullscreenElement &&
      document.fullscreenEnabled && typeof screen.orientation?.lock === "function";
    let help = "";
    if (declined && mode !== "auto") {
      const turn = mode === "landscape" ? "горизонтально" : "вертикально";
      help = native ? "Устройство не разрешило поворот. Поверните экран " + turn + "." :
        "В этом браузере поверните устройство " + turn + " или используйте приложение.";
    }
    if (volatile) help += (help ? " " : "") + "Настройка действует до закрытия страницы.";
    notes.forEach(note => { note.hidden = !help; note.textContent = help; });
    expand.forEach(button => { button.hidden = !full; });
  }

  async function apply(orientation, save) {
    if (!modes.has(orientation)) return;
    const run = ++revision;
    mode = orientation;
    declined = false;
    if (save) {
      try { localStorage.setItem(key, mode); volatile = false; }
      catch { volatile = true; }
    }
    paint();
    try {
      if (native) {
        const cap = window.Capacitor;
        const plugin = cap.Plugins?.TableOrientation;
        if (plugin?.setOrientation) await plugin.setOrientation({orientation});
        else await cap.nativePromise("TableOrientation", "setOrientation", {orientation});
      } else if (orientation === "auto") {
        screen.orientation?.unlock?.();
        if (ownedFullscreen && document.fullscreenElement === document.documentElement) await document.exitFullscreen();
      } else {
        if (!screen.orientation?.lock) throw new Error("No orientation API");
        await screen.orientation.lock(orientation);
      }
    } catch {
      if (run === revision) declined = true;
    }
    if (run === revision) paint();
  }
  controls.forEach(button => button.addEventListener("click", () => apply(button.dataset.orientationChoice, true)));
  expand.forEach(button => button.addEventListener("click", async () => {
    try {
      await document.documentElement.requestFullscreen();
      ownedFullscreen = true;
      await apply(mode, false);
    } catch { declined = true; paint(); }
  }));
  document.addEventListener("fullscreenchange", () => {
    if (!native && !document.fullscreenElement) {
      ownedFullscreen = false;
      if (mode !== "auto") apply(mode, false);
    }
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) apply(mode, false);
  });
  if (native || mode !== "auto") apply(mode, false);
  else paint();
})();
