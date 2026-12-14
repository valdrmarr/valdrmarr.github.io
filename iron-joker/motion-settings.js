// Apply this device's preference before the first frame of the lobby.
window.TableMotionPrefs = (() => {
  "use strict";
  const key = "iron-joker.card-motion";
  const valid = value => value === "full" || value === "reduced";
  let choice = "full";
  let controls = [];
  try {
    const saved = localStorage.getItem(key);
    if (valid(saved)) choice = saved;
    else if (saved === "auto") localStorage.setItem(key, "full");
  } catch {}

  const reduced = () => choice === "reduced";

  function apply() {
    const root = document.documentElement;
    const changed = root.dataset.motion && root.dataset.motion !== choice;
    root.dataset.motion = choice;
    for (const control of controls) control.value = choice;
    if (changed) window.dispatchEvent(new Event("tablemotionchange"));
  }

  function select(value) {
    if (!valid(value)) return;
    choice = value;
    try { localStorage.setItem(key, value); } catch {}
    apply();
  }

  const url = new URL(location.href);
  const requested = url.searchParams.get("motion");
  if (valid(requested) || requested === "auto") {
    select(requested === "auto" ? "full" : requested);
    // A one-time link shouldn't override a later choice when the tab reloads.
    url.searchParams.delete("motion");
    try { history.replaceState(history.state, "", url.href); } catch {}
  } else apply();

  function bind() {
    controls = document.querySelectorAll("[data-motion-choice]");
    for (const control of controls) {
      control.value = choice;
      control.addEventListener("change", () => select(control.value));
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind, {once:true});
  else bind();
  return {reduced};
})();
