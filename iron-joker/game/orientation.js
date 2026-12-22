// Both pages use the same preference. A navigation ends browser fullscreen,
// so the next page waits for a new tap. Never replace the table or its socket.
(() => {
  "use strict";
  const key = "iron-joker.orientation.v1";
  const optOut = "iron-joker.fullscreen-paused.v1";
  const modes = new Set(["auto", "portrait", "landscape"]);
  const native = !!window.Capacitor?.isNativePlatform?.();
  const touch = matchMedia("(pointer: coarse)").matches;
  const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  const wide = matchMedia("(orientation: landscape)");
  const root = document.documentElement;
  const current = () => document.fullscreenElement || document.webkitFullscreenElement;
  const standard = typeof root.requestFullscreen === "function";
  const available = !native && !standalone && (standard ?
    document.fullscreenEnabled !== false && !!document.exitFullscreen :
    document.webkitFullscreenEnabled !== false && !!root.webkitRequestFullscreen && !!document.webkitExitFullscreen);
  let mode = "auto", revision = 0, declined = false, volatile = false;
  let owned = "", pending = false, paused = false, failed = false;
  try {
    const saved = ClubStore.getItem(key);
    if (modes.has(saved)) mode = saved;
  } catch { volatile = true; }

  // An explicit exit or denied request applies to this tab, including the next deal.
  function pause(value) {
    paused = value;
    try {
      if (value) ClubTab.setItem(optOut, "1");
      else ClubTab.removeItem(optOut);
    } catch {}
  }
  function landscape() {
    if (mode !== "auto") return mode === "landscape";
    // The soft keyboard can make a portrait viewport wider than it is tall.
    return wide.matches && !screen.orientation?.type?.startsWith("portrait");
  }

  function paint() {
    const full = current() === root;
    const tips = [];
    if (declined && mode !== "auto" && wide.matches !== (mode === "landscape")) {
      tips.push("Поверни устройство " + (mode === "landscape" ? "горизонтально." : "вертикально."));
    }
    if (available && touch && !full && !paused && mode !== "portrait") {
      tips.push("В горизонтальном режиме полный экран откроется по касанию.");
    }
    if (failed) tips.push("Браузер не разрешил сменить режим экрана.");
    if (!native && !standalone && !available && touch) {
      tips.push(/iPhone|iPad|iPod/.test(navigator.userAgent) ?
        "Для игры без панелей Safari выбери «Поделиться» → «На экран Домой» и открой игру с иконки." :
        "В этом браузере полный экран недоступен.");
    }
    if (volatile) tips.push("Настройка действует до закрытия страницы.");
    document.querySelectorAll("[data-orientation-choice]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.orientationChoice === mode));
    });
    document.querySelectorAll(".orientation-note").forEach(note => {
      note.hidden = !tips.length;
      note.textContent = tips.join(" ");
    });
    document.querySelectorAll(".orientation-full").forEach(button => {
      button.hidden = !available || (!!current() && !full);
      button.textContent = full ? "Выйти из полноэкранного режима" : "Открыть на весь экран";
    });
  }

  async function rotate() {
    const run = ++revision;
    const orientation = mode;
    declined = false;
    try {
      if (native) {
        const cap = window.Capacitor;
        const plugin = cap.Plugins?.TableOrientation;
        if (plugin?.setOrientation) await plugin.setOrientation({orientation});
        else await cap.nativePromise("TableOrientation", "setOrientation", {orientation});
      } else if (orientation === "auto") {
        screen.orientation?.unlock?.();
      } else {
        if (!screen.orientation?.lock) throw new Error("No orientation API");
        await screen.orientation.lock(orientation);
      }
    } catch {
      if (run === revision) declined = true;
    }
    if (run === revision) paint();
  }

  function denied() {
    if (!pending) return; // A rejected promise and fullscreenerror can both fire.
    pending = false;
    if (current() !== root) owned = "";
    failed = true;
    pause(true);
    paint();
  }
  function enter(automatic) {
    if (!available || pending || current() || (automatic && paused)) return;
    if (!automatic) pause(false);
    owned = automatic ? "auto" : "manual";
    pending = true;
    failed = false;
    // Do this synchronously in the gesture. Locking first can consume activation.
    try {
      if (standard) root.requestFullscreen({navigationUI: "hide"})?.catch(denied);
      else root.webkitRequestFullscreen();
    } catch { denied(); }
  }
  function leave(manual) {
    if (pending || current() !== root) return;
    if (manual) pause(true);
    owned = "";
    pending = true;
    failed = false;
    try {
      if (standard) document.exitFullscreen()?.catch(denied);
      else document.webkitExitFullscreen();
    } catch { denied(); }
  }
  function changed() {
    pending = false;
    if (current() === root) {
      if (owned === "auto" && !landscape()) leave(false);
      else if (owned && mode !== "auto") rotate();
    } else {
      if (owned) pause(true); // Back, Esc or browser UI, not an automatic exit.
      owned = "";
      ++revision;
    }
    paint();
  }
  function choose(orientation, save = true) {
    if (!modes.has(orientation)) return;
    mode = orientation;
    ++revision;
    declined = failed = false;
    if (save) {
      try { ClubStore.setItem(key, mode); volatile = false; }
      catch { volatile = true; }
    }
    if (available && mode === "landscape" && !current()) {
      pause(false); // The player explicitly selected landscape again.
      enter(true);
    }
    else {
      if (owned === "auto" && !landscape()) leave(false);
      rotate();
    }
    paint();
  }

  if (available) {
    document.addEventListener(standard ? "fullscreenchange" : "webkitfullscreenchange", changed);
    document.addEventListener(standard ? "fullscreenerror" : "webkitfullscreenerror", denied);
  }
  document.addEventListener("click", event => {
    const target = event.target;
    const choice = target.closest("[data-orientation-choice]");
    if (choice) return choose(choice.dataset.orientationChoice);
    if (target.closest(".orientation-full")) return current() ? leave(true) : enter(false);
    if (!available || (!touch && mode !== "landscape") || paused || pending || current() || !landscape()) return;
    // A real rotation alone grants no activation. Preserve the tap's original
    // action, and leave dialogs, navigation, form controls and sharing alone.
    if (!event.isTrusted || !event.detail || event.defaultPrevented ||
        navigator.userActivation?.isActive === false || document.hidden ||
        target.closest('a, input, select, textarea, label, [contenteditable], dialog, [role=dialog], #overlay, ' +
          '.portrait-action, .premium-crown, .rx-close, [data-reaction], #reactions-menu, ' +
          '#room-copy-code, #room-copy-link, #sheet-share, [aria-haspopup="dialog"], ' +
          '[data-a^="orient:"], [data-a^="launch:"], [data-a="resume"], [data-a^="account:"]') ||
        document.querySelector('dialog[open], #overlay:not([hidden]), [role=dialog]:not(dialog):not([hidden])')) return;
    enter(true);
  });
  function resized() {
    if (owned === "auto" && mode === "auto" && !landscape()) leave(false);
    paint();
  }
  wide.addEventListener?.("change", resized);
  screen.orientation?.addEventListener?.("change", resized);
  function restore() {
    try { paused = ClubTab.getItem(optOut) === "1"; } catch {}
    if (native || mode !== "auto") rotate();
    paint();
  }
  window.addEventListener("pageshow", event => { if (event.persisted) restore(); });
  window.ClubScreen = Object.freeze({choose, paint, followViewport: native || touch});
  restore();
})();
