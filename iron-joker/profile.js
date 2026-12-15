/* A profile is optional. The lobby and the table must work without the profile service. */
(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const openButton = byId("profile-open");
  const relay = document.querySelector('script[data-relay][src*="rooms.js"]')?.dataset.relay;
  const endpoint = relay === "same-origin" ? location.origin : relay;
  const storageKey = "iron-joker.profile.session";
  const isSession = value => typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
  function readSession() {
    try {
      const value = localStorage.getItem(storageKey);
      if (isSession(value)) return value;
    } catch { /* Private browsing can disable storage. */ }
  }

  let session = readSession(), profile, temporary = false, revision = 0, busy = false;
  const icon = id => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const links = `<div class="profile-links">
    <a target="_blank" rel="noopener noreferrer" href="https://valdrmarr.github.io/iron-joker/privacy.html">Конфиденциальность</a>
    <a target="_blank" rel="noopener noreferrer" href="https://valdrmarr.github.io/iron-joker/delete.html">Удаление профиля</a>
  </div>`;
  const ratingInfo = `<details class="profile-info"><summary>Как меняется рейтинг?</summary>
    <p>Стартовый рейтинг — 1000. Для зачёта нужны четыре разных профиля и завершённая онлайн-партия «Каждый за себя». Каждый игрок должен хотя бы один раз принять решение сам.</p>
    <p>Остальные онлайн-партии попадают только в историю. Игры с ботами в одиночном режиме не учитываются.</p>
  </details>`;
  const topButton = `<button id="profile-top" type="button"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 19V11h4m6-4H9v12m6 0v-6h5v6M3 19h19M15 7v6"/></svg>Топ-20 игроков</button>`;
  const nameInput = `<label>Имя игрока<input id="profile-name" type="text" maxlength="24" autocomplete="nickname" enterkeyhint="done" placeholder="Как вас называть?" required></label>`;
  const keyInput = `<label>Секретный ключ<input id="profile-key" type="password" maxlength="100" placeholder="IJ-…" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>`;

  openButton.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="7.5" r="4"/><path d="M4.5 21v-1a7.5 6 0 0 1 15 0v1"/></svg><span>Профиль</span>`;
  openButton.setAttribute("aria-haspopup", "dialog");
  openButton.setAttribute("aria-controls", "profile");
  const dialog = document.createElement("dialog");
  dialog.id = "profile";
  dialog.setAttribute("aria-labelledby", "profile-title");
  dialog.innerHTML = `<div class="modal-head">
    <button class="close" id="profile-back" type="button" aria-label="Назад">${icon("back")}</button>
    <h2 tabindex="-1" id="profile-title" autofocus></h2>
    <button class="close" id="profile-close" type="button" aria-label="Закрыть">${icon("close")}</button>
  </div><div id="profile-body"></div><p id="profile-status" role="status" aria-live="polite"></p>`;
  document.body.append(dialog);
  const content = byId("profile-body");
  const title = byId("profile-title");
  const status = byId("profile-status");

  function updateButton() {
    openButton.classList.toggle("signed", !!session);
    openButton.title = session ? "Мой профиль" : "Профиль";
    openButton.setAttribute("aria-label", openButton.title);
  }
  function saveSession(value) {
    session = value;
    profile = undefined;
    temporary = false;
    try {
      if (session) localStorage.setItem(storageKey, session);
      else localStorage.removeItem(storageKey);
    } catch { temporary = !!session; }
    updateButton();
  }

  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle("error", error);
    if (text && dialog.open) status.scrollIntoView({ block: "nearest" });
  }
  function page(view, heading, markup) {
    dialog.dataset.view = view;
    byId("profile-back").hidden = view === "home" || view === "save";
    byId("profile-close").hidden = view === "save";
    title.textContent = heading;
    // Templates are static. User input and all server data go through textContent or value.
    content.innerHTML = markup;
    message("");
    if (temporary) content.insertAdjacentHTML("beforeend", "<p>В этом браузере вход сохранится только до перезагрузки страницы.</p>");
    dialog.scrollTop = 0;
    if (dialog.open) title.focus({ preventScroll: true });
  }
  function row(list, values, own = false) {
    const item = list.insertRow();
    if (own) item.className = "profile-own";
    for (const value of values) item.insertCell().textContent = value;
  }
  function home() {
    if (!session) {
      page("home", "Профиль", `<p>Играйте гостем или создайте профиль, чтобы сохранять результаты онлайн-партий и участвовать в рейтинге.</p>
        <form data-op="create">${nameInput}
          <p>Имя увидят участники стола. В рейтинге будет только ваш номер игрока.</p>
          <button class="primary" id="profile-create">Создать профиль</button></form>
        <button id="profile-login" type="button">Войти по ключу</button>
        ${topButton}${ratingInfo}${links}`);
      byId("profile-name").value = byId("player-nick").value.slice(0, 24);
      return;
    }
    if (!profile) {
      page("home", "Мой профиль", '<button id="profile-retry">Обновить профиль</button>' + links);
      return;
    }
    page("home", "Мой профиль", `<div class="profile-identity">
        <div><strong id="profile-nick"></strong><small id="profile-id"></small></div>
        <div><small>Рейтинг</small><strong id="profile-rating"></strong></div>
      </div>
      <div class="profile-stats">
        <div><b id="profile-games"></b>Партий</div><div><b id="profile-wins"></b>Побед</div><div><b id="profile-rated"></b>В зачёте</div>
      </div>
      <div class="profile-actions">${topButton}<button id="profile-settings">Управление</button></div>
      ${ratingInfo}
      <section><h3>Последние партии</h3>
        <table id="profile-history"><thead><tr><th>Дата</th><th>Место</th><th>Очки</th><th>Рейтинг</th></tr></thead><tbody></tbody></table>
      </section>`);
    byId("profile-nick").textContent = profile.name;
    byId("profile-id").textContent = "#" + profile.id;
    for (const field of ["rating", "games", "wins", "rated"]) byId("profile-" + field).textContent = profile[field];
    const table = byId("profile-history");
    if (!profile.history.length) {
      const empty = document.createElement("p");
      empty.textContent = "Здесь появятся результаты ваших онлайн-партий.";
      table.replaceWith(empty);
    }
    const dates = new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "2-digit" });
    for (const game of profile.history) {
      row(table.tBodies[0], [dates.format(game.at), game.place + (game.format === "pairs" ? " · пары" : ""), game.points,
        game.rated ? (game.delta > 0 ? "+" : "") + game.delta : "—"]);
    }
  }
  function settings() {
    page("settings", "Управление", `<form data-op="rename">${nameInput}
      <p>Имя подставится в лобби. В рейтинге останется ваш номер.</p>
      <button class="primary" id="profile-submit">Сохранить имя</button></form>
      <button id="profile-logout">Выйти на этом устройстве</button>
      <button class="danger" id="profile-delete">Удалить профиль</button>${links}`);
    byId("profile-name").value = profile.name;
  }
  function showKey(key) {
    page("save", "Сохраните ключ", `<p>Это единственный способ войти в профиль на другом устройстве. После закрытия ключ больше не появится.</p>
      <textarea id="profile-key" readonly rows="2" aria-label="Секретный ключ" autocomplete="off" spellcheck="false"></textarea>
      <button id="profile-copy">${icon("copy")}Скопировать ключ</button>
      <p>Сохраните ключ в менеджере паролей. Любой, кто его знает, получит доступ к профилю. Никому его не сообщайте.</p>
      <button class="primary" id="profile-saved">Я сохранил ключ</button>`);
    byId("profile-key").value = key;
  }
  function showTop(entries) {
    page("top", "Топ-20 игроков", `<p>В таблице — игроки с зачётными партиями. Вместо имени указан номер игрока.</p>
      ${ratingInfo}
      <table id="profile-leaders"><thead><tr><th>№</th><th>Игрок</th><th>В зачёте</th><th>Рейтинг</th></tr></thead><tbody></tbody></table>`);
    const table = byId("profile-leaders");
    if (!entries.length) return message("Пока нет зачётных партий.");
    entries.slice(0, 20).forEach((entry, i) => {
      const own = profile?.id === entry.id;
      row(table.tBodies[0], [i + 1, "#" + entry.id + (own ? " · вы" : ""), entry.rated, entry.rating], own);
    });
  }

  async function request(data) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(new URL("/api/profile", endpoint), {
        method: "POST", headers: { "Content-Type": "application/json" },
        credentials: "omit", redirect: "error", cache: "no-store",
        body: JSON.stringify(data), signal: controller.signal
      });
      const result = await response.json();
      if (!response.ok || result.error) return { error: result.error || "Запрос отклонён.", expired: response.status === 401 };
      return result;
    } catch {
      return { error: "Не удалось связаться с сервером. Проверьте подключение и повторите попытку." };
    } finally { clearTimeout(timer); }
  }
  function lock(value) {
    busy = value;
    dialog.setAttribute("aria-busy", String(value));
    dialog.querySelectorAll("button,input").forEach(control => { control.disabled = value; });
  }
  async function run(op, fields = {}) {
    if (busy) return;
    const current = ++revision;
    const data = { op, ...fields };
    if (!["login", "create", "top"].includes(op)) data.session = session;
    const mutation = op !== "me" && op !== "top";
    if (mutation) lock(true);
    if (op === "top") page("top", "Топ-20 игроков", "");
    if (dialog.open && (op !== "me" || !profile)) message("Загрузка…");
    const result = await request(data);
    if (current !== revision) return;
    lock(false);
    if (result.expired && data.session) saveSession(undefined);
    if (result.error) {
      if (dialog.open) {
        if (!session && data.session) home();
        message(result.error, true);
      }
      return;
    }
    if (op === "top") {
      if (dialog.open && dialog.dataset.view === "top") showTop(result.top);
      return;
    }
    if (op === "logout" || op === "delete") {
      saveSession(undefined);
      home();
      message(op === "logout" ? "Вы вышли из профиля." : "Профиль удалён.");
      return;
    }
    if (op === "login" || op === "create") {
      if (!isSession(result.session) || !result.profile || (op === "create" && !result.key)) {
        return message("Сервер не подтвердил вход. Повторите попытку.", true);
      }
      saveSession(result.session);
    }
    profile = result.profile;
    if (op !== "me") {
      const nick = byId("player-nick");
      nick.value = profile.name;
      nick.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (!dialog.open) return;
    if (op === "create") showKey(result.key);
    else if (op !== "me" || dialog.dataset.view === "home") home();
  }

  function refresh() {
    if (session && !busy && (!dialog.open || dialog.dataset.view === "home")) return run("me");
  }
  window.IronProfile = Object.freeze({ session: () => session, refresh });
  updateButton();
  openButton.addEventListener("click", () => {
    home();
    dialog.showModal();
    refresh();
  });
  dialog.addEventListener("submit", event => {
    event.preventDefault();
    const op = event.target.dataset.op;
    if (op === "create" || op === "rename") {
      const name = byId("profile-name").value.trim();
      if (!name) return message("Введите имя игрока.", true);
      run(op, { name });
    } else if (op === "logout") {
      run(op);
    } else if (op === "login" || op === "delete") {
      const key = byId("profile-key").value.toUpperCase().replace(/[-\s]/g, "");
      if (!/^IJ[A-F0-9]{32}$/.test(key)) return message("Проверьте ключ. После IJ должно быть 32 символа.", true);
      run(op, { key });
    }
  });
  dialog.addEventListener("click", async event => {
    if (busy) return;
    const id = event.target.closest("button")?.id;
    switch (id) {
      case "profile-close": dialog.close(); break;
      case "profile-back":
        ++revision;
        if (["delete", "logout"].includes(dialog.dataset.view)) settings();
        else home();
        break;
      case "profile-login":
        page("login", "Вход по ключу", `<form data-op="login">${keyInput}
          <p>Вставьте ключ, который получили при создании профиля. Нужен весь ключ, начиная с IJ.</p>
          <button class="primary" id="profile-submit">Войти</button></form>${links}`);
        break;
      case "profile-copy": {
        const field = byId("profile-key");
        try {
          await navigator.clipboard.writeText(field.value);
          if (field.isConnected) message("Ключ скопирован. Сохраните его в надёжном месте.");
        } catch {
          if (!field.isConnected) return;
          field.focus();
          field.select();
          message("Выделенный ключ можно скопировать вручную.");
        }
        break;
      }
      case "profile-saved": home(); break;
      case "profile-top": run("top"); break;
      case "profile-retry": refresh(); break;
      case "profile-settings": settings(); break;
      case "profile-logout":
        page("logout", "Выйти из профиля?", `<p>Для повторного входа понадобится ваш секретный ключ. Убедитесь, что сохранили его.</p>
          <form data-op="logout"><button class="primary" id="profile-submit">Выйти</button></form>`);
        break;
      case "profile-delete":
        page("delete", "Удаление профиля", `<p>Вы потеряете доступ к профилю, истории и рейтингу. Отменить удаление нельзя.</p>
          <form data-op="delete">${keyInput}
            <label class="profile-confirm"><input type="checkbox" required>Удалить профиль навсегда</label>
            <button class="danger" id="profile-submit">Удалить профиль</button></form>${links}`);
        break;
    }
  });
  dialog.addEventListener("cancel", event => {
    if (busy || dialog.dataset.view === "save") event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    if (!dialog.open) {
      content.replaceChildren();
      message("");
    }
  });
  window.addEventListener("pagehide", () => {
    if (dialog.open) dialog.close();
    content.replaceChildren();
  });
  window.addEventListener("storage", event => {
    if (event.key !== storageKey && event.key !== null) return;
    ++revision;
    lock(false);
    session = readSession();
    profile = undefined;
    temporary = false;
    updateButton();
    if (dialog.open) home();
    refresh();
  });
  openButton.hidden = false;
  refresh();
})();
