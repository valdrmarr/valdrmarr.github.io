// Four deals per set. Only the displayed deal (not a future server frame)
// advances the lights, and only a change of deal touches the DOM.
window.DealLights = (() => {
  "use strict";
  const el = id => document.getElementById(id);
  const help = el("set-help");
  const details = el("set-details");
  const caption = document.createElement("div");
  const deal = document.createElement("span");
  caption.className = "deal-caption";
  deal.id = "intro-deal";
  details.prepend(caption);
  caption.append(el("intro-number"), deal);
  details.setAttribute("aria-describedby", "intro-number intro-deal intro-rule");
  // Keep the 5th set's suit sequence in its rules dialog.
  el("intro-rule").after(el("suit-track"));

  function install(button, dock, spectator) {
    button.type = "button";
    button.className = "deal-lights";
    button.hidden = true;
    button.setAttribute("aria-controls", "set-details");
    button.setAttribute("aria-haspopup", "dialog");
    const lights = Array.from({length:4}, () => {
      const light = document.createElement("span");
      light.setAttribute("aria-hidden", "true");
      return light;
    });
    button.replaceChildren(...lights);
    dock.append(button);
    let round = -1;
    let rules;
    button.addEventListener("click", () => {
      if (round < 0) return;
      deal.textContent = "Раздача " + (round % 4 + 1) + " / 4";
      // The player's button already opens this dialog via app.js.
      if (spectator) TableFormat.showDetails(rules);
    });
    return view => {
      const next = view.phase === "lottery" ? -1 : view.round;
      // A spectator can switch between two tables on the very same deal.
      if (spectator && (rules?.set !== view.set || rules?.penalty !== view.penalty)) {
        rules = {set:view.set, penalty:view.penalty};
      }
      if (round === next) return;
      round = next;
      button.hidden = round < 0;
      if (button.hidden) return;
      const current = round % 4;
      const label = "Пулька " + view.set + " из 5. Раздача " + (current + 1) + " из 4. Правило пульки";
      button.title = label;
      button.setAttribute("aria-label", label);
      lights.forEach((light, i) => {
        light.classList.toggle("lit", i <= current);
        light.classList.toggle("current", i === current);
      });
    };
  }

  const paint = install(help, document.querySelector("#game .status-dock"), false);
  document.querySelector("#game .table-info").hidden = true;
  // Keep the spectator's button outside the live commentary region.
  const action = document.querySelector("#watch .watch-action");
  const dock = document.createElement("div");
  dock.className = "watch-dock";
  action.before(dock);
  dock.append(action);
  const watch = install(document.createElement("button"), dock, true);
  el("watch-round").hidden = true;
  return {paint, watch};
})();
