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
  const serverCode = /^[JSR][ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;
  const viewer = window.TableWatch;
  let latest = {room:null, status:"idle", pending:false, error:""};
  let active = false;
  let operation = "";
  let attempt = "";
  let issue = "";
  let leaving = false;
  let inviteCode = "";
  let seatSignature = "";
  let release = null;
  let probe = null;
  let probeTimer;
  let taskId = 0;

  function savedRoom(code) {
    try {
      const saved = rooms?.saved(code);
      return saved && (!code || code === saved.code) ? saved : null;
    } catch { return null; }
  }
  function enteredCode() {
    const raw = codeInput.value.trim();
    if (!raw.includes("?")) return raw.toUpperCase();
    try { return new URL(raw, location.href).searchParams.get(codeQuery)?.trim().toUpperCase() || ""; }
    catch { return ""; }
  }
  function invitation() {
    if (location.protocol === "file:") return "";
    return new URL(location.href).searchParams.get(codeQuery)?.trim().toUpperCase() || "";
  }
  function rememberTable(table) {
    try { ClubTab.setItem(lastTableKey, table);window.ClubAccount?.saveGame?.(); } catch {}
  }
  function resumeTarget(hasSolo) {
    const saved = savedRoom(invitation() || undefined);
    if (!saved || !hasSolo || invitation() === saved.code) return saved;
    try { return ClubTab.getItem(lastTableKey) === saved.code ? saved : null; }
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
    if (code) {
      url.searchParams.set(codeQuery, code);
      if (latest.room?.server && !latest.room.spectator) url.searchParams.set("club","resume");
    } else {
      url.searchParams.delete(codeQuery);
      if (url.searchParams.get("club") === "resume") url.searchParams.delete("club");
    }
    url.searchParams.delete("friends");
    url.searchParams.delete("server");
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
  function resetProbe() {
    clearTimeout(probeTimer);
    probe = null;
  }
  // Inspect only the public status. A slow response for a previous input must
  // never turn a different table's Join button into Watch or Resume.
  function inspectEntry(delay = 0) {
    resetProbe();
    if (!active || latest.room || entryMode() !== "join") return;
    const code = enteredCode();
    if (!serverCode.test(code) || savedRoom(code)) return;
    const query = probe = {code, checking:true};
    probeTimer = setTimeout(async () => {
      if (query !== probe) return;
      // The public status is advisory. On a slow connection let the player
      // submit without waiting for a full timeout. Join validates the seat.
      const unlock = setTimeout(() => {
        if (query !== probe || code !== enteredCode() || operation || latest.room) return;
        query.checking = false;
        draw();
      }, 700);
      try {
        if (navigator.onLine === false) throw new Error("Нет подключения к интернету.");
        query.info = await rooms.inspect(code);
      } catch (error) {
        query.network = !!error?.network;
        if (!query.network) query.error = error?.message || "Не удалось проверить стол.";
      } finally { clearTimeout(unlock); }
      if (query === probe && code === enteredCode()) {
        query.checking = false;
        draw();
      }
    }, delay);
  }
  function entryAction() {
    if (entryMode() !== "join") return "create";
    const code = enteredCode();
    if (code && savedRoom(code)) return "resume";
    if (!serverCode.test(code)) return "join";
    if (probe?.code !== code) return "inspect";
    if (probe.checking) return "checking";
    if (probe.info?.started || probe.info?.ended) return "watch";
    // Transport failure is not a verdict on this invitation. Admission
    // still requires an explicit submit and the server's own checks.
    if (probe.network) return "join";
    if (probe.error || probe.info?.full) return "inspect";
    return "join";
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
    resetProbe();
    viewer.hide();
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
    if (busy && operation === "resume") {
      el("room-entry").hidden = true;
      el("room-wait").hidden = true;
      el("room-connection").hidden = true;
      el("room-heading").textContent = "Возвращаемся за стол";
      el("room-subtitle").textContent = "Стол " + enteredCode();
      return;
    }
    const join = entryMode() === "join";
    const code = join ? enteredCode() : "";
    const saved = savedRoom(code || undefined);
    const action = entryAction();
    const server = serverCode.test(code);
    const needName = action === "create" || action === "join" || action === "checking";
    const watching = action === "watch";
    const ended = watching && probe.info.ended;
    const matching = join && code && saved;
    const returnHere = window.ClubAccount?.active?.() ? "Для возврата на другом устройстве войди в тот же аккаунт." : "Место гостя сохраняется в этом браузере или приложении.";
    el("room-entry").hidden = false;
    el("room-wait").hidden = true;
    el("room-heading").textContent = matching ? "Ваш стол" : watching ? ended ? "Партия завершена" : "Партия идёт" : "Играть с друзьями";
    el("room-subtitle").textContent = matching ? "Вернитесь на своё место, чтобы продолжить."
      : watching ? ended ? "Можно посмотреть итоговый счёт." : "Можно смотреть игру вживую. Карты на руках скрыты."
      : action === "checking" ? "Проверяем приглашение…"
      : action === "inspect" && probe?.info?.full ? "За столом четыре игрока. После старта можно смотреть игру."
      : inviteCode === code && join && needName && code ? "Вас пригласили за стол. Введите своё имя."
      : "Создайте стол или присоединитесь по приглашению.";
    el("room-connection").hidden = true;
    el("room-profile").hidden = !needName;
    el("room-resume").hidden = !saved || (join && !!codeInput.value.trim());
    el("room-resume-code").textContent = saved?.code || "";
    el("room-resume").disabled = busy;
    const note = el("room-entry-note");
    note.textContent = watching ? "Уже играли здесь? Откройте ссылку в прежнем браузере или приложении, чтобы вернуть своё место."
      : server && (needName || matching) ? returnHere : "";
    note.hidden = !note.textContent;
    for (const control of form.elements) {
      control.disabled = busy || (control === codeInput && !join) || (!needName && el("room-profile").contains(control));
    }
    const submit = el("room-submit");
    submit.dataset.action = action;
    submit.disabled = busy || action === "checking" || navigator.onLine === false;
    submit.firstElementChild.textContent = busy ? "Подключаемся…" : ({
      create:"Создать стол", join:"Присоединиться", resume:"Вернуться за стол",
      watch:ended ? "Смотреть итоги" : "Смотреть партию", checking:"Проверяем стол…", inspect:"Проверить ещё раз"
    })[action];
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
      ". " + TableOptions.penaltyNote(room.penalty);
    el("room-host-note").textContent = "На ход даётся 15 секунд. За 5 секунд до конца прозвучит сигнал. За игрока офлайн сразу ходит «Новичок». " +
      (room.server ? "После старта игра продолжится, даже если создатель выйдет. По этой ссылке игроки смогут вернуться, а гости — смотреть партию."
        : "Этот стол работает, пока вкладка ведущего открыта.");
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
    if (latest.room?.spectator) {
      viewer.render(latest, issue);
      return;
    }
    if (!active) return;
    const busy = Boolean(operation || latest.pending || ["connecting", "reconnecting"].includes(latest.status));
    if (latest.room) showWaiting(latest.room, busy);
    else showEntry(busy);
    const problem = navigator.onLine === false ? "Нет подключения к интернету." : issue || latest.error || (!busy && !latest.room ? probe?.error : "");
    announce(problem || (busy && !latest.room ? "Устанавливаем соединение…" : ""), !!problem);
    const reconnecting = latest.status === "reconnecting";
    el("room-retry").hidden = operation === "start" || (busy && !reconnecting) || !problem || (!latest.room && (!attempt || !!probe?.error || entryAction() !== attempt));
    el("room-retry").disabled = !!operation || leaving;
  }
  async function run(kind, task) {
    if (operation || leaving) return;
    const id = ++taskId;
    operation = kind;
    issue = "";
    draw();
    try {
      if (!rooms) throw new Error("Сетевой модуль не загрузился. Обновите страницу и попробуйте ещё раз.");
      // A signed-in player can follow an invite directly on a second device.
      // Restore their existing seat before submitting a fresh admission.
      const target = enteredCode();
      if ((kind === "join" || kind === "watch") && /^J/.test(target) && serverCode.test(target)
          && !savedRoom(target) && window.ClubAccount?.active?.()) {
        const stillOpen = () => id === taskId && active && !leaving && !latest.room && enteredCode() === target;
        await window.ClubAccount.checkLobby?.(stillOpen);
        if (!stillOpen()) return;
        if (savedRoom(target)) return await rooms.resume(target);
      }
      await task();
    } catch (error) {
      if (id !== taskId) return;
      issue = error?.message || "Подключение не удалось. Попробуйте ещё раз.";
      if (kind === "join" || kind === "resume" || kind === "watch") inspectEntry();
    } finally {
      if (id === taskId) {
        // A pending-start exit must never turn into a close-table action.
        if (kind === "start" && el("room-leave-dialog").open) el("room-leave-dialog").close();
        operation = "";
        draw();
      }
    }
  }
  function submit() {
    if (operation || leaving || latest.room || !active) return;
    const mode = entryAction();
    const code = enteredCode();
    if (mode === "checking") return;
    if (mode === "inspect") { refreshEntry(); return; }
    if (mode === "resume") { resume(code); return; }
    if (mode === "watch") {
      attempt = mode;
      run(mode, () => rooms.watch(code));
      return;
    }
    const name = confirmPlayerName(nick);
    if (!name || !form.reportValidity()) return;
    attempt = mode;
    run(mode, () => mode === "join"
      ? rooms.join({avatar:TableAvatars.selected, code:code || codeInput.value.trim(), name})
      : rooms.create({avatar:TableAvatars.selected, name, roomName:"Стол " + name, format:form.querySelector('[name="room-format"]:checked').value,
          penalty:Number(form.querySelector('[name="room-penalty"]:checked').value),
          deckId:TableOptions.deckId,
          difficulty:form.querySelector('[name="room-difficulty"]:checked').value}));
  }
  function resume(code) {
    attempt = "resume";
    run("resume", () => rooms.resume(code));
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
    taskId++;
    operation = "";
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
    if (latest.room.spectator) { closeRoom(); return; }
    const host = latest.room.seat === 0;
    const starting = host && operation === "start" && latest.room.code[0] === "J" && !latest.room.started;
    const keepSeat = starting || (latest.room.server && latest.room.started);
    el("room-leave-heading").textContent = keepSeat ? "Выйти в лобби?" : host ? "Закрыть стол?" : "Покинуть стол?";
    el("room-leave-info").textContent = starting
      ? "Проверка запуска остановится. Если партия уже началась, вы сможете вернуться за стол с этого устройства."
      : keepSeat
      ? latest.view?.phase === "end" ? "Вернуться к итогам можно по ссылке на стол."
        : "Место останется за вами. Пока вас нет, «Новичок» будет ходить за вас. Вернуться можно из лобби или по ссылке на этом устройстве."
      : host ? "Все игроки будут отключены от этой комнаты."
      : latest.view?.phase === "end" ? "В следующей партии ваше место займёт бот."
      : latest.room.started ? "Ваше место займёт бот и продолжит партию." : "Ваше место освободится для другого игрока.";
    el("room-leave-confirm").textContent = keepSeat ? "Выйти в лобби" : host ? "Закрыть стол" : "Покинуть стол";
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
    const previousCode = latest.room?.code || inviteCode;
    const wasWatching = !!latest.room?.spectator;
    const waiting = active && hadRoom && !wasWatching && !latest.room.started;
    if (next.status === "ready" && latest.status !== "ready") issue = "";
    latest = next;
    if (leaving) return;
    if (wasWatching && !next.room?.spectator) viewer.hide();
    if (next.room) {
      resetProbe();
      if (!hadRoom && !next.room.spectator) rememberTable(next.room.code);
      setAddress(next.room.code);
      if (next.room.spectator) {
        active = false;
        panel.hidden = true;
        viewer.render(next);
        return;
      }
      if (next.room.started && (next.view || !el("game").hidden)) {
        // The host and each seated guest see the same accepted start. A
        // retry, a restored seat and a clock-only update do not replay it.
        if (waiting && next.room.code === previousCode && next.view) window.ClubShell?.dive?.();
        active = false;
        panel.hidden = true;
        return;
      }
      showPanel();
    } else if (hadRoom) {
      if (!next.error) { home(); return; }
      setAddress(previousCode);
      prepare(previousCode);
      showPanel();
      inspectEntry();
    }
    draw();
  }
  function open(code = "") {
    if (!latest.room) {
      latest = {...latest, error:""};
      prepare(code);
    }
    showPanel();
    inspectEntry();
    draw();
  }
  function refreshEntry(delay = 0) {
    if (!active || latest.room || operation || leaving) return;
    issue = "";
    attempt = "";
    latest = {...latest, error:""};
    inspectEntry(delay);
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
  el("room-resume").addEventListener("click", () => {
    const code = el("room-resume-code").textContent;
    if (code && savedRoom(code)) resumeSaved(code);
    else refreshEntry();
  });
  el("watch-exit").addEventListener("click", closeRoom);
  el("watch-retry").addEventListener("click", () => {
    const room = latest.room;
    if (room?.spectator) run("watch", () => rooms.watch(room.code));
  });
  el("room-retry").addEventListener("click", () => {
    if (latest.room) resume(latest.room.code);
    else submit();
  });
  form.addEventListener("submit", event => { event.preventDefault(); submit(); });
  codeInput.addEventListener("input", () => refreshEntry(180));
  form.addEventListener("change", event => {
    if (event.target.name === "room-mode") {
      markMode(entryMode());
      refreshEntry();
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
  window.addEventListener("online", () => {
    if (active && !latest.room && !operation) refreshEntry();
    else draw();
  });
  window.addEventListener("offline", draw);
  window.addEventListener("storage", () => {
    if (active && !latest.room && entryMode() === "join" && serverCode.test(enteredCode())) {
      if (Boolean(savedRoom(enteredCode())) !== (el("room-submit").dataset.action === "resume")) refreshEntry();
    } else if (!active && !latest.room && !el("setup").hidden) updateContinueButton();
  });
  if (typeof TableCards !== "undefined") el("room-deck").append(TableCards.back(), face({id:"friends-ace",suit:0,rank:14}));
  rooms?.on(receive);
  updateInviteLabel();
  // An invitation points to one specific table, even when other tables are saved.
  const invited = invitation();
  if (invited && (serverCode.test(invited) || !savedRoom(invited))) open(invited);
  else if (!invited && new URL(location.href).searchParams.get("friends") === "1") open();
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    if (latest.room?.spectator) viewer.render(latest);
    else if (active && !latest.room) { showPanel(); refreshEntry(); }
    else if (active && latest.room?.server) { showPanel(); draw(); }
    else if (active) home(true);
  });
  function resumeSaved(code) {
    open(code);
    resume(code);
  }
  return {leave, resumeTarget, resumeSaved, enteredSolo};
})();
updateContinueButton();
