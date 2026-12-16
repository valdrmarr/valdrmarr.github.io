// Four deals per set. Only the displayed deal (not a future server frame)
// advances the lights, and only a change of deal touches the DOM.
window.DealLights = (() => {
  "use strict";
  const el = id => document.getElementById(id);
  const help = el("set-help");
  const details = el("set-details");
  // Use the same artwork as the automatic introduction, without replaying
  // its timers, skipping any queued deals or moving its cached image node.
  const scene = document.createElement("div");
  scene.className = "intro-plate deal-art";
  scene.setAttribute("aria-hidden", "true");
  details.prepend(scene);
  el("intro-rule").after(el("suit-track"));
  const caption = document.createElement("div");
  const meter = document.createElement("div");
  const deal = document.createElement("span");
  caption.className = "deal-caption";
  meter.className = "deal-meter";
  meter.setAttribute("aria-hidden", "true");
  deal.id = "intro-deal";
  deal.setAttribute("aria-live", "polite");
  caption.append(deal, meter, el("intro-continue"));
  details.append(caption);
  details.setAttribute("aria-describedby", "intro-number intro-rule intro-deal");

  function lenses(parent) {
    parent.classList.add("deal-lenses");
    const lights = Array.from({length:4}, () => {
      const light = document.createElement("span");
      light.setAttribute("aria-hidden", "true");
      return light;
    });
    parent.replaceChildren(...lights);
    return current => lights.forEach((light, i) => {
      light.classList.toggle("lit", i <= current);
      light.classList.toggle("current", i === current);
    });
  }
  const illuminate = lenses(meter);
  function showDeal(current) {
    deal.textContent = "Раздача " + (current + 1) + " / 4";
    illuminate(current);
  }

  let openedBy;
  function install(button, dock) {
    button.type = "button";
    button.className = "deal-lights";
    button.hidden = true;
    button.setAttribute("aria-controls", "set-details");
    button.setAttribute("aria-haspopup", "dialog");
    const lightRail = lenses(button);
    dock.append(button);
    let round = -1;
    let rules;
    button.addEventListener("click", () => {
      if (round < 0 || details.open) return;
      openedBy = button;
      scene.dataset.set = rules.set;
      showDeal(round % 4);
      TableFormat.showDetails(rules);
    });
    return view => {
      const next = view.phase === "lottery" ? -1 : view.round;
      const changed = rules?.set !== view.set || rules?.penalty !== view.penalty;
      if (round === next && !changed) return;
      // Online play continues while this dialog is open. Keep the counter
      // current, and let a new set show its own automatic introduction.
      if (details.open && openedBy === button) {
        if (next < 0 || changed) details.close();
        else showDeal(next % 4);
      }
      if (changed) rules = {set:view.set, penalty:view.penalty};
      round = next;
      button.hidden = round < 0;
      if (button.hidden) return;
      const current = round % 4;
      const label = "Пулька " + view.set + " из 5. Раздача " + (current + 1) + " из 4. Правило пульки";
      button.title = label;
      button.setAttribute("aria-label", label);
      lightRail(current);
    };
  }

  const paint = install(help, document.querySelector("#game .status-dock"));
  document.querySelector("#game .table-info").hidden = true;
  // Keep the spectator's button outside the live commentary region.
  const action = document.querySelector("#watch .watch-action");
  const dock = document.createElement("div");
  dock.className = "watch-dock";
  action.before(dock);
  dock.append(action);
  const watch = install(document.createElement("button"), dock);
  el("watch-round").hidden = true;
  return {paint, watch};
})();
