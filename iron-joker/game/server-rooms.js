// One authoritative live table per invitation. Existing invitations retain their seats.
// Only a per-room bearer secret is persisted. The deck and the game clock
// belong to the server even when this tab was the one that created the room.
window.TableRooms = ((legacy) => {
  "use strict";
  const script = document.querySelector('script[data-relay][src*="rooms.js"]');
  const relay = script?.dataset.relay;
  const endpoint = relay === "same-origin" ? location.origin : relay;
  // The host chooses a code exactly once. Never get the service origin from
  // a link, move a seat to a different database, or send account credentials.
  const tables = script?.dataset.tables;
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const pattern = /^(?!JNETSTATS$)[JSR][ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;
  const wireCode = code => code[0] === "R" ? "S" + code.slice(1) : code;
  const prefix = "iron-joker.server-seat.v1.";
  const ttl = 86400000;
  // Leave 800 ms for jitter before the server's 4 s replay window closes.
  const reactionSyncMs = 3200;
  // An upgrade can take several seconds on a mobile link. The game keeps
  // polling HTTPS every 880 ms during play, independently of this deadline.
  const upgradeDeadline = 10000;
  const listeners = new Set(), reactions = new Set(), reactionErrors = new Set();
  const idle = {room:null, view:null, status:"idle", pending:false, pausedService:false, error:"", previousSheet:null};
  let latest = idle, active = null, oldActive = false;

  function notify(set, value) {
    for (const listener of set) {
      try { listener(value); } catch (error) { console.error(error); }
    }
  }
  function emit(change, events = []) {
    latest = {...latest, ...change};
    notify(listeners, {...latest, events});
  }
  function on(listener) {
    listeners.add(listener);
    listener({...latest, events:[]});
    return () => listeners.delete(listener);
  }
  function onReaction(listener) {
    reactions.add(listener);
    return () => reactions.delete(listener);
  }
  function onReactionError(listener) {
    reactionErrors.add(listener);
    return () => reactionErrors.delete(listener);
  }
  legacy.on(({events, ...change}) => {
    if (active) return;
    oldActive = !!change.room || ["connecting","reconnecting"].includes(change.status);
    emit(change, events);
  });
  legacy.onReaction(event => { if (!active) notify(reactions, event); });

  // Never send a credential to an origin from an invitation.
  function codeFrom(value) {
    const raw = String(value || "").trim();
    if (!raw.includes("?")) return raw.toUpperCase();
    try { return (new URL(raw, location.href).searchParams.get("room") || "").trim().toUpperCase(); }
    catch { return ""; }
  }
  function address(code) {
    if (!pattern.test(code)) throw new Error("Проверьте код стола.");
    const origin = code[0] === "S" ? endpoint : tables;
    if (!origin) throw new Error("Не задан сервер игры. Обновите страницу.");
    return new URL("/api/table/" + wireCode(code), origin);
  }
  function invite(code) {
    const link = new URL(script?.dataset.invite || "https://valdrmarr.github.io/iron-joker/game/");
    link.search = ""; link.hash = "";
    link.searchParams.set("room", code);
    link.searchParams.set("v", "0.7.9");
    return link.href;
  }
  function random(bytes) {
    return crypto.getRandomValues(new Uint8Array(bytes));
  }
  function hex(bytes) {
    return Array.from(random(bytes), value => value.toString(16).padStart(2, "0")).join("");
  }

  // One record per code so re-opening an older invitation restores its seat
  // too. Do not retain snapshots or put any private data into the URL.
  function readSeat(code) {
    if (!pattern.test(code)) return null;
    try {
      const key = prefix + code;
      const record = JSON.parse(ClubStore.getItem(key));
      if (!record) return null;
      if (record.code !== code || !/^[0-9a-f]{64}$/.test(record.token) ||
          !Number.isFinite(record.seen) || Date.now() - record.seen >= ttl) {
        ClubStore.removeItem(key);
        return null;
      }
      return record;
    } catch { return null; }
  }
  function listSeats() {
    const codes = [];
    try {
      const keys = ClubStore.keys?.() ?? Array.from(ClubStore, (_,i) => ClubStore.key(i));
      for (const key of keys) {
        if (key?.startsWith(prefix)) codes.push(key.slice(prefix.length));
      }
    } catch {}
    return codes.map(readSeat).filter(Boolean).sort((a,b) => b.seen - a.seen);
  }
  function forget(s) {
    try {
      const saved=s.token && readSeat(s.code);
      if(saved && saved.token===s.token){
        if(isId(saved.binding))ClubStore.removeItem(pendingPrefix+saved.binding);
        ClubStore.removeItem(prefix + s.code);
        window.ClubAccount?.saveGame?.();
      }
    } catch {}
  }
  function remember(s, room, current=latest.view) {
    const started=!!room?.started, ended=started && current?.phase==="end";
    const stamp=room ? [started,ended,room.matchNumber].join("/") : "";
    if (!s.token || active !== s || (room && s.stamp===stamp && Date.now() - s.savedAt < 30000)) return;
    const {code, token} = s;
    const record = {code, token, confirmed:!!room, seen:Date.now(), host:room?.host ?? s.host, name:room?.name || "Стол " + code, started, ended};
    if(s.binding)record.binding=s.binding;
    if (!room && s.reservation) record.reservation=s.reservation;
    try {
      ClubStore.setItem(prefix + code, JSON.stringify(record));
      if (readSeat(code)?.token !== token) throw new Error();
      if (room) {s.stamp=stamp;s.savedAt = record.seen;window.ClubAccount?.saveGame?.()}
      for (const other of listSeats().filter(item => item.code !== code).slice(11)) forget(other);
      s.storageError = "";
    } catch {
      if (!room) throw new Error("Браузер запрещает сохранять место. Разрешите хранение данных сайта или откройте ссылку в обычной вкладке.");
      s.storageError = "Не удалось сохранить место. Не закрывайте вкладку. Проверьте доступ к данным сайта.";
    }
  }
  function saved(value) {
    const code = codeFrom(value);
    if (value && !code) return null;
    const available=code ? [] : listSeats().filter(r=>!r.ended);
    const seat = code ? readSeat(code) : available.find(r=>r.started) || available[0];
    if (seat) return {code:seat.code, host:seat.host, name:seat.name, server:true};
    const old = legacy.saved();
    return !code || old?.code === code ? old : null;
  }

  // Keep at most one short-lived move per local seat outside account sync.
  // Never write a credential, hand, room code or arbitrary action fields here.
  // A new document must resume the saved seat and see a full current turn.
  const pendingPrefix="iron-joker.pending-play.v1.";
  const isId=value=>typeof value==="string" && /^[0-9a-f]{32}$/.test(value);
  function pending(s) {
    if(!s.binding)return null;
    const key=pendingPrefix+s.binding;
    try {
      const row=JSON.parse(ClubStore.getItem(key));
      if(!row)return null;
      const age=Date.now()-row.at;
      if(isId(row.rid) && Number.isSafeInteger(row.at) && age>=0 && age<15000)return row;
      ClubStore.removeItem(key);
    } catch {}
    return null;
  }
  function discard(s,rid) {
    if(!rid || !s.binding)return;
    if(s.intentId===rid){clearTimeout(s.intentTimer);s.intentId=null;}
    try {
      if(pending(s)?.rid===rid)ClubStore.removeItem(pendingPrefix+s.binding);
    }catch{}
  }
  function legalAction(a,view) {
    if(view?.turn!==0 || !a || typeof JokerGame==="undefined")return;
    if(a.type==="bid" && view.phase==="bid" && JokerGame.legalBids(view).includes(a.amount))
      return {type:"bid",amount:a.amount};
    if(a.type==="trump" && view.phase==="trump" && [null,0,1,2,3].includes(a.suit))
      return {type:"trump",suit:a.suit};
    if(a.type!=="play" || view.phase!=="play")return;
    const card=JokerGame.legalCards(view).find(c=>c.id===a.cardId);
    if(!card)return;
    const action={type:"play",cardId:card.id};
    if(card.suit!==-1)return a.mode==null && a.suit==null ? action : null;
    if(!["high","low"].includes(a.mode))return;
    action.mode=a.mode;
    if(!view.trick.length){
      if(![0,1,2,3].includes(a.suit))return;
      action.suit=a.suit;
    }else if(a.suit!=null)return;
    return action;
  }
  function currentTurn(room,p) {
    const clock=room?.turnClock;
    return room?.started && !room.spectator && !room.paused && room.seat===p.seat &&
      room.matchNumber===p.match && room.gameRevision===p.revision &&
      clock?.revision===p.revision && clock.seat===p.seat && clock.until>Date.now();
  }
  function cachePlay(s,data,seat) {
    if(!s.binding || data.op!=="act")return;
    try {
      const {rid,match,revision}=data;
      const item={rid,match,revision,seat,at:Date.now(),action:legalAction(data.action,latest.view)};
      if(!item.action || !currentTurn(latest.room,item))return;
      const saved=readSeat(s.code);
      if(saved?.token!==s.token || saved.binding!==s.binding)return;
      ClubStore.setItem(pendingPrefix+s.binding,JSON.stringify(item));
      s.intentId=rid;
      s.intentTimer=setTimeout(()=>discard(s,rid),15000);
    } catch {} // No disk space must never block the actual move.
  }
  function restorePlay(s) {
    const item=pending(s);
    if(!item || s.resumeRid!==item.rid)return;
    try {
      const action=legalAction(item.action,latest.view);
      if(action && currentTurn(latest.room,item)) {
        const data=request(s,"act",{action,revision:item.revision});
        data.rid=item.rid;
        s.held={data,seat:item.seat,restored:true,resolve(){},reject(error){emit({error:error.message});}};
        s.recovery={until:0};
        s.needFull=true;
        incident(s,"restart");
        return;
      }
    } catch {}
    discard(s,item.rid);
  }
  function stillValid(s,held,packet) {
    if(!held.restored)return true;
    try {
      const item=pending(s), room=packet.room, clock=room.turnClock;
      if(item?.rid!==held.data.rid || item.seat!==held.seat || item.match!==held.data.match ||
          item.revision!==held.data.revision || !Number.isSafeInteger(packet.now) ||
          !clock || clock.until<=packet.now || clock.seat!==held.seat ||
          clock.revision!==held.data.revision || room.paused || !room.started)return false;
      const saved=readSeat(s.code);
      return saved?.binding===s.binding && saved.token===s.token && !!legalAction(held.data.action,packet.view);
    }catch{return false;}
  }

  function incident(s,kind) {
    if(s.code[0]!=="J" || !latest.room || active!==s)return;
    const health=window.IJNetHealth;
    if(!health)return;
    if(!s.event)s.event=health.start(kind,s.timing?.median,!!s.token && !latest.room.spectator);
    else if(kind!==s.event.kind && s.lastProblem!==kind)health.update(s.event,{last:kind});
    s.lastProblem=kind;
  }
  function issue(s,e) {
    if(e.cancelled)return;
    incident(s,navigator.onLine===false?"offline":e.pausedService?"pause":e.status===429?"busy":
      e.status>=500?"server":e.full || e.status===409?"snapshot":"http");
  }
  function recovered(s,packet,move) {
    if(!s.event || active!==s || latest.status!=="ready" || s.paused || s.recovery)return;
    const path=wsMeasurements.has(packet)?"ws":window.ClubTransport?.routeOf?.(packet)||"unknown";
    window.IJNetHealth?.update(s.event,{state:"ok",ms:Date.now()-s.event.at,path,move});
    s.event=s.lastProblem=null;
  }

  function networkError() {
    return Object.assign(new Error("Сервер стола не ответил. Попробуйте подключиться ещё раз."), {network:true});
  }
  function serverError(packet, status) {
    const pausedService=status===503 && packet?.pausedService===true;
    return Object.assign(new Error(packet?.error || "Сервер игры временно недоступен."),
      {status, confirmed:!!packet?.error, pausedService, retryAfterMs:packet?.retryAfterMs});
  }
  // Cross-origin tables can accept a UTF-8 JSON string without preflight.
  // Keep the negotiated transport separate from earlier protocol versions.
  const jsonType = "application/json";
  const simpleType = "text/plain;charset=UTF-8";
  const formats = {J:simpleType, S:endpoint === location.origin ? jsonType : simpleType, R:jsonType};
  const contentType = code => formats[code[0]];
  async function exchange(code, payload, type, timeout) {
    const url = address(code);
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, {
        method:"POST", headers:{"Content-Type":type}, body:JSON.stringify(payload),
        signal:controller.signal, credentials:"omit", mode:"cors", cache:"no-store", redirect:"error", referrerPolicy:"strict-origin"
      });
      const packet = await response.json().catch(() => null);
      if (!packet || typeof packet!=="object" || (packet.rid && packet.rid !== payload.rid)) throw networkError();
      if (!response.ok || packet?.error) throw serverError(packet, packet?.status || response.status);
      if (packet.rid !== payload.rid) throw networkError();
      if (code[0] === "R" && packet.room?.code === wireCode(code)) packet.room.code = code;
      return packet;
    } catch (error) {
      throw error.status ? error : networkError();
    } finally { clearTimeout(deadline); }
  }
  async function post(code, payload, options={}) {
    if (code[0]==="J" && window.ClubTransport) return window.ClubTransport.post(code,payload,options);
    const first = contentType(code);
    // Admission on both servers is idempotent with the same token and rid.
    // Automatic HTTP retries are limited to admission and public status.
    const safe = ["inspect","watch","join","resume","create"].includes(payload.op);
    try {
      return await exchange(code, payload, first, payload.op==="inspect" ? 3800 : 7500);
    } catch (error) {
      if (!safe || error.pausedService || navigator.onLine === false || (!error.network && ![415,502,503,504].includes(error.status))) throw error;
      const alternate = code[0] === "J" || (code[0] === "S" && endpoint !== location.origin);
      const next = alternate ? (first===simpleType ? jsonType : simpleType) : first;
      const result = await exchange(code,payload,next,payload.op==="inspect" ? 4000 : 7500);
      if (alternate) formats[code[0]] = next;
      return result;
    }
  }
  async function inspect(value) {
    const code=codeFrom(value);
    return post(code, {op:"inspect", rid:hex(16), ...(code[0]==="J"?{wire:2}:{})});
  }
  function request(s, op, extra, full = false) {
    const data = {...extra, op, rid:hex(16)};
    if (s.code[0]==="J") {
      data.wire=2;
      if (full && op==="sync") data.full=1;
    }
    if (s.token) {
      data.token = s.token;
      data.tab = s.tab;
      data.live = 1;
      if (s.code[0]==="J") {
        data.seq=++s.seq;
        if (["create","join","resume","start","rematch"].includes(op)) data.fastAce=1;
      }
    }
    if (latest.room && !full) {
      data.known = latest.room.revision;
      data.history = latest.view?.history.length || 0;
      data.match = latest.room.matchNumber;
    }
    return data;
  }

  function receiveReaction(s,signal) {
    if (!signal || typeof signal!=="object" || active!==s || s.paused || !latest.room?.reactions) return;
    const {seq,seat,id,at,match,eventId}=signal;
    if (!s.token || latest.status!=="ready" || !Number.isInteger(seat) || seat<1 || seat>3 || !legacy.reactionIds.includes(id)) return;
    if (s.code[0]==="J") {
      // Hidden clients cannot paint. Let the next sync replay still-live events.
      if (document.hidden || s.background) return;
      // The server clock can differ from the phone's clock. A corrupt future
      // timestamp must never advance a seat's cursor past all later events.
      if (!Number.isSafeInteger(match) || match!==latest.room.matchNumber ||
          !Number.isSafeInteger(at) || at<=s.reactionAt[seat] ||
          at>Date.now()-(s.clockSkew||0)+30000) return;
      // Keep at as the order check and for pre-eventId servers. A stable ID
      // also catches a replay with a different timestamp across WS and HTTPS.
      if (eventId!==undefined) {
        if (typeof eventId!=="string" || !/^[0-9a-f]{32}$/.test(eventId)) return;
        const key=seat+":"+eventId, seen=s.reactionEvents;
        if (seen.has(key)) return;
        // A recovered pair must be shown separately. Mark the second seen
        // only when displayed, so interruption cannot swallow its replay.
        const delay=s.reactionUntil[seat]-ticks();
        if (delay>0) {
          const scope=s.reactionAt, epoch=s.epoch;
          setTimeout(()=>{
            if (s.epoch===epoch && s.reactionAt===scope) receiveReaction(s,signal);
          },Math.ceil(delay));
          return;
        }
        if (seen.size>=32) seen.delete(seen.values().next().value);
        seen.add(key);
        s.reactionUntil[seat]=ticks()+1200;
      }
      s.reactionAt[seat]=at;
    } else {
      if (!(seq > (s.lastReaction || 0))) return;
      s.lastReaction = seq;
    }
    notify(reactions,{seat,id});
  }
  function receiveReactions(s,packet) {
    if (!Array.isArray(packet.reactions)) return;
    for (const signal of packet.reactions) receiveReaction(s,signal);
  }
  // An overlapping poll can still carry a unique event. Never restore its
  // room, cursor or presence data after a newer sync has taken ownership.
  function receiveLateReactions(s,packet) {
    const room=latest.room;
    if (s.code[0]!=="J" || !room?.started) return;
    if (!packet.unchanged && (packet.room?.code!==room.code || packet.room.seat!==room.seat ||
        packet.room.matchNumber!==room.matchNumber || packet.room.spectator)) return;
    receiveReactions(s,packet);
  }
  // Wire 2 is scoped to a single, already private packet. Animation rows start
  // from this packet's final view, never a previous response or another seat.
  // Validate all rows before publishing anything, including history cursors.
  function unpackTableEvents(packet) {
    const valid = ok => {
      if (!ok) throw Object.assign(new Error("Восстанавливаем состояние стола."),{full:true});
    };
    const record = x => x!==null && typeof x==="object" && !Array.isArray(x);
    const bounded = (n,max) => Number.isInteger(n) && n>=0 && n<=max;
    const field = k => typeof k==="string" && /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(k) &&
      k!=="constructor" && k!=="prototype";
    const list = (x,n) => Array.isArray(x) && x.length<=n;
    const objectKeys = x => {
      valid(record(x));
      const keys=Object.keys(x);
      valid(keys.length<=64);
      return keys;
    };
    // Bound both patch work and fully materialized frames. Copying each state
    // also preserves the original client's per-animation object ownership.
    let budget=65536;
    function copy(x,depth=0) {
      valid(--budget>=0 && depth<=10);
      if (x===null || typeof x==="boolean" || Number.isSafeInteger(x)) return x;
      if (typeof x==="string") { valid(x.length<=256); return x; }
      if (Array.isArray(x)) {
        valid(x.length<=64);
        return x.map(v=>copy(v,depth+1));
      }
      const out={};
      for (const k of objectKeys(x)) {
        valid(field(k));
        out[k]=copy(x[k],depth+1);
      }
      return out;
    }
    function patch(base,d,depth=0) {
      valid(--budget>=0 && depth<=10);
      if (d===null) return base;
      valid(Array.isArray(d) && (d.length===2 || d.length===3));
      if (d[0]===0) {
        valid(d.length===2);
        return d[1]; // Checked by copy() before becoming the next base.
      }
      const array=Array.isArray(base);
      valid(d[0]===1 && (array || record(base)));
      const keys=objectKeys(d[1]);
      const out=array?base.slice():{...base};
      if (d.length===3) {
        if (array) {
          valid(bounded(d[2],64));
          out.length=d[2];
        } else {
          valid(list(d[2],64));
          for (const k of d[2]) {
            valid(field(k) && Object.hasOwn(out,k) && !Object.hasOwn(d[1],k));
            delete out[k];
          }
        }
      }
      for (const k of keys) {
        if (array) valid(/^(0|[1-9][0-9]?)$/.test(k) && +k<out.length);
        else valid(field(k));
        const edit=d[1][k];
        valid(Object.hasOwn(base,k) || (Array.isArray(edit) && edit[0]===0));
        out[k]=patch(Object.hasOwn(base,k)?base[k]:undefined,edit,depth+1);
      }
      if (array) for (let i=0;i<out.length;i++) valid(Object.hasOwn(out,i));
      return out;
    }
    const card = c => record(c) && typeof c.id==="string" && /^[0-3]-(?:[6-9]|1[0-4])$/.test(c.id) &&
      Number.isInteger(c.suit) && c.suit>=-1 && c.suit<=3 && bounded(c.rank,15) && c.rank>=6;
    const phases=["lottery","dealing","reveal","trump","bid","play","trick","round","end"];
    function checkFrame(x) {
      valid(record(x) && !Object.hasOwn(x,"history") && !Object.hasOwn(x,"roundTricks") &&
        x.online===true && phases.includes(x.phase) && bounded(x.round,19) && list(x.players,4) &&
        x.players.length===4 && list(x.remaining,36) && x.remaining.every(c=>c===null) &&
        list(x.trick,4) && x.trick.every(t=>record(t) && bounded(t.seat,3) && card(t.card)) &&
        list(x.lottery,36) && x.lottery.every(t=>record(t) && (t.seat===null || bounded(t.seat,3)) && card(t.card)));
      for (const [i,p] of x.players.entries()) {
        valid(record(p) && typeof p.name==="string" && list(p.hand,9) &&
          p.hand.every(c=>i===0?card(c):c===null));
      }
    }
    valid(packet.wire===2 && record(packet.view) && list(packet.view.history,20) &&
      list(packet.view.roundTricks,9) && bounded(packet.historyFrom,20) &&
      packet.historyFrom+packet.view.history.length<=20 && list(packet.events,64) && packet.events.length>0);
    const {history,roundTricks,...view}=packet.view;
    let base=copy(view);
    checkFrame(base);
    const fields=["type","seat","suit","card","bid","automatic","historyLength","trickCount"];
    const types=["lottery","deal","trump","bid","play","trick","sweep","score"];
    return packet.events.map(row=>{
      valid(Array.isArray(row) && row.length===2);
      const meta=copy(row[0]);
      valid(objectKeys(meta).every(k=>fields.includes(k)) && types.includes(meta.type) &&
        bounded(meta.historyLength,packet.historyFrom+history.length) && bounded(meta.trickCount,9) &&
        (meta.seat==null || bounded(meta.seat,3)) && (meta.suit==null || bounded(meta.suit,3)) &&
        (meta.bid===undefined || bounded(meta.bid,9)) && (meta.automatic===undefined || meta.automatic===true) &&
        (meta.card==null || card(meta.card)));
      if (["deal","bid","play","trick","sweep"].includes(meta.type)) valid(bounded(meta.seat,3));
      if (meta.type==="deal") valid(meta.seat===0?card(meta.card):meta.card===null);
      if (meta.type==="play" || meta.type==="lottery") valid(card(meta.card));
      if (meta.type==="bid") valid(bounded(meta.bid,9));
      if (meta.type==="trump") valid(meta.suit===null || bounded(meta.suit,3));
      const state=copy(patch(base,row[1]));
      checkFrame(state);
      base=state;
      return {...meta,state};
    });
  }
  function receive(s, packet) {
    if (active !== s) return;
    const sample=wsMeasurements.get(packet);
    const previous = latest.room;
    if (s.code[0]==="J" && (Object.hasOwn(packet,"wire") || Array.isArray(packet.events?.[0]))) {
      if (!s.token || packet.room?.code!==s.code || packet.room?.spectator || packet.unchanged)
        throw Object.assign(networkError(),{full:true});
      packet={...packet,events:unpackTableEvents(packet)};
    }
    if (packet.unchanged) {
      if (!previous) throw networkError();
      if (packet.unchanged===true) measure(s,sample);
      remember(s, previous);
      const changed = packet.seats?.some((seat,i) => seat?.online !== previous.seats[i]?.online);
      if (changed || latest.status !== "ready" || latest.error !== s.storageError) {
        emit({room:changed ? {...previous, seats:packet.seats} : previous, status:"ready", error:s.storageError});
      }
      receiveReactions(s,packet);
      return;
    }
    const {room} = packet;
    if (!room || room.code !== s.code || !!room.spectator !== !s.token ||
        !Number.isSafeInteger(room.revision) || !Number.isSafeInteger(room.gameRevision) ||
        !Array.isArray(room.seats) || (room.started && !packet.view)) throw networkError();
    if (s.code[0]==="J") {
      if (!Number.isSafeInteger(room.matchNumber) || room.matchNumber<0) throw networkError();
      if (previous && (room.matchNumber<previous.matchNumber ||
          (room.revision===previous.revision && room.matchNumber!==previous.matchNumber))) return;
    }
    if (previous && room.revision < previous.revision) {
      receiveLateReactions(s,packet);
      return;
    }
    const newMatch = previous?.matchNumber !== room.matchNumber;
    const changed = newMatch || previous?.gameRevision !== room.gameRevision || previous?.seat !== room.seat;
    const view = changed ? packet.view : latest.view;
    if (changed && packet.historyFrom) {
      // A missed frame or a new connection can invalidate the server's
      // history cursor. Ask for a full snapshot instead of mixing matches.
      if (newMatch || !latest.view || packet.historyFrom > latest.view.history.length ||
          packet.historyFrom < 0 || !Number.isInteger(packet.historyFrom)) {
        throw Object.assign(new Error("Восстанавливаем лист счёта."), {full:true});
      }
      view.history = latest.view.history.slice(0, packet.historyFrom).concat(view.history);
    }
    const events = changed && previous && s.token ? (packet.events || []) : [];
    for (const event of events) {
      const frame = event.state;
      if (!frame) continue;
      frame.history = view.history.slice(0, event.historyLength);
      const tricks = frame.round === view.round ? view.roundTricks : view.history.find(row => row.round === frame.round)?.tricks;
      frame.roundTricks = (tricks || []).slice(0, event.trickCount);
      delete event.historyLength;
      delete event.trickCount;
    }
    measure(s,sample);
    const skew = Number.isFinite(packet.now) ? Date.now() - packet.now : 0;
    if (Number.isSafeInteger(packet.now) && packet.now>0 && packet.now<=8640000000000000) s.clockSkew=skew;
    if (room.nextDealAt != null) room.nextDealAt += skew;
    if (room.turnClock?.until != null) {
      // Only adjust the displayed clock. An asymmetric route has no exact
      // one-way measurement. Never charge WS timeout time to an HTTP reply.
      const r=sample && sample.socket===s.ws && link(s);
      const correction=r && r.rows.length>=3 && Number.isSafeInteger(packet.now) && packet.now>0 ?
        Math.min(500,Math.round(Math.min(r.median,sample?.ms??Infinity)/2)) : 0;
      room.turnClock.until += skew-correction;
    }
    room.inviteLink = invite(s.code);
    room.server = true;
    remember(s, room, view);
    const previousSheet = packet.previousSheet || (newMatch ? null : latest.previousSheet);
    // Array identity also scopes in-flight requests to one match and seat.
    if (newMatch || previous?.seat!==room.seat) {
      s.reactionAt=[0,0,0,0];
      s.reactionEvents=new Set();
      s.reactionUntil=[0,0,0,0];
      if (s.code[0]==="J") s.reactionAfter=0;
      if (s.code[0]==="J" && room.reactions) s.pulseAt=Math.min(s.pulseAt,Date.now()+reactionSyncMs);
    }
    emit({room, view, previousSheet, status:"ready", pausedService:false, error:s.storageError}, events);
    receiveReactions(s,packet);
  }

  // Measure only correlated replies that the room actually accepts. A fallback
  // HTTP request can carry the same rid, so keep the timing on the WS packet.
  const wsMeasurements=new WeakMap();
  const ticks=()=>window.performance?.now?.() ?? Date.now();
  function sampling(s) {
    return active===s && s.wsReady && s.ws?.readyState===1 && latest.status==="ready" &&
      !s.paused && !s.background && !document.hidden && navigator.onLine!==false &&
      !s.recovery && !s.held && !s.fresh && (!s.lastHint || Date.now()-s.lastHint>=800);
  }
  function link(s) {
    const r=s.timing;
    if (!r || !sampling(s) || r.hint!==s.lastHint || r.route!==navigator.connection?.type) return null;
    const age=ticks()-r.at;
    return age>=0 && age<12000 ? r : null;
  }
  function measure(s,sample) {
    if (!sample?.ms || sample.socket!==s.ws || sample.hint!==s.lastHint ||
        sample.route!==navigator.connection?.type || !sampling(s)) return;
    const r=link(s), ms=sample.ms;
    // Five recent replies. The median resists a single delayed frame.
    const rows=[...(r?.rows||[]).slice(-4),ms];
    const sorted=rows.slice().sort((a,b)=>a-b);
    const median=sorted[(sorted.length-1)>>1];
    const jitter=rows.reduce((n,x)=>n+Math.abs(x-median),0)/rows.length;
    const wait=Math.min(2800,Math.max(1900,Math.ceil(1.5*median+2*jitter+350)));
    s.timing={rows,median,wait,at:ticks(),hint:s.lastHint,route:sample.route};
  }
  function replyWait(s,payload) {
    if (payload.op==="react") return 1400;
    if (payload.op!=="act" && payload.op!=="sync") return 1900;
    const r=link(s);
    const {wait,median}=r?.rows.length>=3 ? r : {wait:1900,median:0};
    // Reserve time for the same-ID HTTP replay near the server's cutoff.
    const turn=latest.room?.turnClock;
    if (payload.op==="act" && turn?.revision===payload.revision && Number.isFinite(turn?.until)) {
      const remaining=turn.until-Date.now(), reserve=Math.max(750,median+250);
      return Math.max(700,Math.min(wait,Math.floor(remaining-reserve)));
    }
    return wait;
  }
  function detach(s) {
    const socket = s.ws;
    s.timing=null;
    s.ws = null;
    s.wsReady = false;
    clearTimeout(s.handshake);
    clearTimeout(s.retryTimer);
    s.retryTimer = null;
    s.retryAt = 0;
    for (const waiter of s.waiters.values()) waiter.reject(networkError());
    s.waiters.clear();
    try { socket?.close(); } catch {}
  }
  function finish(s, message = "", expired = false) {
    if (active !== s) return;
    hideQueue(s);
    discard(s,s.command?.data.rid || s.held?.data.rid);
    if(s.event)window.IJNetHealth?.update(s.event,{state:"left"});
    if (expired) {discard(s,s.resumeRid);forget(s);}
    active = null;
    s.opening?.abort();
    s.probe?.abort();
    s.tailProbe?.abort();
    s.command?.controller.abort();
    s.held?.resolve();
    s.held=null;
    s.releaseWait?.();
    clearTimeout(s.timer);
    detach(s);
    emit({...idle, status:message ? "offline" : "idle", error:message});
  }
  function expired(s, error) {
    if (!error.confirmed || ![403,404,410].includes(error.status)) return false;
    finish(s, error.message, true);
    return true;
  }
  function retryIn(s) {
    return Math.max(recoveryWait(s),s.code[0]==="J" ? window.ClubTransport?.retryIn?.(s.code)||0 : 0);
  }
  function recoveryWait(s) {
    return Math.max(0,(s.recovery?.until||0)-Date.now());
  }
  // Keep the last confirmed hand and seat. Reconnecting already cancels
  // previews, locks input and hides the clock in the existing table UI.
  // A mobile lifecycle pause (s.paused) is independent of a server pause.
  function beginRecovery(s,error) {
    issue(s,error);
    s.timing=null;
    const ms=Number.isSafeInteger(error.retryAfterMs) && error.retryAfterMs>0 ? error.retryAfterMs : 1000;
    const pausedService=error.pausedService===true || latest.pausedService===true;
    s.recovery={until:Date.now()+Math.max(recoveryWait(s),Math.min(ms,86400000))};
    s.needFull=true;
    const room=latest.room && {...latest.room,turnClock:null,nextDealAt:null};
    const message=s.held?.data.op==="start" ?
      (pausedService?"Сервер на паузе. Дождёмся связи и проверим запуск партии.":"Проверяем, началась ли партия.") :
      !pausedService?"Проверяем, принят ли ход.":
      s.held?"Игра на паузе. Ход отправим автоматически.":"Игра на паузе. Ждём сервер.";
    emit({room,pausedService,status:"reconnecting",error:message});
    if(room)schedule(s,0);
  }
  function spread(delay,floor) {
    // A common Retry-After date should not synchronize thousands of phones.
    return floor>0 ? Math.max(delay,floor+Math.round(250*Math.random())) : delay;
  }
  function schedule(s, delay) {
    if (active !== s || s.paused) return;
    clearTimeout(s.timer);
    // Incoming game traffic must not postpone our own heartbeat indefinitely.
    // Spectators don't keep the game alive.
    const quiet = s.token ? Math.max(100, s.pulseAt - Date.now()) : latest.room?.started ? 20000 : 8000;
    const interval = s.ws?.readyState === 1 ? quiet : document.hidden ? 6000 : latest.room?.started ? 880 : 1400;
    const floor=s.ws?.readyState===1 && !s.fresh ? recoveryWait(s) : retryIn(s);
    s.timer = setTimeout(() => sync(s), spread(delay ?? interval,floor));
  }
  // A slow or failed HTTPS poll must not gate a return to push delivery.
  // Keep a single retry per session and spread simultaneous mobile retries.
  function retrySocket(s, reason) {
    if (active !== s || s.paused || s.ws || s.retryTimer != null) return;
    if(!s.event)incident(s,reason==="reply-timeout"?"timeout":reason==="upgrade-timeout"?"upgrade":"socket");
    s.wsStats.lastFailure = reason;
    if (reason === "upgrade-timeout") ++s.wsStats.upgradeTimeouts;
    if (reason === "reply-timeout") ++s.wsStats.replyTimeouts;
    const ceiling = Math.min(30000, 1000 * 2 ** Math.min(5, s.wsFailures++));
    const wait = reason === "constructor" ? 30000 : Math.round(ceiling * (.6 + .4 * Math.random()));
    s.retryAt = Date.now() + wait;
    s.retryTimer = setTimeout(() => {
      s.retryTimer = null;
      s.retryAt = 0;
      connect(s);
    }, wait);
  }
  // Local counters only. No URLs, room codes, player data or wire payloads.
  function socketDiagnostics() {
    const s = active;
    if (!s || s.code[0] !== "J") return null;
    const state = s.paused ? "paused" : s.wsReady ? "online" :
      s.ws?.readyState === 1 ? "authenticating" : s.ws ? "connecting" :
      s.retryTimer != null ? "retrying" : "polling";
    return {...s.wsStats, state, retryInMs:Math.max(0, s.retryAt - Date.now())};
  }
  function connect(s) {
    if (s.code[0] !== "J" || active !== s || s.paused || s.ws || s.retryTimer != null ||
        typeof WebSocket !== "function" || navigator.onLine === false || retryIn(s)) return;
    const url = address(s.code);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const started = Date.now();
    ++s.wsStats.attempts;
    let socket;
    try { socket = new WebSocket(url.href); }
    catch { retrySocket(s, "constructor"); return; }
    s.ws = socket;
    const alive = () => active === s && s.ws === socket;
    function broken(event, reason) {
      if (!alive()) return;
      if (event?.code!==4001)incident(s,s.wsReady?"socket":"upgrade");
      detach(s);
      if (event?.code === 4001) {
        finish(s, "Это место открыто в другой вкладке. Для возврата подключитесь снова.");
        return;
      }
      retrySocket(s, reason || (event?.type === "error" ? "error" : "closed"));
      schedule(s, 100+Math.round(250*Math.random()));
    }
    s.handshake = setTimeout(() => {
      if (socket.readyState !== 1) broken(null, "upgrade-timeout");
    }, upgradeDeadline);
    socket.onclose = broken;
    socket.onerror = broken;
    socket.onopen = () => {
      if (!alive()) return;
      clearTimeout(s.handshake);
      s.wsStats.lastUpgradeMs = Math.max(0, Date.now() - started);
      // The first message authenticates this socket. HTTP remains usable
      // while the upgrade is in progress.
      sync(s, true);
    };
    socket.onmessage = event => {
      if (!alive()) return;
      let packet;
      try { packet = JSON.parse(event.data); }
      catch { s.needFull=true; broken(); return; }
      if (!packet || typeof packet !== "object") { s.needFull=true; broken(); return; }
      const waiter = s.waiters.get(packet.rid);
      if (waiter) {
        if (packet.error) waiter.reject(serverError(packet, packet.status || 500));
        else waiter.resolve(packet);
        return;
      }
      // Only a live waiter owns a solicited reply. Unsolicited session
      // revocations have no rid. This also handles arbitrarily late ACKs.
      if (Object.hasOwn(packet,"rid")) return;
      if (packet.error) {
        const error = serverError(packet, packet.status);
        if (error.pausedService) {beginRecovery(s,error);return;}
        if (!expired(s,error)) broken();
        return;
      }
      // A push queued before the outage cannot resume a stopped clock.
      if(s.recovery)return;
      if (packet.reaction) {
        const prev=packet.previousReaction, next=packet.reaction;
        if (prev?.eventId && next.eventId && prev.seat===next.seat && prev.match===next.match &&
            prev.at<next.at && next.at-prev.at<4000) receiveReaction(s,prev);
        receiveReaction(s,packet.reaction);
        return;
      }
      try {
        wsMeasurements.set(packet,{socket});
        receive(s, packet);
        schedule(s);
      } catch {
        s.needFull = true;
        schedule(s, 0);
      }
    };
  }
  function postReaction(s,payload) {
    if (window.ClubTransport) return post(s.code,payload,{timeout:1500});
    return exchange(s.code,payload,contentType(s.code),1500);
  }
  async function send(s, payload, options={}) {
    const epoch=s.epoch;
    // Only sync carries missed reactions. Moves and local reactions cannot
    // reschedule that poll forever, even when the WebSocket looks healthy.
    if (s.code[0]==="J" && latest.room?.reactions) {
      if (payload.op==="sync") s.pulseAt=Date.now()+reactionSyncMs;
    } else s.pulseAt = Date.now()+4200;
    const socket = s.ws;
    const scope=s.reactionAt;
    const canReplay=()=>active===s && !s.paused && navigator.onLine!==false &&
      s.reactionAt===scope && s.tab===payload.tab && latest.room?.reactions &&
      latest.room.matchNumber===payload.match && s.epoch===epoch;
    if (options.http) return post(s.code,payload,options);
    if (payload.op==="react" && s.code[0]==="J" && socket?.readyState!==1) {
      if (window.ClubTransport) return post(s.code,payload,{timeout:2900,retryReaction:canReplay});
      const type=contentType(s.code);
      try { return await exchange(s.code,payload,type,1400); }
      catch(error) {
        if (error.status || !canReplay()) throw error;
        return exchange(s.code,payload,type,1500);
      }
    }
    if (socket?.readyState === 1) {
      let timedOut = false;
      const wait=replyWait(s,payload);
      const timed=(payload.op==="act" || payload.op==="sync") && sampling(s);
      const hint=s.lastHint, route=navigator.connection?.type, started=ticks();
      try {
        return await new Promise((resolve,reject) => {
          const timeout = setTimeout(() => {
            timedOut = true;
            settle(reject,networkError());
          }, wait);
          function settle(callback, value) {
            clearTimeout(timeout);
            s.waiters.delete(payload.rid);
            callback(value);
          }
          s.waiters.set(payload.rid, {
            resolve:result => {
              const ms=ticks()-started;
              if (timed && ms>0 && ms<wait && epoch===s.epoch && !options.signal?.aborted &&
                  result.rid===payload.rid && !result.status && !result.error && result.ok!==false)
                wsMeasurements.set(result,{ms,socket,hint,route});
              else wsMeasurements.set(result,{socket});
              settle(resolve,result);
            },
            reject:error => settle(reject, error)
          });
          try { socket.send(JSON.stringify(payload)); }
          catch { settle(reject,networkError()); }
        });
      } catch (error) {
        if (error.status || active !== s || s.paused || epoch!==s.epoch) throw error;
        // A missing reaction ACK must never tear down a working game socket.
        // J deduplicates a short HTTPS replay by sender and request ID.
        if (payload.op==="react") {
          if (!canReplay()) throw error;
          return postReaction(s,payload);
        }
        if (s.ws === socket) {
          incident(s,timedOut?"timeout":"socket");
          detach(s);
          retrySocket(s, timedOut ? "reply-timeout" : "send");
        }
        if (payload.op === "sync" && options.signal === s.probe?.signal) s.syncProbeHTTP = true;
      } finally {
        s.waiters.delete(payload.rid);
      }
    }
    // The WS response may have been lost after the durable commit. Replay
    // precisely the same request ID and game revision through HTTPS.
    return post(s.code, payload, options);
  }
  // A start authorizes this lobby, including its empty seats. A player
  // replacement can have the same display name, so also bind the revision.
  function lobbyKey(room) {
    if (!room?.host || room.seat!==0 || room.spectator || room.started!==false ||
        !Array.isArray(room.seats) || room.seats.length!==4 || !room.seats[0]) return null;
    return JSON.stringify([room.revision,room.matchNumber,room.gameRevision,
      room.seats.map(p=>p && [p.name,p.avatar,p.online])]);
  }
  async function sync(s, handshake = false) {
    if (active !== s || s.paused || !latest.room) return;
    if (recoveryWait(s)) {schedule(s,0);return;}
    const recovery=s.recovery;
    if (s.syncing && (!handshake || recovery)) { s.resync = true; return; }
    const fresh=!!s.fresh;
    s.fresh=false;
    const epoch=s.epoch, tab=s.tab, scope=s.reactionAt;
    const round = ++s.syncRound;
    s.syncing = true;
    // A socket handshake may overtake one bounded HTTPS poll. Let the
    // poll finish, but cancel both on pause, exit or another handover.
    if (handshake && s.syncProbeHTTP && s.probe) {
      s.tailProbe?.abort();
      s.tailProbe=s.probe;
    } else s.probe?.abort();
    s.syncProbeHTTP=fresh || s.ws?.readyState!==1;
    const syncingSocket = s.syncProbeHTTP ? null : s.ws;
    const probe=s.probe=new AbortController();
    const full = s.needFull || fresh || !!recovery;
    let replaying=false, startError, snapshot;
    s.needFull = false;
    try {
      const data=request(s,"sync",fresh ? {fresh:1} : null,full);
      let packet = await send(s,data,{http:fresh,signal:probe.signal,timeout:4100,hedge:650});
      if (active !== s || s.paused || epoch!==s.epoch || tab!==s.tab) return;
      if (recovery!==s.recovery)return;
      if (s.syncRound!==round) {
        if (scope===s.reactionAt) receiveLateReactions(s,packet);
        return;
      }
      if (recovery) {
        // A missing ACK may hide an already committed command. Ask for a
        // fresh private snapshot first. Presence/clock updates can change
        // room.revision without changing the underlying decision.
        const room=packet.room, held=s.held;
        if (!room || room.code!==s.code || room.revision<latest.room.revision || packet.unchanged)
          throw networkError();
        const start=held?.data.op==="start";
        if (start) {
          if (room.started) {
            // A lost ACK can hide a completed deal. Consume the private
            // snapshot and never issue a second start for a running match.
            if (!room.host || room.seat!==held.seat || room.matchNumber!==held.data.match+1)
              startError=new Error("Партия за столом изменилась.");
          } else if (!held.lobby || lobbyKey(room)!==held.lobby) {
            startError=new Error("Стол изменился. Проверьте состав игроков перед запуском.");
          } else if (held.retries>=3) {
            startError=new Error("Сервер пока не смог запустить партию. Повторите запуск.");
          }
        }
        if (held && (start ? !room.started && !startError :
            room.seat===held.seat && room.matchNumber===held.data.match &&
            room.gameRevision===held.data.revision && !room.spectator && packet.view && stillValid(s,held,packet))) {
          replaying=true;
          if (start) held.retries++;
          const move=held.data.tab===tab ? held.data : {...held.data,tab,seq:++s.seq};
          snapshot=packet;
          packet=await send(s,move,{signal:probe.signal});
          if (active!==s || s.paused || epoch!==s.epoch || tab!==s.tab || s.syncRound!==round || recovery!==s.recovery)return;
        }
      }
      if (packet.unchanged && data.known!==latest.room.revision) {
        if (scope===s.reactionAt) receiveLateReactions(s,packet);
        schedule(s,0);
        return;
      }
      receive(s, packet);
      // A move reply replaces the sync packet, but only the sync carries reactions.
      if (snapshot?.reactions && s.reactionAt===scope) receiveLateReactions(s,snapshot);
      const resolution=s.held?.data.op==="act" ? (replaying?"retry":"changed") : undefined;
      if (recovery) {
        if (latest.status!=="ready")throw networkError();
        s.recovery=null;
        if (s.held) {
          discard(s,s.held.data.rid);
          if (startError) s.held.reject(startError);
          else s.held.resolve();
          s.held=null;
          emit({pending:false,...(startError && {error:startError.message})});
        }
      }
      recovered(s,packet,resolution);
      // Reconcile one interrupted tap only after a fresh snapshot of the same seat.
      const pending=s.pendingReaction;
      if (pending && pending.epoch!==s.epoch && !document.hidden && !s.background) {
        s.pendingReaction=null;
        if (pending.scope===s.reactionAt && pending.payload.tab===s.tab &&
            pending.payload.match===latest.room.matchNumber && latest.room.reactions &&
            Date.now()<pending.until)
          deliverReaction(s,pending.payload,pending.until);
      }
      s.failures = 0;
      // Only a valid sync on this socket confirms its subscription. An
      // HTTPS response racing an upgrade must not clear the retry backoff.
      if (syncingSocket && s.ws === syncingSocket && !s.syncProbeHTTP && !s.wsReady) {
        s.wsReady = true;
        s.wsFailures = 0;
        ++s.wsStats.subscriptions;
      }
      connect(s);
      schedule(s);
    } catch (error) {
      if (active !== s || s.paused || s.syncRound !== round || recovery!==s.recovery) return;
      if (error.pausedService) {beginRecovery(s,error);return;}
      if (s.held && (error.status===429 || s.held.data.op==="start" && error.status===503)) {beginRecovery(s,error);return;}
      if (!replaying && expired(s,error))return;
      if (replaying && error.confirmed && !retriable(error)) {
        // A definitive move rejection is not an expired seat. Reconcile
        // with a full sync instead of retrying an invalid command forever.
        discard(s,s.held.data.rid);
        if(s.event)window.IJNetHealth?.update(s.event,{move:"rejected"});
        s.held.reject(error);
        s.held=null;
        emit({pending:false});
        schedule(s,0);
        return;
      }
      issue(s,error);
      s.needFull = s.needFull || !!error.full || full;
      const delay=error.full && !full ? 0 : Math.round(Math.min(5500,350 * 2 ** Math.min(4,s.failures++)) * (.85+.3*Math.random()));
      if(error.status===409 && s.token) {
        // A late close may have retired this tab. Renew the connection
        // identity only. The seat, authentication and game do not change.
        s.tab=hex(16);detach(s);s.fresh=true;
      }
      if (!s.fresh && retriable(error)) connect(s);
      if(!s.recovery)emit({status:"reconnecting",error:"Повторяем подключение автоматически."});
      schedule(s, delay);
    } finally {
      if (s.tailProbe===probe) s.tailProbe=null;
      if (s.syncRound === round) {
        s.probe=null;
        s.syncing = false;
        if (s.resync) { s.resync = false; schedule(s, 0); }
      }
    }
  }

  // A dropped request may never have reached the table, or just its
  // reply may be lost. Repeat an unconfirmed guest JOIN with the same
  // token in this tab. The J server returns the original seat either way.
  let pendingJoin = null;
  const retriable=error=>error.network || [408,425,429,500,502,503,504].includes(error.status);
  // One user action, one immutable admission. A retry can never create a
  // second room or allocate a second seat even after a lost acknowledgement.
  // Only a matching admission response can open the waiting screen. The
  // ticket stays in this session. Neither the DOM nor telemetry gets secrets.
  function showQueue(s,position) {
    if (!document.body || !document.createElement || active!==s) return;
    if (!s.queuePanel) {
      const dialog=document.createElement("dialog");
      dialog.setAttribute("aria-label","Очередь на создание стола");
      dialog.setAttribute("data-ij-queue","");
      const surface=document.createElement("div");
      const root=surface.attachShadow({mode:"open"});
      root.innerHTML=`
        <style>
          *{box-sizing:border-box}
          section{padding:clamp(22px,6vw,34px);position:relative;text-align:center;
            border:1px solid #aa9363;border-radius:20px;overflow:hidden;
            color:#f5efdd;background:radial-gradient(ellipse at 50% 20%,#204c40,#0e2d27 58%,#0a1f1b);
            font:16px/1.45 system-ui,sans-serif}
          section::before{content:"";position:absolute;inset:6px;border-radius:14px;
            border:1px solid #d5b87533;pointer-events:none}
          header{display:flex;align-items:center;justify-content:center;gap:12px;
            color:#e7ca8e;font:bold 12px Georgia,serif;letter-spacing:3px}
          header::before,header::after{content:"";height:1px;width:13%;background:#cba56480}
          h2{color:#fff7e4;margin:20px 0 8px;font:24px/1.16 Georgia,serif}
          strong{display:block;color:#ffdfa0;font:clamp(44px,11vw,64px)/1.1 Georgia,serif;
            font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
          p{margin:0 auto}
          .ahead{color:#ecd7ae;font-size:15px;margin-top:3px;font-weight:600}
          .note{max-width:31ch;margin:16px auto 22px;font-size:14px;color:#c9dcd3}
          button{appearance:none;display:block;width:100%;min-height:48px;cursor:pointer;
            padding:10px 12px;background:#f4dfaa0a;color:#fff4d7;border:1px solid #c6aa73a8;
            border-radius:12px;font:600 15px system-ui,sans-serif}
          button:focus-visible{outline:2px solid #ffdc99;outline-offset:3px}
          button:active,button:hover{background:#ecd6a51a}
          button:disabled{opacity:.7;cursor:progress}
          @media(max-height:420px){section{padding:18px 24px}h2{font-size:21px;margin:10px 0 4px}
            strong{font-size:38px}.note{margin:8px auto 12px;max-width:38ch}button{min-height:44px}}
          @media(max-height:292px){
            section{padding:13px 20px}
            header{line-height:14px}
            h2{font-size:19px;margin:3px 0 2px}
            strong{font-size:29px}
            .ahead{margin-top:0;line-height:1.2}
            .note{margin:4px auto 7px;line-height:1.25}
          }
        </style>
        <section>
          <header>IRON ♠ JOKER</header>
          <h2>Ваше место в очереди</h2>
          <div role="status" aria-atomic="true"><strong></strong><p class="ahead"></p></div>
          <p class="note">Когда подойдёт ваша очередь, стол откроется автоматически.</p>
          <button type="button">Выйти из очереди</button>
        </section>`;
      const style=document.createElement("style");
      style.textContent=`dialog[data-ij-queue]{position:fixed;inset:0;padding:0;margin:auto;
        border:0;background:transparent;width:min(380px,calc(100vw - 28px));
        max-width:100%;max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);
        border-radius:20px;box-shadow:0 20px 64px #0009;z-index:2147483647;
        overflow:auto;overscroll-behavior:contain}
        dialog[data-ij-queue]::backdrop{background:#04120fd1}`;
      const button=root.querySelector("button");
      button.addEventListener("click",()=>cancelQueue(s));
      dialog.addEventListener("cancel",e=>{e.preventDefault();cancelQueue(s);});
      dialog.append(style,surface);
      document.body.appendChild(dialog);
      if (dialog.showModal) dialog.showModal();
      else dialog.setAttribute("open","");
      s.queuePanel={dialog,button,number:root.querySelector("strong"),ahead:root.querySelector(".ahead")};
    }
    const panel=s.queuePanel;
    if (panel.position===position) return;
    panel.position=position;
    panel.number.textContent="№ "+position;
    const n=position-1, digit=n%10;
    const unit=n%100>=11&&n%100<=14?"заявок":digit===1?"заявка":digit>=2&&digit<=4?"заявки":"заявок";
    panel.ahead.textContent=n?"Перед вами "+n+" "+unit:"Ваша заявка первая";
  }
  function hideQueue(s) {
    s.queuePanel?.dialog.close?.();
    s.queuePanel?.dialog.remove();
    s.queuePanel=null;
    s.waiting=null;
  }
  function cancelQueue(s) {
    if (active!==s || !s.waiting) return;
    if (s.cancelling) return s.cancelling;
    if (s.queuePanel) {
      s.queuePanel.button.disabled=true;
      s.queuePanel.button.textContent="Выходим…";
    }
    const payload={op:"cancelQueue",token:s.token,ticket:s.waiting.ticket,rid:hex(16),wire:2};
    s.cancelling=(async()=>{
      let cancelled=false;
      try {
        const response=await post(s.code,payload,{timeout:2600,keepalive:true});
        cancelled=response.cancelled===true;
      } catch {}
      // An in-flight admission could have won the race. Keep the saved seat
      // unless the service definitively removed our pending reservation.
      finish(s,cancelled?"":"Проверьте сохранённый стол при следующем входе.",cancelled);
    })();
    s.opening?.abort();
    s.releaseWait?.();
    return s.cancelling;
  }
  function waitUntilAdmission(s,delay) {
    return new Promise(resolve=>{
      let timer;
      const release=()=>{clearTimeout(timer);s.releaseWait=null;resolve();};
      s.releaseWait=release;
      if (!s.paused) timer=setTimeout(release,delay);
    });
  }
  async function admit(s,data) {
    if (!window.ClubTransport || s.code[0]!=="J")return post(s.code,data);
    let attempts=0;
    while(active===s) {
      if(s.cancelling){await s.cancelling;break;}
      if(s.waiting) {
        const remaining=Math.max(retryIn(s),s.waiting.next-Date.now());
        if(s.paused || navigator.onLine===false || remaining>0) {
          await waitUntilAdmission(s,navigator.onLine===false?5000:remaining);
          continue;
        }
      }
      const controller=s.opening=new AbortController();
      try {
        const payload=s.waiting?{...data,ticket:s.waiting.ticket}:data;
        const result=await post(s.code,payload,{signal:controller.signal,timeout:4600,hedge:750});
        if(s.cancelling)continue;
        hideQueue(s);
        return result;
      } catch(error) {
        if(s.cancelling)continue;
        if(active!==s || !retriable(error))throw error;
        if(error.cancelled && !s.paused)continue;
        if(error.pausedService)beginRecovery(s,error);
        if(data.op==="create" && error.queue) {
          const delay=Math.max(500,retryIn(s),error.retryAfterMs||0);
          s.waiting={ticket:error.queue.ticket,next:Date.now()+delay+50+Math.floor(Math.random()*250)};
          showQueue(s,error.queue.position);
          if(!s.rememberedAt || Date.now()-s.rememberedAt>60000) {
            remember(s,null);
            s.rememberedAt=Date.now();
          }
          attempts=0;
          continue;
        }
        if(!error.pausedService && !s.paused && navigator.onLine!==false && ++attempts>=4)
          throw Object.assign(new Error("Нет связи со столом. Место сохранено для повторной попытки."),{network:true});
        const delay=navigator.onLine===false?5000:Math.round((250+Math.random()*200)*2**attempts);
        await waitUntilAdmission(s,spread(delay,retryIn(s)));
      } finally {if(s.opening===controller)s.opening=null;}
    }
    throw new Error("Подключение отменено.");
  }
  async function open(code, op, params, token, rid) {
    if (active || oldActive) throw new Error("Сначала выйдите из текущей комнаты.");
    address(code);
    const s = {code, token, tab:hex(16), pulseAt:Date.now()+5000, host:op === "create", savedAt:0, storageError:"", waiters:new Map(),
      seq:0, epoch:0, syncRound:0, wsFailures:0, retryAt:0, failures:0, reactionAfter:0, reactionAt:[0,0,0,0],
      wsStats:{attempts:0, subscriptions:0, upgradeTimeouts:0, replyTimeouts:0, lastUpgradeMs:null, lastFailure:null}};
    if(code[0]==="J" && token){
      const saved=op==="resume" && readSeat(code);
      s.binding=saved?.token===token && isId(saved.binding) ? saved.binding : hex(16);
    }
    if(op==="resume")s.resumeRid=pending(s)?.rid;
    active = s;
    emit({...idle, status:"connecting", pending:true});
    const reserve = op === "create" || op === "join";
    try {
      // A browser can close immediately after a successful admission, before
      // its reply arrives. Save our secret before the first network write.
      const data=request(s,op,params);
      if (rid) data.rid=rid;
      if(reserve && code[0]==="J")s.reservation={op,params,rid:data.rid};
      if (reserve) remember(s, null);
      if (op === "join" && code[0] === "J") pendingJoin = {code, token, params};

      // Classic R invitations still use the original six portrait IDs.
      if (reserve && code[0] === "R" && /^face\d+$/.test(data.avatar)) {
        const classic = ["helmet","mountains","historic","modern","tears","flag"];
        data.avatar = classic[Number(data.avatar.slice(4)) % classic.length];
      }
      const result = await admit(s, data);
      if (active !== s) throw new Error("Подключение отменено.");
      s.recovery=null;
      try { receive(s, result); }
      catch (error) {
        if (!error.full || s.code[0]!=="J") throw error;
        const snapshot=await admit(s,request(s,"sync",null,true));
        if (active!==s) throw new Error("Подключение отменено.");
        receive(s,snapshot);
      }
      if (pendingJoin?.token === token) pendingJoin = null;
      s.reservation=null;
      if(op==="resume")restorePlay(s);
      emit({pending:!!s.held});
      connect(s);
      schedule(s,s.held ? 0 : undefined);
      return latest.room;
    } catch (error) {
      const denied = error.confirmed && (reserve && error.status < 500 && !retriable(error) || [403,404,410].includes(error.status));
      if (denied && pendingJoin?.token === token) pendingJoin = null;
      finish(s, error.message, denied);
      throw error;
    }
  }
  async function create({name,avatar,roomName,format="solo",penalty=500,difficulty="amateur",deckId="default"}={}) {
    const params={name,avatar,roomName,format,penalty,difficulty,deckId};
    const reserved=listSeats().find(r=>!r.confirmed && r.host && r.reservation?.op==="create" &&
      Date.now()-r.seen<120000 && JSON.stringify(params)===JSON.stringify(r.reservation.params));
    if(reserved)return resume(reserved.code);
    let code;
    do { code = (tables ? "J" : "S") + Array.from(random(8), byte => alphabet[byte % 32]).join(""); } while (code==="JNETSTATS" || readSeat(code));
    return open(code,"create",{name,avatar,roomName,format,penalty,difficulty,deckId},hex(32));
  }
  async function join({code:value,name,avatar}={}) {
    const code = codeFrom(value);
    if (!pattern.test(code)) {
      if (active) throw new Error("Сначала выйдите из текущей комнаты.");
      throw new Error("Проверьте код стола и адрес клуба.");
    }
    if (readSeat(code)) return resume(code);
    return open(code,"join",{name,avatar},hex(32));
  }
  async function watch(value) {
    const code = codeFrom(value);
    if (active && !active.token && active.code === code) return resume(code);
    return open(code,"watch",null,null);
  }
  async function resume(value) {
    if (active) {
      if (value && active.code !== codeFrom(value)) throw new Error("Сначала выйдите из текущей комнаты.");
      if (latest.status === "reconnecting" && latest.room) {
        restart(active);
        await sync(active);
      }
      return latest.room;
    }
    const code = value ? codeFrom(value) : saved()?.code;
    if (oldActive || !pattern.test(code)) {
      if (value && legacy.saved()?.code !== code) throw new Error("Нет сохранённого места за этим столом.");
      throw new Error("Откройте приглашение в том браузере, где вы заняли место.");
    }
    const seat = readSeat(code);
    if (!seat) throw new Error("Откройте ссылку в том же браузере, в котором вы заняли место.");
    if (!seat.confirmed && code[0]==="J" && seat.reservation?.op===(seat.host?"create":"join") &&
        /^[0-9a-f]{32}$/.test(seat.reservation.rid)) {
      const {name,avatar,roomName,format,penalty,difficulty,deckId}=seat.reservation.params||{};
      return open(code,seat.reservation.op,{name,avatar,roomName,format,penalty,difficulty,deckId},seat.token,seat.reservation.rid);
    }
    if (!seat.confirmed && !seat.host && pendingJoin?.code === code && pendingJoin.token === seat.token)
      return open(code,"join",pendingJoin.params,seat.token);
    return open(code,"resume",null,seat.token);
  }

  async function command(op, extra) {
    const s = active;
    if (!s?.token || !latest.room) throw new Error("Команда доступна только игрокам.");
    if (s.paused || latest.status !== "ready") throw new Error("Дождитесь восстановления связи.");
    if (latest.pending) throw new Error("Дождитесь ответа на предыдущий ход.");
    if (extra?.revision != null && extra.revision !== latest.room.gameRevision)
      throw new Error("Стол обновился. Выберите ход ещё раз.");
    const controller=new AbortController();
    const data=request(s,op,extra);
    if(op==="act")data.action={...data.action};
    const lobby=op==="start" && s.code[0]==="J" ? lobbyKey(latest.room) : null;
    if (lobby) {
      data.lobbyRevision=latest.room.revision;
      s.starting=controller;
    }
    const seat=latest.room.seat;
    const job=s.command={controller,data,seat,lobby};
    cachePlay(s,data,seat);
    emit({pending:true, error:s.storageError});
    try {
      const packet = await send(s,data,{signal:controller.signal});
      if (active !== s || s.command!==job) return job.handover;
      if (op === "leave") {
        // A friend may have started the game while this lobby command was in
        // flight. Keep a seat that the server has already dealt cards to.
        finish(s, "", !packet.keepSeat && !latest.room?.started);
        return;
      }
      if(!s.recovery){receive(s,packet);recovered(s,packet);}
      schedule(s);
    } catch (error) {
      if (active !== s || s.command!==job) return job.handover;
      // If the process vanished before the response, neither a socket
      // close nor a failed HTTP fallback proves that the write failed.
      const unknown=!error.cancelled &&
        (op==="act" && retriable(error) || !error.confirmed && navigator.onLine!==false &&
         (error.network || [502,503,504].includes(error.status)));
      // Congestion is not a new turn. Wait for Retry-After, then use
      // the same recovery path and original request ID if still applicable.
      if ((error.pausedService || unknown || error.status===429 || lobby && error.status===503) &&
          (op==="act" || lobby) && s.code[0]==="J") {
        // Transfer the one unresolved command to the normal sync loop.
        // It survives radio changes but never crosses an explicit room exit.
        s.command=null;
        return new Promise((resolve,reject)=>{
          s.held={data,seat,resolve,reject,lobby,retries:0};
          beginRecovery(s,error);
        });
      }
      if(error.pausedService){beginRecovery(s,error);throw error;}
      if (active === s) {
        // A 403 for a command may describe its permissions, not the seat.
        // A sync response is authoritative about whether the seat is lost.
        s.needFull = s.needFull || !!error.full;
        emit({error:error.message});
        schedule(s, 0);
      }
      throw error;
    } finally {
      if (s.starting===controller) s.starting=null;
      if (active === s && s.command===job) {
        if(op==="act")discard(s,data.rid);
        s.command=null;emit({pending:false});
      }
    }
  }
  function signalAway(s) {
    if (!s.token || !latest.room?.started || s.paused) return;
    const data=request(s,"away",null,true);
    if(s.code[0]==="J" && window.ClubTransport) {
      post(s.code,data,{timeout:2600,keepalive:true}).catch(()=>{});
      return;
    }
    const body = JSON.stringify(data);
    // pagehide cannot wait for an acknowledgement. Queue before closing the
    // authenticated socket, or use the same protected POST in HTTP-only mode.
    if (s.ws?.readyState === 1) {
      try { s.ws.send(body); return; } catch {}
    }
    try {
      fetch(address(s.code), {method:"POST", headers:{"Content-Type":contentType(s.code)},
        body, keepalive:true, credentials:"omit", mode:"cors", cache:"no-store", redirect:"error",
        referrerPolicy:"strict-origin"}).catch(()=>{});
    } catch {}
  }
  async function leave() {
    if (!active) return legacy.leave();
    if (active.waiting) return cancelQueue(active);
    if(!latest.room && active.resumeRid)discard(active,active.resumeRid);
    // Cancel local retries immediately. The original command may already
    // have committed, so keep the seat until an authoritative sync/leave.
    if (active.starting || active.held?.data.op==="start") return finish(active);
    if (latest.room && !latest.room.started && active.token) return command("leave");
    signalAway(active);
    finish(active);
  }
  async function deliverReaction(s,payload,retryUntil) {
    const scope=s.reactionAt, epoch=s.epoch, until=retryUntil ?? Date.now()+4000;
    s.pendingReaction={scope,epoch,payload,until};
    s.reactionRid=payload.rid;
    const current=()=>active===s && !s.paused && s.epoch===epoch && s.tab===payload.tab &&
      scope===s.reactionAt && latest.room?.reactions && s.reactionRid===payload.rid;
    let refused=false;
    try {
      let reply=await (retryUntil ? postReaction(s,payload) : send(s,payload));
      if (!current()) return;
      const delay=reply.retryAfterMs;
      if (reply.ok===false && reply.reactionStatus==="rate_limited" &&
          Number.isInteger(delay) && delay>0 && delay<=2400 && Date.now()+delay+30<until) {
        // Jitter can compress two valid clicks at the server. Retry once
        // over HTTPS so a delayed WS refusal cannot own the new attempt.
        await new Promise(resolve=>setTimeout(resolve,delay+30));
        if (!current()) return;
        if (latest.status==="ready" && navigator.onLine!==false && Date.now()<until) reply=await postReaction(s,payload);
      }
      if (reply.ok===true && [undefined,"accepted","duplicate"].includes(reply.reactionStatus)) return;
      refused=reply.ok===false;
    } catch (error) {
      if (error.pausedService && current()) {beginRecovery(s,error);return;}
      refused=error.confirmed && error.status<500;
    } finally {
      if (current()) s.pendingReaction=null;
    }
    if (current()) notify(reactionErrors,refused ? "Реплика не отправлена" : "Стол не подтвердил реплику");
  }
  function reactionWait() {
    return Math.max(0,Math.ceil((active?.reactionAfter||0)-ticks()));
  }
  function react(id) {
    const s = active;
    if (!s) return legacy.react(id);
    if (!s.token || latest.status !== "ready" || !latest.room?.reactions ||
        !legacy.reactionIds.includes(id) || reactionWait()>0) return false;
    s.reactionAfter = ticks() + legacy.reactionDelay;
    const payload=request(s,"react",{id});
    if (s.code[0]==="J") deliverReaction(s,payload);
    else send(s,payload).catch(() => {});
    notify(reactions,{seat:0,id});
    return true;
  }
  // A suspended WebView can retain a dead socket and an unresolved fetch.
  // Supersede both before asking for an authoritative snapshot. A callback
  // from the old network can then neither close nor overwrite this session.
  function interrupt(s) {
    ++s.epoch;
    ++s.syncRound;
    s.syncing=s.resync=false;
    clearTimeout(s.timer);
    s.probe?.abort();
    s.tailProbe?.abort();
    s.tailProbe=s.probe=null;
    // A lifecycle interruption does not tell us whether the table
    // committed the command. Transfer ownership before cancelling the I/O.
    // finish() is a deliberate exit and never takes this path.
    const job=s.command;
    if ((job?.data.op==="act" || job?.lobby) && s.code[0]==="J" && !s.held) {
      job.handover=new Promise((resolve,reject)=>{
        s.held={data:job.data,seat:job.seat,resolve,reject,lobby:job.lobby,retries:0};
      });
      // Keep any existing service backoff. On wake, sync() checks a full
      // snapshot of the seat, match and revision before any replay.
      s.recovery??={until:0};
      s.needFull=true;
    }
    s.command=null;
    job?.controller.abort();
    detach(s);
  }
  function restart(s) {
    interrupt(s);
    s.paused=false;
    s.retryAt=0;
    s.wsFailures=s.failures=0;
    s.fresh=true;
    s.needFull=true;
    s.lastWake=Date.now();
    const message=s.held?.data.op==="act" && !latest.pausedService ?
      "Проверяем, принят ли ход." : s.recovery ? latest.error : "Возвращаемся за стол…";
    emit({status:"reconnecting",pending:!!s.held,error:message});
  }
  function pause(event) {
    const s=active;
    if (!s || s.paused) return;
    // Only a deliberate exit sends 'away'. On backgrounding, the server's
    // bounded lease covers a short interruption without extending the turn.
    if(event.type==="offline")incident(s,"offline");
    s.paused=true;
    interrupt(s);
    if (latest.room)emit({status:"reconnecting",pending:!!s.held,error:s.recovery ? latest.error :
      event.type==="offline"?"Ждём появления сети.":"Возвращаемся за стол…"});
  }
  function wake(event) {
    const s=active;
    if (!s || document.hidden || navigator.onLine===false) return;
    const network=event?.type==="online" || event?.type==="ij-network";
    const changed=s.paused || s.background || network;
    if (!changed && latest.status==="ready" && event?.type==="focus")return;
    if (!changed && Date.now()-(s.lastWake||0)<800)return;
    if (network)window.ClubTransport?.networkChanged();
    if (network && !s.paused && !s.background && latest.room && s.code[0]==="J") {
      // Android and the browser can signal one handoff multiple times.
      // Never cancel a fresh snapshot because of a second hint.
      if (s.lastWake && Date.now()-s.lastWake<800) return;
      // A network hint alone does not invalidate a subscribed socket.
      // Test it with a normal sync. A silent socket still hits the bounded
      // reply timeout and falls back to HTTPS with its original request ID.
      if (!event.routeChanged && latest.status==="ready" && s.wsReady && s.ws?.readyState===1) {
        if (!s.syncing && !latest.pending && Date.now()-(s.lastHint||0)>=800) {
          s.lastHint=Date.now();
          schedule(s,0);
        }
        return;
      }
    }
    if(event?.routeChanged && !s.paused && !s.background)incident(s,"change");
    s.paused=s.background=false;
    if (!latest.room) {
      if(changed||s.releaseWait) {s.releaseWait?.();s.opening?.abort();}
      return;
    }
    restart(s);
    schedule(s,0);
  }
  window.addEventListener("pagehide",pause);
  window.addEventListener("pageshow",event=>{if(event.persisted||active?.paused)wake(event);});
  window.addEventListener("offline",pause);
  window.addEventListener("online",wake);
  window.addEventListener("ij-network",wake);
  window.addEventListener("ij-resume",wake);
  window.addEventListener("focus",wake);
  document.addEventListener("freeze",pause);
  document.addEventListener("resume",wake);
  document.addEventListener("visibilitychange",event=>{
    if(!document.hidden)wake(event);
    else if(active)active.background=true;
  });
  let lastNetwork=navigator.connection?.type;
  navigator.connection?.addEventListener?.("change",()=>{
    // Downlink and RTT fluctuate even on a healthy connection.
    if (!navigator.connection.type || lastNetwork===navigator.connection.type)return;
    lastNetwork=navigator.connection.type;
    if(active && !document.hidden && navigator.onLine!==false && Date.now()-(active.lastWake||0)>1200)
      wake({type:"ij-network",routeChanged:true});
  });

  return Object.freeze({...legacy, on, onReaction, onReactionError, react, reactionWait, inspect, socketDiagnostics, saved, create, join, watch, resume, leave,
    start:() => active ? command("start") : legacy.start(),
    setSeat:seat => active ? command("seat",{seat}) : legacy.setSeat(seat),
    releaseOffline:seat => active ? command("release",{seat}) : legacy.releaseOffline(seat),
    act:(action,revision=latest.room?.gameRevision) => active ? command("act",{action,revision}) : legacy.act(action,revision),
    rematch:(revision=latest.room?.gameRevision) => active ? command("rematch",{revision}) : legacy.rematch(revision),
    presentingTurn:revision => { if (!active) legacy.presentingTurn(revision); },
    presentTurn:revision => { if (!active) legacy.presentTurn(revision); }
  });
})(window.TableRooms);
