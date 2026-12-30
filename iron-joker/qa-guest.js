// Guest tables only. Never load production account or cloud-save code on this stand.
(() => {
  "use strict";
  const noop = () => {};
  const inactive = () => false;
  window.ClubAccount = Object.freeze({
    active: inactive, back: inactive, attach: noop, schedule: noop, act: noop,
    flush: async () => {}, saveGame: noop, checkLobby: noop,
    card: () => '<section id="clubAccount"><p>Тестовый стол. Профиль гостя сохранён только в этом браузере.</p></section>'
  });
})();
