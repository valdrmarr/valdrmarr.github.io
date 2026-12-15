// A room has one authoritative browser. Only per-seat projections cross a data channel.
window.TableRooms = (() => {
  "use strict";
  const label = "iron-joker-v1";
  const script = document.currentScript;
  const relayEndpoint = script?.dataset.relay === "same-origin" ? location.origin : script?.dataset.relay || "";
  const assetVersion = script?.src ? new URL(script.src, location.href).searchParams.get("v") : "";
  const storageKey = "iron-joker.room.v1";
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const chunkSize = 8000, maxChunks = 180, timeout = 18000;
  const turnLength = 15000, resultPause = 4000;
  const listeners = new Set();
  const reactionDelay = 2500;
  const reactionIds = Object.freeze(["clap","laugh","wow","sad","think","fire","facepalm","angry","good","thanks","oops","extra","joker","again"]);
  const reactionListeners = new Set();
  let active, library, transfer = 0;
  let latest = {room:null, view:null, status:"idle", pending:false, error:""};

  function emit(change, events = []) {
    latest = {...latest, ...change};
    if (!latest.room) latest.previousSheet=null;
    for (const listener of listeners) {
      try { listener({...latest, events}); } catch (error) { console.error(error); }
    }
  }
  function on(listener) {
    listeners.add(listener);
    listener({...latest, events:[]});
    return () => listeners.delete(listener);
  }

  // Reactions bypass the turn command queue, snapshots and session storage.
  // They never reset a deadline or invalidate a card already in flight.
  function onReaction(listener) {
    reactionListeners.add(listener);
    return () => reactionListeners.delete(listener);
  }
  function showReaction(seat, id) {
    for (const listener of reactionListeners) {
      try { listener({seat,id}); } catch (error) { console.error(error); }
    }
  }
  function relayReaction(s, seat, id) {
    const now=Date.now();
    if (!s.game?.humanSeats.includes(seat) || !reactionIds.includes(id) || now<s.reactionAfter[seat]) return false;
    s.reactionAfter[seat]=now+reactionDelay;
    for (const viewer of s.game.humanSeats) {
      if (viewer===0 || viewer===seat) continue; // the sender renders locally
      const channel=s.clients.get(s.members[viewer]?.id)?.conn;
      if (!channel?.open) continue;
      try { write(channel,{kind:"reaction",seat:(seat-viewer+4)%4,id}); }
      catch { /* Optional, never interrupt a game for a missed reaction. */ }
    }
    showReaction(seat,id);
    return true;
  }
  function react(id) {
    const s=active;
    if (!s || latest.status!=="ready" || !latest.room?.reactions || !latest.view?.humanSeats.includes(0) ||
        !reactionIds.includes(id)) return false;
    if (s.host) return relayReaction(s,0,id);
    const now=Date.now();
    if (!s.channel?.open || !s.accepted || now<s.reactionAfter[0]) return false;
    try { write(s.channel,{kind:"reaction",id}); } catch { return false; }
    s.reactionAfter[0]=now+reactionDelay;
    showReaction(0,id);
    return true;
  }
  function check(condition, message) { if (!condition) throw new Error(message); }
  function text(value, limit, fallback = "") {
    const clean = typeof value === "string" ? value.trim().replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "").trim() : "";
    check(Array.from(clean).length <= limit, "Слишком длинное имя.");
    return clean || fallback;
  }
  function randomCode() { return Array.from(crypto.getRandomValues(new Uint8Array(8)), n => alphabet[n % 32]).join(""); }
  function secret() { return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,"0")).join(""); }
  function codeFrom(input) {
    let code = String(input || "").trim();
    if (code.includes("?")) { try { code = new URL(code, location.href).searchParams.get("room") || ""; } catch {} }
    code = code.toUpperCase();
    check((code.length === 8 || (code.length === 9 && "RL".includes(code[0]))) && [...code].every(c => alphabet.includes(c)),
      "Введите код целиком или вставьте ссылку на стол.");
    return code;
  }
  function linkFor(code) {
    const native = location.protocol==="file:" || window.Capacitor?.isNativePlatform?.();
    const url = new URL(native ? "https://valdrmarr.github.io/iron-joker/" : location.href);
    url.search = ""; url.hash = ""; url.searchParams.set("room", code);
    if (assetVersion) url.searchParams.set("v",assetVersion);
    return url.href;
  }
  function read() {
    try { return JSON.parse(sessionStorage.getItem(storageKey)); } catch { return null; }
  }
  function saved() {
    const s = read();
    return s?.v === 1 ? {code:s.code, host:s.host, name:s.roomName} : null;
  }
  function persist(s) {
    if (!s.established || active !== s) return;
    const record = {v:1, host:s.host, code:s.code, name:s.name, avatar:s.avatar, roomName:s.roomName,
      format:s.format, penalty:s.penalty, deckId:s.deckId, difficulty:s.difficulty, credential:s.credential, sequence:s.sequence,
      revision:s.revision, gameRevision:s.gameRevision};
    if (s.host) Object.assign(record, {members:s.members, state:s.game, matchNumber:s.matchNumber, previousSheet:s.previousSheet,
      turnClock:s.turnClock, nextDealAt:s.nextDealAt, relayOwner:s.relayOwner});
    try {
      const data=JSON.stringify(record);
      if (!s.host && data===s.savedGuest) return;
      sessionStorage.setItem(storageKey,data);
      if (!s.host) s.savedGuest=data;
      s.savedRevision=s.revision;
    } catch {}
  }
  function clearSaved(s) {
    if (read()?.code === s.code) { try { sessionStorage.removeItem(storageKey); } catch {} }
  }
  function gate() {
    let resolve, reject;
    const promise = new Promise((ok, no) => {resolve=ok; reject=no;});
    return {promise, resolve, reject};
  }
  async function loadPeer() {
    if (typeof window.Peer === "function") return window.Peer;
    if (!library) library = new Promise((resolve,reject) => {
      const script = document.createElement("script");
      const finish = ok => {
        clearTimeout(timer);
        script.onload = script.onerror = null;
        if (ok && typeof window.Peer === "function") resolve(window.Peer);
        else { library = null; script.remove(); reject(new Error("Не удалось загрузить сетевой режим. Проверьте соединение.")); }
      };
      const timer = setTimeout(() => finish(false), timeout);
      script.src = "vendor/peerjs.min.js";
      script.onload = () => finish(true);
      script.onerror = () => finish(false);
      document.head.append(script);
    });
    return library;
  }
  function makeSession(values) {
    return Object.assign({links:new Map(), clients:new Map(), members:[null,null,null,null], sequence:0, difficulty:"amateur", deckId:"default",
      revision:0, gameRevision:0, matchNumber:values.state ? 1 : 0, generation:0, failures:0, established:false, game:null}, values,
      {avatar:TableNetGame.avatarFor(values.avatar), reactionAfter:[0,0,0,0]});
  }
  function write(connection, message) {
    const raw = JSON.stringify(message);
    const total = Math.ceil(raw.length / chunkSize);
    check(total <= maxChunks, "Снимок партии слишком велик.");
    if (total <= 1) { connection.send(raw); return; }
    const id = ++transfer;
    for (let i=0; i<total; i++) connection.send(JSON.stringify({kind:"piece", id, i, total, part:raw.slice(i*chunkSize,(i+1)*chunkSize)}));
  }
  function readFromHost(s, raw) {
    check(typeof raw === "string" && raw.length <= chunkSize * 2 + 300, "Некорректный ответ комнаты.");
    const packet = JSON.parse(raw);
    if (packet.kind !== "piece") return packet;
    check(Number.isSafeInteger(packet.id) && Number.isInteger(packet.total) && packet.total>1 && packet.total<=maxChunks &&
      typeof packet.part === "string" && packet.part.length<=chunkSize, "Некорректный фрагмент.");
    if (packet.i === 0) s.parts = {id:packet.id,total:packet.total,items:[]};
    const parts = s.parts;
    check(parts && packet.id===parts.id && packet.total===parts.total && packet.i===parts.items.length, "Потерян фрагмент партии.");
    parts.items.push(packet.part);
    if (parts.items.length !== parts.total) return null;
    s.parts = null;
    return JSON.parse(parts.items.join(""));
  }
  function roster(s, seat) {
    const clock=s.turnClock;
    return {code:s.code,name:s.roomName,inviteLink:linkFor(s.code),host:seat===0,seat,format:s.format,penalty:s.penalty,deckId:s.deckId,difficulty:s.difficulty || "amateur",
      nextDealIn:s.nextDealAt == null ? null : Math.max(0,s.nextDealAt-Date.now()),
      turnClock:clock ? {revision:clock.revision,seat:clock.seat,waiting:!clock.started,durationMs:turnLength,
        remaining:clock.started ? Math.max(0,clock.deadline-Date.now()) : null} : null,
      started:!!s.game,reactions:true,matchNumber:s.matchNumber,revision:s.revision,gameRevision:s.gameRevision,
      seats:s.members.map((member,i) => member && {name:member.name,avatar:TableNetGame.avatarFor(member.avatar),
        online:i===0 || s.clients.has(member.id),host:i===0})};
  }
  function snapshot(s, seat, frames, includeView, historyBase=0, knownMatch) {
    const message = {kind:"state", room:roster(s,seat)};
    if (!includeView) return message;
    if (knownMatch!==s.matchNumber) {
      historyBase=0;
      if (s.previousSheet) message.previousSheet=TableNetGame.scoreSummary(s.previousSheet,seat);
    }
    message.historyBase = historyBase;
    message.view = s.game ? TableNetGame.view(s.game,seat,{historySince:historyBase}) : null;
    message.events = frames.map(frame => {
      const event = TableNetGame.event(frame,seat,{compact:true});
      event.historyLength = frame.state.history.length;
      event.trickCount = frame.state.roundTricks.length;
      return event;
    });
    return message;
  }

  // Compare only the already-redacted, JSON-shaped projection for ONE seat.
  // Each message carries its own complete view. No prior animation, cache or
  // other seat is needed to reconstruct a frame after a reconnect.
  function sameValue(a,b) {
    if (a===b) return true;
    if (!a || !b || typeof a!=="object" || typeof b!=="object") return false;
    if (Array.isArray(a)) {
      if (!Array.isArray(b) || a.length!==b.length) return false;
      for (let i=0;i<a.length;i++) if (!sameValue(a[i],b[i])) return false;
      return true;
    }
    const keys=Object.keys(a);
    if (Array.isArray(b) || keys.length!==Object.keys(b).length) return false;
    for (const key of keys) if (!sameValue(a[key],b[key])) return false;
    return true;
  }
  function frameChanges(row,base) {
    const delta={};
    for (const key of Object.keys(row)) {
      if (key==="players") delta.players=row.players.map((p,i)=>frameChanges(p,base.players[i]));
      else if (!sameValue(row[key],base[key])) delta[key]=row[key];
    }
    // An early frame need not have the final state's optional joker fields.
    // History and trick slices are restored separately by receiveState.
    for (const key of Object.keys(base)) {
      if (key!=="history" && key!=="roundTricks" && !(key in row)) (delta.removed ??= []).push(key);
    }
    return delta;
  }
  function expandFrame(delta,base) {
    const row={...base,...delta};
    if (delta.players) row.players=delta.players.map((p,i)=>expandFrame(p,base.players[i]));
    if (delta.removed) {
      for (const key of delta.removed) delete row[key];
      delete row.removed;
    }
    return row;
  }
  // The visible cards in the current deal recur on most moves. Keep every
  // value (including the joker's declared suit) but send field names once
  // in the codec instead of once per card. Leave legacy entries untouched.
  function packEntry(entry) {
    const {seat,card,mode,suit}=entry;
    if (!card || (mode===undefined)!==(suit===undefined)) return entry;
    return mode===undefined ? [seat,card.id,card.suit,card.rank] : [seat,card.id,card.suit,card.rank,mode,suit];
  }
  function unpackEntry(entry) {
    if (!Array.isArray(entry)) return entry;
    const [seat,id,face,rank,mode,suit]=entry;
    const card={id,suit:face,rank};
    return entry.length===4 ? {seat,card} : {seat,card,mode,suit};
  }
  function mapVisibleCards(view,transform) {
    view.lottery=view.lottery.map(transform);
    view.trick=view.trick.map(transform);
    if (view.lastTrick) view.lastTrick.cards=view.lastTrick.cards.map(transform);
    for (const trick of view.roundTricks) trick.cards=trick.cards.map(transform);
  }
  function receiveState(s, packet) {
    const room = packet.room;
    check(room && room.code===s.code && Number.isInteger(room.seat) && room.seat>=0 && room.seat<4 &&
      room.host===s.host && Number.isSafeInteger(room.revision) && Number.isSafeInteger(room.gameRevision), "Неверное состояние комнаты.");
    if (room.revision < (latest.room?.revision ?? -1)) return;
    const newMatch=room.matchNumber!==latest.room?.matchNumber;
    if (newMatch) {
      clearTimeout(s.renderTimer);
      s.renderingRevision=s.presentedRevision=null;
      s.reactionAfter.fill(0);
    }
    for (const member of room.seats) if (member) member.avatar=TableNetGame.avatarFor(member.avatar);
    if (room.nextDealIn != null) room.nextDealAt=Date.now()+room.nextDealIn;
    if (room.turnClock?.remaining != null) {
      // Deadlines on different devices cannot be compared directly. Keep the
      // countdown on this device's clock, including after a reconnect.
      room.turnClock.until = Date.now() + room.turnClock.remaining;
    }
    const view = Object.prototype.hasOwnProperty.call(packet,"view") ? packet.view : latest.view;
    if (packet.frameDelta===1) mapVisibleCards(packet.view,unpackEntry);
    if (packet.view && packet.historyBase) {
      check(latest.view?.history.length===packet.historyBase,"Требуется полная копия листа счёта.");
      view.history=latest.view.history.concat(view.history);
    }
    const events = (packet.events || []).map(event => {
      if (event.state) {
        if (packet.frameDelta===1) event.state=expandFrame(event.state,view);
        event.state.history = view.history.slice(0,event.historyLength);
        const tricks = event.state.round===view.round ? view.roundTricks : view.history.find(d=>d.round===event.state.round)?.tricks;
        event.state.roundTricks = (tricks || []).slice(0,event.trickCount);
      }
      delete event.historyLength;
      delete event.trickCount;
      return event;
    });
    s.roomName=room.name; s.seat=room.seat; s.avatar=room.seats[room.seat]?.avatar || "flag";
    s.deckId=JokerGame.normalizeDeck(room.deckId); s.format=room.format; s.penalty=room.penalty; s.difficulty=room.difficulty;
    const previousSheet=packet.previousSheet || (newMatch ? null : latest.previousSheet);
    emit({room,view,previousSheet,status:"ready",error:"",pending:!!s.command},events);
  }
  function broadcast(s, frames = null, newClient = null) {
    syncTurnClock(s);
    persist(s);
    for (let seat=1;seat<4;seat++) {
      const client = s.clients.get(s.members[seat]?.id);
      if (!client) continue;
      try {
        const includeView=frames!==null || client===newClient;
        const packet=snapshot(s,seat,frames || [],includeView,client.historyLength || 0,client.matchNumber);
        if (client.frameDelta && packet.view) {
          packet.frameDelta=1;
          for (const event of packet.events) event.state=frameChanges(event.state,packet.view);
          mapVisibleCards(packet.view,packEntry);
        }
        write(client.conn,packet);
        if (includeView) {
          client.historyLength=s.game?.history.length || 0;
          client.matchNumber=s.matchNumber;
        }
      }
      catch { client.conn.close(); }
    }
    receiveState(s,snapshot(s,0,frames || [],frames!==null || !latest.room,latest.view?.history.length || 0,latest.room?.matchNumber));
  }
  function rejectCommand(s, message) {
    if (!s.command) return;
    clearTimeout(s.command.timer);
    s.command.reject(new Error(message));
    s.command = null;
  }
  function shutdown(s) {
    clearTimeout(s.dealTimer);
    s.dealTimer=null;
    clearTimeout(s.turnTimer);
    clearTimeout(s.renderTimer);
    s.renderingRevision=null;
    s.generation++;
    clearTimeout(s.deadline); s.deadline=null; clearTimeout(s.retry);
    clearTimeout(s.signalRetry); s.signalRetry=null;
    for (const client of s.links.values()) clearTimeout(client.deadline);
    s.links.clear(); s.clients.clear(); s.channel=null; s.parts=null;
    const peer=s.peer; s.peer=null;
    try { peer?.destroy(); } catch {}
  }
  function finish(s, message, forget) {
    if (active!==s) return;
    if (forget) clearSaved(s);
    active=null;
    shutdown(s);
    rejectCommand(s,message || "Вы вышли из комнаты.");
    s.opening?.reject(new Error(message || "Подключение отменено."));
    s.opening=null;
    emit({room:null,view:null,status:message ? "offline":"idle",pending:false,error:message});
  }
  function failed(s, message) {
    if (active!==s) return;
    shutdown(s);
    rejectCommand(s,message);
    if (!s.established && !s.restoring) { finish(s,message,false); return; }
    s.opening?.reject(new Error(message)); s.opening=null;
    emit({status:"reconnecting",pending:false,error:message});
    const delay = Math.min(12000, 800 * 2 ** Math.min(s.failures++,4));
    s.retry=setTimeout(() => { if (active===s && !s.leaving) connect(s); },delay);
  }
  function ready(s) {
    clearTimeout(s.deadline);
    s.established=true; s.restoring=false; s.failures=0;
    persist(s);
    s.opening?.resolve(latest.room); s.opening=null;
  }
  function commitMove(s, frames) {
    s.revision++; s.gameRevision++;
    broadcast(s,frames);
  }
  function expireTurn(s, clock) {
    if (active !== s || s.turnClock !== clock || s.gameRevision !== clock.revision || s.game.turn !== clock.seat) return;
    if (Date.now()<clock.deadline) { syncTurnClock(s); return; }
    JokerGame.autoTurn(s.game,clock.seat);
    const frames=JokerGame.takeTimeline(s.game);
    const action=frames.find(frame=>frame.seat===clock.seat && ["trump","bid","play"].includes(frame.type));
    if (action) action.automatic=true;
    commitMove(s,frames);
  }
  // Only the host advances a scored hand. Roster changes, open dialogs and
  // rendering speed must not restart this pause or trigger a second deal.
  function syncNextDeal(s) {
    if (s.game?.phase!=="round" || s.leaving) {
      clearTimeout(s.dealTimer);
      s.dealTimer=s.nextDealAt=null;
      return;
    }
    if (s.dealTimer!=null) return;
    const now=Date.now(), round=s.game.round;
    s.nextDealAt=Math.min(s.nextDealAt ?? now+resultPause,now+resultPause);
    const timer=s.dealTimer=setTimeout(()=>{
      if (active!==s || s.dealTimer!==timer || !s.host || s.leaving || latest.status!=="ready" ||
          s.game.phase!=="round" || s.game.round!==round) return;
      hostMutation(s,0,{type:"next"});
    },Math.max(0,s.nextDealAt-now));
  }
  function syncTurnClock(s) {
    syncNextDeal(s);
    clearTimeout(s.turnTimer);
    const game=s.game;
    if (!game || !["trump","bid","play"].includes(game.phase) || !game.humanSeats.includes(game.turn)) {
      s.turnClock=null; return;
    }
    const now=Date.now();
    if (s.turnClock?.revision!==s.gameRevision || s.turnClock.seat!==game.turn) {
      // A connected player starts the clock after seeing the decision. Put a
      // finite bound on lost presentation messages and suspended guest tabs.
      s.turnClock={revision:s.gameRevision,seat:game.turn,started:false,deadline:now+45000,renderLimit:now+75000};
    }
    const clock=s.turnClock;
    if (clock.seat!==0 && !s.clients.has(s.members[clock.seat]?.id)) {
      // The old host-led rooms still reserve a disconnected guest's seat.
      // Use the ordinary timeout path for this move only, even mid-countdown.
      clock.started=true;
      clock.deadline=now;
    }
    s.turnTimer=setTimeout(()=>expireTurn(s,clock),Math.max(0,clock.deadline-now));
  }
  function startDecision(s, seat, revision) {
    const clock=s.turnClock;
    if (!clock || clock.started || clock.revision!==revision) return;
    if (Date.now()>=clock.deadline) { expireTurn(s,clock); return; }
    if (seat===clock.seat) {
      clock.started=true;
      clock.deadline=Date.now()+turnLength;
    } else if (seat===0 && !clock.hostPresented) {
      clock.hostPresented=true;
      const peer=s.clients.get(s.members[clock.seat]?.id);
      // If the guest disappears before it acknowledges, the host still advances.
      // An active, slower guest can confirm its actual presentation once.
      if (!peer?.timedTurns) clock.started=true;
      clock.deadline=Math.min(clock.deadline,Date.now()+turnLength);
      if (!clock.started) {
        // The guest is still animating. Only the host's fallback deadline
        // changed; everyone already sees this revision in the waiting state.
        syncTurnClock(s);
        persist(s);
        return;
      }
    } else return;
    s.revision++; broadcast(s);
  }
  function presentTurn(revision) {
    const s=active, clock=latest.room?.turnClock;
    if (!s || latest.status!=="ready" || !clock?.waiting || clock.revision!==revision) return;
    if (s.host) { startDecision(s,0,revision); return; }
    if (s.seat!==clock.seat || !s.channel?.open || s.presentedRevision===revision) return;
    s.presentedRevision=revision;
    clearTimeout(s.renderTimer);
    try { write(s.channel,{kind:"turn-ready",rev:revision}); }
    catch { failed(s,"Не удалось подтвердить готовность к ходу."); }
  }
  function presentingTurn(revision) {
    const s=active, clock=latest.room?.turnClock;
    if (!s || s.host || !clock?.waiting || s.seat!==clock.seat || clock.revision!==revision ||
        s.renderingRevision===revision || s.presentedRevision===revision) return;
    clearTimeout(s.renderTimer);
    s.renderingRevision=revision;
    const notify=()=>{
      const current=latest.room?.turnClock;
      if (active!==s || !current?.waiting || current.revision!==revision || !s.channel?.open ||
          s.presentedRevision===revision || window.document?.hidden) return;
      try { write(s.channel,{kind:"turn-presenting",rev:revision}); }
      catch { failed(s,"Соединение с хозяином прервалось."); return; }
      s.renderTimer=setTimeout(notify,4000);
    };
    s.renderTimer=setTimeout(notify,4000);
  }
  function hostMutation(s, seat, action) {
    check(s.game,"Партия ещё не началась.");
    check(action && typeof action === "object", "Некорректный ход.");
    check(action.type!=="next" || seat===0,"Раздачу продолжает хозяин.");
    if (s.turnClock && Date.now()>=s.turnClock.deadline) {
      expireTurn(s,s.turnClock);
      throw new Error("Время хода истекло. За игрока сходил Новичок.");
    }
    TableNetGame.exec(s.game,seat,action);
    if (action.type==="slam" && s.turnClock && s.game.turn===s.turnClock.seat) {
      // Someone else has declared early. Do not restart the active player's timer.
      s.turnClock.revision=s.gameRevision+1;
    }
    commitMove(s,JokerGame.takeTimeline(s.game));
  }
  function moveSeat(s, member, target) {
    check(!s.game,"Партия уже началась.");
    check(Number.isInteger(target) && target>=1 && target<4,"Выберите свободное место.");
    const old=s.members.indexOf(member);
    if (target===old) return;
    check(!s.members[target],"Это место занято.");
    s.members[old]=null; s.members[target]=member;
    s.revision++;
    broadcast(s);
  }
  function releaseMember(s, member) {
    const seat=s.members.indexOf(member);
    if (seat<1) return;
    let frames=null;
    if (s.game) {
      TableNetGame.replaceWithBot(s.game,seat);
      frames=JokerGame.takeTimeline(s.game);
      s.gameRevision++;
      if (s.turnClock && !frames.length && s.game.turn===s.turnClock.seat) s.turnClock.revision=s.gameRevision;
    }
    s.clients.delete(member.id); s.members[seat]=null; s.revision++;
    broadcast(s,frames);
  }
  function refuse(client, message, expired=false) {
    try { write(client.conn,{kind:"denied",message,expired}); } catch {}
    client.denied=true;
    setTimeout(() => client.conn.close(),150);
  }
  function admit(s,client,member) {
    clearTimeout(client.deadline);
    client.member=member;
    const old=s.clients.get(member.id);
    s.clients.set(member.id,client);
    if (old && old!==client) {
      try { write(old.conn,{kind:"closed",message:"Ваше место открыто в другой вкладке."}); } catch {}
      setTimeout(()=>old.conn.close(),150);
    }
    write(client.conn,{kind:"welcome",id:member.id,token:member.token,proof:member.proof});
    s.revision++;
    broadcast(s,null,client);
  }
  function handleGuest(s,client,raw) {
    check(typeof raw==="string" && raw.length<=1500,"Слишком большое сообщение.");
    const now=Date.now();
    if (now-client.since>2000) {client.since=now;client.count=0;}
    check(++client.count<=20,"Слишком много сообщений.");
    const p=JSON.parse(raw);
    if (!client.member) {
      if (p.kind==="hello" && !client.challenge) {
        check(p.code===s.code && p.version===1,"Несовместимая версия комнаты.");
        client.timedTurns=p.timedTurns===true;
        client.frameDelta=p.frameDelta===1;
        if (p.id) {
          const member=s.members.find(m => m && m.id===p.id);
          if (!member) { refuse(client,"Ваше место в этой комнате больше не зарезервировано.",true); return; }
          client.challenge=member;
          write(client.conn,{kind:"challenge",proof:member.proof});return;
        }
        check(!s.game,"Партия уже началась.");
        const order=s.format==="pairs" ? [2,1,3] : [1,2,3];
        const seat=order.find(i=>!s.members[i]);
        check(seat!==undefined,"Все места за столом заняты.");
        const name=text(p.name,24,"Игрок");
        const member={id:secret(),token:secret(),proof:secret(),name,avatar:TableNetGame.avatarFor(p.avatar),lastSeq:0};
        s.members[seat]=member;
        admit(s,client,member);return;
      }
      if (p.kind==="resume" && client.challenge && s.members.includes(client.challenge) && p.token===client.challenge.token) {
        admit(s,client,client.challenge);return;
      }
      throw new Error("Не удалось подтвердить место.");
    }
    const member=client.member;
    check(s.clients.get(member.id)===client,"Это место открыто в другой вкладке.");
    if (p.kind==="reaction") {
      // Take the seat from the authenticated connection, never from a guest message.
      relayReaction(s,s.members.indexOf(member),p.id);
      return;
    }
    if (p.kind==="turn-presenting") {
      const clock=s.turnClock;
      if (clock && clock.hostPresented && !clock.started && clock.revision===p.rev &&
          clock.seat===s.members.indexOf(member) && Date.now()<clock.deadline) {
        clock.deadline=Math.min(clock.renderLimit,Date.now()+turnLength);
        syncTurnClock(s);
        persist(s);
      }
      return;
    }
    if (p.kind==="turn-ready") {
      startDecision(s,s.members.indexOf(member),p.rev);
      return;
    }
    check(p.kind==="request" && Number.isSafeInteger(p.id) && p.id>0,"Неверный запрос.");
    const revision=s.revision;
    let message="";
    try {
      check(p.id>member.lastSeq,"Этот запрос уже обработан.");
      member.lastSeq=p.id;
      if (p.op==="act") {
        check(p.rev===s.gameRevision,"Стол обновился. Выберите ход ещё раз.");
        hostMutation(s,s.members.indexOf(member),p.action);
      } else if (p.op==="seat") moveSeat(s,member,p.seat);
      else if (p.op==="leave") releaseMember(s,member);
      else throw new Error("Команда недоступна.");
    } catch (error) { message=error.message; }
    // A successful broadcast has already saved the sequence and the move.
    // Rejections and no-ops still need to record the consumed request ID.
    if (s.revision===revision || s.savedRevision!==s.revision) persist(s);
    write(client.conn,{kind:"ack",id:p.id,error:message});
    if (p.op==="leave" && !message) setTimeout(()=>client.conn.close(),150);
  }
  function watchGuest(s,conn,gen) {
    if (gen!==s.generation || conn.label!==label || s.links.size>=12) { conn.close();return; }
    const client={conn,since:Date.now(),count:0};
    s.links.set(conn,client);
    client.deadline=setTimeout(()=>conn.close(),12000);
    conn.on("data",raw=>{
      if (gen!==s.generation || client.denied) return;
      try { handleGuest(s,client,raw); }
      catch (error) { refuse(client,error instanceof SyntaxError ? "Некорректное сообщение." : error.message); }
    });
    function closed() {
      if (gen!==s.generation || !s.links.delete(conn)) return;
      clearTimeout(client.deadline);
      if (client.member && s.clients.get(client.member.id)===client) {
        s.clients.delete(client.member.id);
        s.revision++; broadcast(s);
      }
    }
    conn.on("close",closed);
    conn.on("error",()=>{conn.close();closed();});
  }
  function fromHost(s,p) {
    if (!p) return;
    if (p.kind==="denied" || p.kind==="closed") {
      finish(s,text(p.message,160,"Комната закрыта."),p.kind==="closed" || p.expired); return;
    }
    if (p.kind==="challenge") {
      check(s.credential && p.proof===s.credential.proof,"Не удалось подтвердить хозяина комнаты.");
      write(s.channel,{kind:"resume",token:s.credential.token}); return;
    }
    if (p.kind==="welcome") {
      for (const field of ["id","proof","token"]) {
        check(typeof p[field]==="string" && /^[0-9a-f]{32}$/.test(p[field]) &&
          (!s.credential || p[field]===s.credential[field]),"Не удалось подтвердить приглашение.");
      }
      s.credential={id:p.id,proof:p.proof,token:p.token};
      s.accepted=true;return;
    }
    check(s.accepted,"Хозяин не подтвердил место.");
    if (p.kind==="reaction") {
      if (p.seat!==0 && latest.view?.humanSeats.includes(p.seat) && reactionIds.includes(p.id)) showReaction(p.seat,p.id);
      return;
    }
    if (p.kind==="state") {receiveState(s,p);ready(s);return;}
    if (p.kind==="ack" && s.command?.id===p.id) {
      const command=s.command;s.command=null;
      clearTimeout(command.timer);
      const error=text(p.error,180);
      if (error) command.reject(new Error(error)); else command.resolve();
      emit({pending:false,error});return;
    }
  }
  function errorText(error) {
    if (error?.type==="peer-unavailable") return "Хозяин комнаты сейчас недоступен. Проверьте код и соединение.";
    if (error?.type==="unavailable-id") return "Адрес комнаты пока занят. Повторяем подключение.";
    if (["network","socket-error","socket-closed","server-error"].includes(error?.type)) return "Нет связи с сервером подключения PeerJS. Попробуйте другую сеть или создайте новый стол.";
    if (error?.type==="webrtc") return "Нет прямого соединения с ведущим. Создайте новый стол и пришлите новое приглашение.";
    if (error?.type==="browser-incompatible") return "Этот браузер не поддерживает прямое соединение. Откройте ссылку в Safari или Chrome.";
    return "Не удалось подключиться к столу. Проверьте приглашение и попробуйте ещё раз.";
  }
  function watchHost(s,conn,alive) {
    s.channel=conn;
    conn.on("open",()=>{if(alive())write(conn,{kind:"hello",version:1,timedTurns:true,frameDelta:1,code:s.code,name:s.name,avatar:s.avatar,id:s.credential?.id || ""});});
    conn.on("data",raw=>{
      if (!alive()) return;
      try {fromHost(s,readFromHost(s,raw));} catch(error){ failed(s,error.message); }
    });
    conn.on("close",()=>{if(alive())failed(s,"Потеряна связь с хозяином комнаты.");});
    conn.on("error",()=>{if(alive())failed(s,"Не удалось открыть соединение с хозяином.");});
  }
  async function connect(s) {
    const gen=++s.generation;
    s.accepted=false;
    s.presentedRevision=null;
    const alive=()=>active===s && gen===s.generation;
    s.deadline=setTimeout(()=>{if(alive())failed(s,"Не удалось подключиться к комнате за 18 секунд.");},timeout);
    try {
      // Old invitations keep their direct data channels. A new room uses
      // a single transport for every guest, including on mobile networks.
      if (s.code.length===9) {
        const relayFailure = error => {
          if (!alive()) return;
          if (error.status===409 && (s.host || error.message==="Ведущий закрыл стол.")) {
            finish(s,error.message,true);
          } else failed(s,error.message);
        };
        check(relayEndpoint,"Обновите страницу для подключения к этому столу.");
        const {makeRelay}=await import("./room-relay.mjs?v="+encodeURIComponent(assetVersion));
        if (!alive()) return;
        const relay=makeRelay({
          endpoint:relayEndpoint, code:s.code, host:s.host, label,
          token:s.host ? s.relayOwner : secret(), epoch:s.host ? secret() : undefined,
          awaitingGuest:()=>s.turnClock?.seat>0 && s.clients.has(s.members[s.turnClock.seat]?.id),
          onGuest:conn=>watchGuest(s,conn,gen),
          onHost:conn=>watchHost(s,conn,alive),
          onFailure:relayFailure
        });
        s.peer=relay;
        try { await relay.open(); } catch(error) { relayFailure(error); return; }
        if (!alive()) return;
        if (s.host) { s.revision++; broadcast(s,s.game ? [] : null); ready(s); }
        return;
      }
      const Peer=await loadPeer();
      if (!alive()) return;
      check(navigator.onLine!==false,"Для сетевого стола нужен интернет.");
      const peer=new Peer(s.host ? label+"-"+s.code : label+"-guest-"+secret(),{
        secure:true,debug:0,config:{iceServers:[{urls:"stun:stun.l.google.com:19302"},{urls:"stun:stun.cloudflare.com:3478"}]}
      });
      s.peer=peer;
      let registered=false, signalFailures=0;
      const keepTable=()=>registered && !peer.destroyed && (s.host || (s.accepted && s.channel?.open));
      function reconnectSignaling() {
        if (!alive() || s.signalRetry!=null) return;
        const delay=Math.min(12000,800 * 2 ** Math.min(signalFailures++,4));
        s.signalRetry=setTimeout(()=>{
          s.signalRetry=null;
          if (!alive() || peer.open) return;
          try { if (peer.disconnected) peer.reconnect(); }
          catch { reconnectSignaling();return; }
          // A stalled handshake can be restarted without discarding live data channels.
          if (!peer.open && s.signalRetry==null) s.signalRetry=setTimeout(()=>{
            s.signalRetry=null;
            if (!alive() || peer.open) return;
            if (!peer.disconnected) peer.disconnect();
            reconnectSignaling();
          },timeout);
        },delay);
      }
      peer.on("connection",conn=>{
        if (!alive() || !s.host) {conn.close();return;}
        watchGuest(s,conn,gen);
      });
      peer.on("open",()=>{
        if (!alive()) return;
        clearTimeout(s.signalRetry); s.signalRetry=null; signalFailures=0;
        if (registered) return;
        registered=true;
        try {
          if (s.host) {s.revision++;broadcast(s,s.game ? [] : null);ready(s);return;}
          const conn=peer.connect(label+"-"+s.code,{reliable:true,serialization:"json",label});
          watchHost(s,conn,alive);
        } catch(error) {if(alive())failed(s,error.message);}
      });
      peer.on("error",error=>{
        if (!alive()) return;
        if (keepTable() && ["network","socket-error","socket-closed","server-error","unavailable-id"].includes(error.type)) {
          reconnectSignaling();return;
        }
        // A single guest's failed ICE transport must not tear down other seats.
        if (s.host && s.established && ["webrtc","peer-unavailable"].includes(error.type)) return;
        failed(s,errorText(error));
      });
      peer.on("disconnected",()=>{
        if (!alive()) return;
        if (keepTable()) reconnectSignaling();
        else failed(s,"Нет связи с сервером подключения.");
      });
      peer.on("close",()=>{if(alive())failed(s,"Сетевое соединение закрыто.");});
    } catch(error) { if(alive())failed(s,error.message); }
  }
  async function begin(s) {
    check(!active,"Сначала выйдите из текущей комнаты.");
    active=s; s.opening=gate();
    const promise=s.opening.promise;
    emit({room:null,view:null,status:"connecting",pending:true,error:""});
    connect(s);return promise;
  }
  async function create({name,avatar,roomName,format="solo",penalty=500,difficulty="amateur",deckId="default"}={}) {
    name=text(name,24,"Игрок");
    check(["solo","pairs"].includes(format) && JokerGame.penalties.includes(penalty) && JokerGame.deckIds.includes(deckId),"Некорректные настройки стола.");
    check(JokerGame.difficulties.includes(difficulty),"Выберите уровень ботов.");
    const code=(relayEndpoint ? "L" : "")+randomCode();
    const s=makeSession({host:true,code,name,avatar,roomName:text(roomName,40,"Стол "+name),format,penalty,difficulty,deckId,seat:0});
    if (relayEndpoint) s.relayOwner=secret();
    s.members[0]={name,avatar:s.avatar};
    return begin(s);
  }
  async function join({code,name,avatar}={}) {
    return begin(makeSession({host:false,code:codeFrom(code),name:text(name,24,"Игрок"),avatar}));
  }
  async function resume() {
    if (active) {
      if (latest.status==="ready") return latest.room;
      if (active.opening) return active.opening.promise;
      const s=active;
      s.opening=gate();
      const promise=s.opening.promise;
      if (!s.peer && !s.deadline) {
        clearTimeout(s.retry);
        connect(s);
      }
      return promise;
    }
    const r=read();check(r?.v===1,"Нет сохранённого сетевого стола.");
    const s=makeSession({...r,code:codeFrom(r.code),restoring:true});
    s.deckId=JokerGame.normalizeDeck(s.deckId);
    if (s.host && r.state) {
      s.game=JokerGame.restore(r.state);
      TableNetGame.setAvatars(s.game,s.members.map(m=>m?.avatar));
    }
    return begin(s);
  }
  async function request(s,op,extra) {
    check(latest.status==="ready" && s.channel?.open,"Соединение с хозяином ещё не готово.");
    check(!s.command,"Дождитесь ответа на предыдущий ход.");
    const command=gate();command.id=++s.sequence;s.command=command;
    persist(s);
    command.timer=setTimeout(()=>{if(active===s && s.command===command)failed(s,"Хозяин не подтвердил ход. Восстанавливаем стол.");},timeout);
    emit({pending:true,error:""});
    try {write(s.channel,{kind:"request",id:command.id,op,rev:latest.room.gameRevision,...extra});}
    catch {failed(s,"Не удалось отправить ход.");}
    return command.promise;
  }
  async function start() {
    const s=active;
    check(s?.host && latest.status==="ready" && !s.game,"Начать партию может хозяин в комнате ожидания.");
    check(s.clients.size>=1,"Дождитесь хотя бы одного друга.");
    const members=s.members.map((m,i)=>i===0 || (m && s.clients.has(m.id)) ? m : null);
    beginMatch(s,members);
  }
  async function rematch(revision=latest.room?.gameRevision) {
    const s=active;
    check(s?.host && !s.leaving && latest.status==="ready","Новую партию запускает ведущий.");
    check(s.game?.phase==="end" && revision===s.gameRevision,"Дождитесь завершения партии.");
    check(s.clients.size>=1,"Дождитесь возвращения хотя бы одного друга.");
    // Keep the same channels, seat credentials and monotonic request numbers.
    // A voluntary leave already cleared the seat. A lost connection did not.
    beginMatch(s,s.members);
  }
  function beginMatch(s,members) {
    const avatars=members.map(m=>m?.avatar);
    const game=TableNetGame.create({format:s.format,penalty:s.penalty,difficulty:s.difficulty,deckId:s.deckId,seats:members.map(m=>m?.name || null),avatars});
    // JokerGame already captured the ace draw before the room attached its portraits.
    const frames=JokerGame.takeTimeline(game);
    for (const frame of frames) TableNetGame.setAvatars(frame.state,avatars);
    s.previousSheet=s.game ? TableNetGame.scoreSummary(s.game) : null;
    s.matchNumber++;
    s.members=members;
    s.game=game;
    commitMove(s,frames);
  }
  async function act(action, revision=latest.room?.gameRevision) {
    const s=active;check(s && latest.status==="ready","Сначала подключитесь к комнате.");
    check(revision===latest.room.gameRevision,"Стол обновился. Выберите ход ещё раз.");
    if (s.host) return hostMutation(s,0,action);
    return request(s,"act",{action,rev:revision});
  }
  async function setSeat(seat) {
    const s=active;check(s && !s.host,"Хозяин занимает первое место.");
    return request(s,"seat",{seat});
  }
  async function releaseOffline(seat) {
    const s=active;
    check(s?.host && latest.status==="ready","Управлять местами может только хозяин.");
    check(Number.isInteger(seat) && seat>0 && seat<4,"Выберите место гостя.");
    const member=s.members[seat];
    check(member && !s.clients.has(member.id),"Это место пустует или игрок уже вернулся.");
    releaseMember(s,member);
  }
  async function leave() {
    const s=active;
    if (!s) { try {sessionStorage.removeItem(storageKey);} catch {} emit({room:null,view:null,status:"idle",pending:false,error:""}); return; }
    if (s.host) {
      s.leaving=true;
      clearTimeout(s.dealTimer);
      for (const client of s.clients.values()) {
        try {write(client.conn,{kind:"closed",message:"Хозяин закрыл комнату."});} catch {}
      }
      if (s.clients.size) {
        if (s.peer?.flush) await s.peer.flush();
        else await new Promise(resolve=>setTimeout(resolve,120));
      }
      await s.peer?.closeRoom?.();
    } else if (s.channel?.open && s.accepted) {
      let limit;
      const notify=async()=>{
        if (s.command) {try {await s.command.promise;} catch {}}
        if (active===s && s.channel?.open) await request(s,"leave",{});
      };
      try {await Promise.race([notify(),new Promise(resolve=>{limit=setTimeout(resolve,1500);})]);} catch {}
      finally {clearTimeout(limit);}
    }
    finish(s,"",true);
  }
  window.addEventListener("online",()=>{
    const s=active;
    if (s && !s.leaving && latest.status==="reconnecting" && !s.peer && !s.deadline) {
      clearTimeout(s.retry);
      connect(s);
    }
  });
  window.addEventListener("pagehide",()=>{
    if (!active) return;
    persist(active);
    rejectCommand(active,"Вкладка была закрыта до подтверждения хода.");
    shutdown(active);
  });
  window.addEventListener("pageshow",event=>{
    if (event.persisted && active && !active.peer) finish(active,"",false);
  });
  return Object.freeze({on,create,join,setSeat,start,rematch,act,presentingTurn,presentTurn,resume,leave,releaseOffline,saved,
    react,onReaction,reactionDelay,reactionIds,turnLength});
})();
