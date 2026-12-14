const TableAvatars = (() => {
  "use strict";
  const key = "iron-joker.avatar";
  const choices = {
    flag:"Флаг", historic:"Герб 1", modern:"Герб 2",
    tears:"Три", mountains:"Горы", helmet:"Iron man"
  };
  const url = id => "art/avatars/" + TableNetGame.avatarFor(id) + ".svg";
  let selected = "flag";
  try { selected = TableNetGame.avatarFor(localStorage.getItem(key)); } catch {}
  const catalog = document.getElementById("avatar-catalog");
  const grid = catalog.querySelector(".avatar-grid");
  const previews = document.querySelectorAll("[data-choose-avatar]");
  function refresh() {
    for (const preview of previews) {
      preview.querySelector("img").src = url(selected);
      preview.setAttribute("aria-label", "Выбрать аватар. Сейчас — " + choices[selected]);
    }
    for (const tile of grid.children) {
      tile.setAttribute("aria-pressed", String(tile.dataset.avatarId === selected));
    }
  }
  for (const [id, name] of Object.entries(choices)) {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.dataset.avatarId = id;
    const icon = new Image(76,76);
    icon.alt = "";
    icon.src = url(id);
    tile.append(icon, name);
    tile.addEventListener("click", () => {
      selected = id;
      try { localStorage.setItem(key, id); } catch {}
      refresh();
      catalog.close();
    });
    grid.append(tile);
  }
  for (const preview of previews) preview.addEventListener("click", () => {
    catalog.showModal();
    grid.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
  });
  refresh();
  return {url, get selected() { return selected; }};
})();
