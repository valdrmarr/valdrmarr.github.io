"use strict";

window.TableRoomUI = (() => {
  const el = id => document.getElementById(id);
  const rooms = typeof TableRooms === "undefined" ? null : TableRooms;
  const panel = el("friends-room");
  const form = el("room-form");
  const nick = el("room-nick");
  const codeInput = el("room-code-input");
  const lastTableKey = "iron-joker.last-table";
  const codeQuery = "room";
  let latest = {room:null, status:"idle", pending:false, error:""};
  let active = false;
  let operation = "";
  let attempt = "";
  let issue = "";
  let leaving = false;
  let inviteCode = "";
  let seatSignature = "";
  let release = null;

  function savedRoom() {
    try { return rooms?.saved() || null; } catch { return null; }
  }
  function invitation() {
    if (location.protocol === "file:") return "";
    return new URL(location.href).searchParams.get(codeQuery)?.trim().toUpperCase() || "";
  }
  function rememberTable(table) {
    try { sessionStorage.setItem(lastTableKey, table); } catch {}
  }
  function resumeTarget(hasSolo) {
    const saved = savedRoom();
    if (!saved || !hasSolo || invitation() === saved.code) return saved;
    try { return sessionStorage.getItem(lastTableKey) === saved.code ? saved : null; }
    catch { return null; }
  }
  function updateInviteLabel() {
    const label = el("friends-label");
    if (label) label.textContent = invitation() ? "Войти по приглашению" : "Играть с друзьями";
  }
  function enteredSolo() {
    rememberTable("solo");
    setAddress("");
    updateInviteLabel();
  }
  function setAddress(code) {
    if (location.protocol === "file:") return;
    const url = new URL(location.href);
    if (code) url.searchParams.set(codeQuery, code);
    else url.searchParams.delete(codeQuery);
    url.searchParams.delete("friends");
    if (url.href !== location.href) history.replaceState(history.state, "", url);
  }
  function announce(message, error = false) {
    const line = el("room-feedback");
    line.hidden = !message;
    line.dataset.error = String(error);
    if (line.textContent !== message) line.textContent = message;
  }
  function entryMode() { return el("room-mode-join").checked ? "join" : "create"; }
  function markMode(mode) {
    el("room-mode-" + mode).checked = true;
    const join = mode === "join";
    el("room-code-field").hidden = !join;
    codeInput.required = join;
    el("room-options").hidden = join;
  }
  function prepare(code = "") {
    inviteCode = code;
    issue = "";
    attempt = "";
    nick.value = el("player-nick").value;
    nick.setCustomValidity("");
    codeInput.value = code;
    markMode(code ? "join" : "create");
    for (const name of ["format", "penalty"]) {
      const local = document.querySelector('input[name="' + name + '"]:checked');
      if (local) form.querySelector('input[name="room-' + name + '"][value="' + local.value + '"]').checked = true;
    }
  }
  function showPanel() {
    const changed = !active;
    if (!el("game").hidden && !latest.room?.started) lobby();
    active = true;
    panel.hidden = false;
    el("setup").hidden = true;
    el("restart").hidden = true;
    document.body.dataset.screen = "room";
    if (changed) {
      window.scrollTo(0, 0);
      el("room-heading").focus({preventScroll:true});
    }
  }
  function home(keepInvite = false) {
    if (el("room-leave-dialog").open) el("room-leave-dialog").close();
    release = null;
    active = false;
    panel.hidden = true;
    issue = "";
    attempt = "";
    inviteCode = "";
    seatSignature = "";
    if (!keepInvite) setAddress("");
    updateInviteLabel();
    lobby();
    window.scrollTo(0, 0);
    el("friends-open").focus({preventScroll:true});
  }
  function node(tag, className, label) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (label) element.textContent = label;
    return element;
  }
  function drawSeats(room, ready) {
    const signature = JSON.stringify([room.seats, room.seat, room.format, ready]);
    if (signature === seatSignature) return;
    seatSignature = signature;
    const previousSeat = document.activeElement?.dataset.sit;
    const list = el("room-seats");
    list.replaceChildren(...room.seats.map((person, index) => {
      const own = index === room.seat;
      const ours = index % 2 === room.seat % 2;
      const item = node("li", person ? "occupied" : "empty");
      if (room.format === "pairs") item.dataset.side = ours ? "ours" : "theirs";
      const number = node("span", "room-seat-number", String(index + 1));
      number.setAttribute("aria-label", "Место " + (index + 1));
      if (person) {
        const image = new Image();
        image.alt = "";
        image.src = TableAvatars.url(person.avatar);
        number.replaceChildren(image);
      }
      const who = node("div", "room-seat-who");
      const notes = [];
      if (own) notes.push("Вы");
      if (index === 0) notes.push("Ведущий");
      if (room.format === "pairs" && !own) notes.push(ours ? "Ваш партнёр" : "Соперник");
      if (person && person.online === false) notes.push("Переподключается");
      if (!person) notes.push("Бот при старте");
      who.append(node("strong", "", person?.name || "Свободно"));
      if (notes.length) who.append(node("small", "", notes.join(" · ")));
      item.append(number, who);
      if (!person && ready && room.seat !== 0) {
        const sit = node("button", "room-sit", "Сесть");
        sit.type = "button";
        sit.dataset.sit = index;
        sit.setAttribute("aria-label", "Сесть на место " + (index + 1));
        item.append(sit);
      }
      if (ready && room.seat === 0 && index !== 0 && person?.online === false) {
        const free = node("button", "room-sit", "Освободить");
        free.type = "button";
        free.dataset.release = index;
        free.setAttribute("aria-label", "Освободить место " + (index + 1) + ", " + person.name);
        item.append(free);
      }
      return item;
    }));
    if (previousSeat !== undefined) list.querySelector('[data-sit="' + previousSeat + '"]')?.focus({preventScroll:true});
  }
  function showEntry(busy) {
    const join = entryMode() === "join";
    const saved = savedRoom();
    el("room-entry").hidden = false;
    el("room-wait").hidden = true;
    el("room-heading").textContent = "Играть с друзьями";
    el("room-subtitle").textContent = inviteCode && join ? "Вас пригласили за стол. Введите своё имя." : "Создайте стол или присоединитесь по приглашению.";
    el("room-connection").hidden = true;
    el("room-resume").hidden = !saved || !!(inviteCode && inviteCode.toUpperCase() !== saved.code);
    el("room-resume-code").textContent = saved?.code || "";
    el("room-resume").disabled = busy;
    for (const control of form.elements) control.disabled = busy || (control === codeInput && !join);
    el("room-submit").firstElementChild.textContent = busy ? "Подключаемся…" : join ? "Присоединиться" : "Создать стол";
  }
  function showWaiting(room, busy) {
    TableCards.setDeck(room.deckId);
    const host = room.seat === 0;
    const ready = latest.status === "ready";
    const online = room.seats.filter(s => s && s.online !== false).length;
    const empty = room.seats.filter(s => !s).length;
    el("room-entry").hidden = true;
    el("room-wait").hidden = false;
    el("room-heading").textContent = room.name || "Стол друзей";
    el("room-subtitle").textContent = (room.format === "pairs" ? "Пара на пару" : "Каждый за себя") +
      " · Боты «" + difficultyNames[room.difficulty ?? "amateur"] + "» · " + TableOptions.name(room.deckId) +
      ". " + TableOptions.penaltyNote(room.penalty) +
      (room.difficulty === "pro" && empty ? " Боты видят карты всех игроков." : "");
    const connection = el("room-connection");
    connection.hidden = false;
    connection.dataset.ok = String(ready);
    connection.textContent = ready ? "На связи" : latest.status === "reconnecting" ? "Восстанавливаем связь…" : "Связь потеряна";
    el("room-copy-code").disabled = el("room-copy-link").disabled = !ready;
    if (!ready || el("room-code").textContent !== room.code) {
      el("room-copy-status").textContent = "";
      el("room-manual-copy").hidden = true;
    }
    el("room-code").textContent = room.code;
    el("room-copy-code").setAttribute("aria-label", "Копировать код " + room.code);
    el("room-occupancy").textContent = online + " из 4";
    drawSeats(room, ready && !busy && !room.started);
    const start = el("room-start");
    start.hidden = !host || room.started;
    start.disabled = !ready || online < 2 || busy;
    const note = el("room-start-note");
    let message = !ready ? "Стол сохранён. Подключаемся повторно." : room.started ? "Восстанавливаем партию." : host
      ? online < 2 ? "Для старта нужен ещё один игрок." : empty ? "Свободные места займут боты." : "Все четверо за столом."
      : "Ведущий начнёт партию, когда все соберутся.";
    if (note.textContent !== message) note.textContent = message;
  }
  function draw() {
    if (!active) return;
    const busy = Boolean(operation || latest.pending || ["connecting", "reconnecting"].includes(latest.status));
    if (latest.room) showWaiting(latest.room, busy);
    else showEntry(busy);
    const problem = navigator.onLine === false ? "Нет подключения к интернету." : issue || latest.error;
    announce(problem || (busy && !latest.room ? "Устанавливаем соединение…" : ""), !!problem);
    const reconnecting = latest.status === "reconnecting";
    el("room-retry").hidden = (busy && !reconnecting) || !problem || (!attempt && !latest.room && !savedRoom());
    el("room-retry").disabled = !!operation || leaving;
  }
  async function run(kind, task) {
    if (operation || leaving) return;
    operation = kind;
    issue = "";
    draw();
    try {
      if (!rooms) throw new Error("Сетевой модуль не загрузился. Обновите страницу и попробуйте ещё раз.");
      await task();
    } catch (error) {
      issue = error?.message || "Подключение не удалось. Попробуйте ещё раз.";
    } finally {
      operation = "";
      draw();
    }
  }
  function submit() {
    const mode = entryMode();
    if (mode === "join" && codeInput.value.trim().toUpperCase() === savedRoom()?.code) {
      resume();
      return;
    }
    const name = confirmPlayerName(nick);
    if (!name || !form.reportValidity()) return;
    attempt = mode;
    run(mode, () => mode === "join"
      ? rooms.join({avatar:TableAvatars.selected, code:codeInput.value.trim(), name})
      : rooms.create({avatar:TableAvatars.selected, name, roomName:"Стол " + name, format:form.querySelector('[name="room-format"]:checked').value,
          penalty:Number(form.querySelector('[name="room-penalty"]:checked').value),
          deckId:TableOptions.deckId,
          difficulty:form.querySelector('[name="room-difficulty"]:checked').value}));
  }
  function resume() {
    attempt = "resume";
    run("resume", () => rooms.resume());
  }
  async function copy(value, isCode) {
    if (!value || latest.status !== "ready") return;
    const field = el("room-invite-text");
    const manual = el("room-manual-copy");
    const status = el("room-copy-status");
    status.textContent = "Копируем…";
    try {
      if (!navigator.clipboard?.writeText) throw new Error();
      await navigator.clipboard.writeText(value);
    } catch {
      manual.hidden = false;
      field.value = value;
      field.focus();
      field.select();
      let copied = false;
      try { copied = document.execCommand("copy"); } catch { /* Show the selected value below. */ }
      if (!copied) {
        status.textContent = "Текст выделен. Выберите «Скопировать».";
        return;
      }
      el(isCode ? "room-copy-code" : "room-copy-link").focus();
    }
    manual.hidden = true;
    status.textContent = latest.status !== "ready" ? "" : isCode ? "Код скопирован." : "Ссылка скопирована.";
  }
  async function closeRoom() {
    if (leaving) return;
    leaving = true;
    try {
      await rooms?.leave();
      if (el("room-leave-dialog").open) el("room-leave-dialog").close();
      home();
    } catch (error) {
      issue = error?.message || "Выйти из комнаты не удалось.";
      el("room-leave-info").textContent = issue;
      draw();
    } finally {
      leaving = false;
    }
  }
  function leave() {
    release = null;
    if (!latest.room) {
      if (operation || ["connecting", "reconnecting"].includes(latest.status)) closeRoom();
      else home();
      return;
    }
    const host = latest.room.seat === 0;
    el("room-leave-heading").textContent = host ? "Закрыть стол?" : "Покинуть стол?";
    el("room-leave-info").textContent = host ? "Все игроки будут отключены от этой комнаты."
      : latest.view?.phase === "end" ? "В следующей партии ваше место займёт бот."
      : latest.room.started ? "Ваше место займёт бот и продолжит партию." : "Ваше место освободится для другого игрока.";
    el("room-leave-confirm").textContent = host ? "Закрыть стол" : "Покинуть стол";
    el("room-leave-dialog").querySelector("[data-close]").textContent = "Остаться";
    if (!el("room-leave-dialog").open) el("room-leave-dialog").showModal();
  }
  function confirmRelease(seat) {
    const room = latest.room;
    const member = room?.seats[seat];
    if (!room?.host || room.started || !member || member.online) return;
    release = {seat, code:room.code, revision:room.revision};
    el("room-leave-heading").textContent = "Освободить место " + (seat + 1) + "?";
    el("room-leave-info").textContent = "За этим местом закреплён игрок «" + member.name + "». После освобождения сюда сможет сесть другой участник.";
    el("room-leave-confirm").textContent = "Освободить место";
    el("room-leave-dialog").querySelector("[data-close]").textContent = "Отмена";
    el("room-leave-dialog").showModal();
  }
  function confirm() {
    if (!release) { closeRoom(); return; }
    const target = release;
    release = null;
    el("room-leave-dialog").close();
    if (latest.room?.code !== target.code || latest.room.revision !== target.revision) {
      issue = "Состав стола изменился. Проверьте место ещё раз.";
      draw();
      return;
    }
    run("release", () => rooms.releaseOffline(target.seat));
  }
  function receive(next) {
    const hadRoom = !!latest.room;
    if (next.status === "ready" && latest.status !== "ready") issue = "";
    latest = next;
    if (leaving) return;
    if (next.room) {
      if (!hadRoom) rememberTable(next.room.code);
      setAddress(next.room.code);
      if (next.room.started && (next.view || !el("game").hidden)) {
        active = false;
        panel.hidden = true;
        return;
      }
      showPanel();
    } else if (hadRoom) {
      if (!next.error) { home(); return; }
      const previousCode = inviteCode;
      setAddress("");
      prepare(previousCode);
      showPanel();
    }
    draw();
  }
  function open(code = "") {
    if (!latest.room) {
      latest = {...latest, error:""};
      prepare(code);
    }
    showPanel();
    draw();
  }
  el("friends-open").addEventListener("click", event => {
    if (location.protocol === "file:" || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(invitation());
  });
  el("room-back").addEventListener("click", leave);
  el("room-leave-confirm").addEventListener("click", confirm);
  el("room-leave-dialog").addEventListener("close", () => { release = null; });
  el("room-resume").addEventListener("click", resume);
  el("room-retry").addEventListener("click", () => {
    if (latest.room || attempt === "resume" || (!attempt && savedRoom())) resume();
    else submit();
  });
  form.addEventListener("submit", event => { event.preventDefault(); submit(); });
  form.addEventListener("change", event => {
    if (event.target.name === "room-mode") {
      issue = "";
      attempt = "";
      latest = {...latest, error:""};
      markMode(entryMode());
      draw();
    }
  });
  el("room-copy-code").addEventListener("click", () => copy(latest.room?.code, true));
  el("room-copy-link").addEventListener("click", () => copy(latest.room?.inviteLink, false));
  el("room-start").addEventListener("click", () => run("start", () => rooms.start()));
  el("room-seats").addEventListener("click", event => {
    const seat = event.target.closest("button[data-sit]");
    if (seat) run("seat", () => rooms.setSeat(Number(seat.dataset.sit)));
    const held = event.target.closest("button[data-release]");
    if (held) confirmRelease(Number(held.dataset.release));
  });
  window.addEventListener("online", draw);
  window.addEventListener("offline", draw);
  if (typeof TableCards !== "undefined") el("room-deck").append(TableCards.back(), face({id:"friends-ace",suit:0,rank:14}));
  rooms?.on(receive);
  updateInviteLabel();
  // Open the invitation form on the first visit. A reload of a saved table
  // still lands in the lobby with the explicit Continue button.
  const invited = invitation();
  if (invited && savedRoom()?.code !== invited) open(invited);
  else if (!invited && new URL(location.href).searchParams.get("friends") === "1") open();
  window.addEventListener("pageshow", event => {
    if (event.persisted && active) home(true);
  });
  function resumeSaved(code) {
    open(code);
    resume();
  }
  return {leave, resumeTarget, resumeSaved, enteredSolo};
})();
updateContinueButton();
