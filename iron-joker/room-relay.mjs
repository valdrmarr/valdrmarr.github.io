// One authenticated mailbox per connection. Only the host holds the room
// ownership key. A guest receives a new mailbox on every connection and
// proves ownership of its old seat to the host before getting a snapshot.
export function makeRelay({endpoint, code, host, token, epoch, label, onGuest, onHost, onFailure, awaitingGuest}) {
  const base = new URL(endpoint);
  if (!["localhost", "127.0.0.1"].includes(base.hostname) && base.protocol !== "https:") {
    throw new Error("Для подключения к столу нужен защищённый адрес.");
  }

  const links = new Map();
  const outbox = [];
  const pushed = [];
  const encoder = new TextEncoder();
  const largeInbox = 8192;
  let stopped = false, running = false, timer, requestController, opened = false;
  let sent = 0, ack = 0, purged = 0, failures = 0;
  let socket, pending, reconnect, opening, wakePending = false, retry = 0;
  let syncSoonUntil = 0, scheduledAt = Infinity, idleChecks = 0, unconfirmed = 0, nextEarlyAck = 0;

  // Avoid one storage write per fragment in a burst. Replies, full pages,
  // and actual moves never wait for this optional cleanup.
  function ackDelay() {
    return Math.max(220, nextEarlyAck-performance.now());
  }
  function resume() {
    if (!globalThis.document?.hidden) wake();
  }
  function wake() {
    if (stopped) return;
    idleChecks = 0;
    if (running) wakePending = true;
    else schedule(0);
  }
  function detach(ws) {
    if (!ws || socket !== ws) return;
    socket = null;
    clearTimeout(opening);
    if (pending) pending.reject(new Error("Канал прерван."));
    try { ws.close(); } catch {}
    if (stopped) return;
    // HTTPS keeps the seat alive even on networks which block WebSockets.
    reconnect = setTimeout(connectLive, Math.min(30000, 2400 * 2 ** Math.min(retry++,4)));
    wake();
  }
  function connectLive() {
    if (stopped || socket || typeof WebSocket === "undefined") return;
    const url = new URL("/v1/live", base);
    url.protocol = base.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("code",code);
    let ws;
    try { ws = new WebSocket(url.href); } catch { return; }
    socket = ws;
    opening = setTimeout(()=>detach(ws), 6000);
    ws.onopen = () => {
      if (socket !== ws) return;
      clearTimeout(opening);
      wake();
    };
    ws.onmessage = ({data}) => {
      if (socket !== ws || stopped) return;
      if (data === "wake") { wake(); return; }
      try {
        const reply = JSON.parse(data);
        if (!Array.isArray(reply.mail) || (host && !Array.isArray(reply.guests))) {
          // Use the ordinary authenticated HTTP error path for an expired
          // lease, a transferred host or a disabled live service.
          detach(ws);
          return;
        }
        if (reply.push===true) {
          if (running) {
            // A response already in flight must be processed first. If the
            // queue fills, request an authoritative replay from the cursor.
            if (pushed.length<12) pushed.push(reply);
            else wakePending=true;
          } else {
            deliver(reply,false);
            if (reply.mail.length===12) wake();
            else if (unconfirmed>=largeInbox) schedule(ackDelay());
          }
          return;
        }
        if (!pending) { detach(ws); return; }
        retry = 0;
        pending.resolve(reply);
      } catch { detach(ws); }
    };
    ws.onclose = ws.onerror = () => detach(ws);
  }
  async function exchange(fields) {
    const ws=socket;
    if (ws?.readyState===1) {
      try {
        return await new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>detach(ws),2400);
          const finish=(fn,value)=>{ clearTimeout(timeout); pending=null; fn(value); };
          pending={resolve:value=>finish(resolve,value),reject:error=>finish(reject,error)};
          try { ws.send(JSON.stringify({host,epoch,token,push:1,...fields})); }
          catch { detach(ws); }
        });
      } catch (error) {
        if (stopped) throw error;
        // A lost reply can follow a successful write. Reuse its original
        // sequence and cursor, never enqueue a second copy of the action.
      }
    }
    return post("sync", fields);
  }

  async function post(route, fields = {}) {
    const controller = new AbortController();
    requestController = controller;
    const timeout = setTimeout(() => controller.abort(), route==="leave" ? 3000 : 6500);
    try {
      const response = await fetch(new URL("/v1/" + route, base), {
        method:"POST", credentials:"omit", cache:"no-store", redirect:"error",
        referrerPolicy:"no-referrer", signal:controller.signal,
        headers:{"Content-Type":"application/json", Authorization:"Bearer " + token},
        body:JSON.stringify({code, host, epoch, ...fields}),
        keepalive:route==="leave"
      });
      const result = await response.json();
      if (!response.ok) {
        const message = result.error || "Сервис столов временно недоступен.";
        throw Object.assign(new Error(message), {status:response.status});
      }
      return result;
    } catch (error) {
      if (error.status) throw error;
      throw new Error("Сервис столов не отвечает. Проверьте подключение и повторите попытку.");
    } finally {
      clearTimeout(timeout);
      if (requestController===controller) requestController=null;
    }
  }

  function schedule(delay) {
    if (stopped || running) return;
    // Multiple pieces, recipients and acknowledgements share one timer.
    // An ACK must never postpone a move or a pending recovery.
    const due = performance.now() + delay;
    if (due>=scheduledAt) return;
    clearTimeout(timer);
    scheduledAt=due;
    timer = setTimeout(sync,delay);
  }
  function channel(id) {
    const listeners = new Map();
    const conn = {
      label, open:true,
      on(type,fn) { listeners.set(type,fn); },
      send(raw) {
        if (stopped || !conn.open) throw new Error("Соединение закрыто.");
        outbox.push({seq:++sent, to:id, raw});
        if (!host) syncSoonUntil = Date.now()+1650;
        schedule(0);
      },
      close() {
        if (!conn.open) return;
        conn.open=false;
        links.delete(id);
        listeners.get("close")?.();
      },
      deliver(raw) { listeners.get("data")?.(raw); }
    };
    links.set(id,conn);
    if (host) onGuest(conn);
    else onHost(conn);
    listeners.get("open")?.();
    return conn;
  }
  function batch() {
    // A JSON-escaped code unit takes at most six bytes; seq, the fixed
    // envelope and a 64-digit recipient fit in 128. Ordinary turns only
    // need serializing once. Measure larger batches exactly as before.
    const packets = outbox.slice(0,12);
    let bound=0;
    for (const packet of packets) bound+=packet.raw.length*6+128;
    if (bound<=175000) return packets;
    let remaining = 175000;
    for (let i=0;i<packets.length;i++) {
      remaining -= encoder.encode(JSON.stringify(packets[i])).length;
      if (remaining < 0) return packets.slice(0,i);
    }
    return packets;
  }
  function deliver(result, prune) {
    const guests = host ? new Set(result.guests) : null;
    if (host && prune) {
      for (const [id,conn] of links) if (!guests.has(id)) conn.close();
    }
    for (const {id,sender,payload} of result.mail) {
      if (stopped) return;
      if (id<=ack) continue;
      ack=id;
      idleChecks=0;
      if (!host) unconfirmed+=payload.length;
      if (host && !guests.has(sender)) continue;
      const conn=links.get(sender) || (host && channel(sender));
      if (conn?.open) conn.deliver(payload);
    }
  }
  async function sync() {
    scheduledAt=Infinity;
    if (running || stopped) return;
    running = true;
    wakePending = false;
    const out = batch();
    const cursor = ack;
    const purge = cursor>purged;
    let delay = 850;
    try {
      const result = await exchange({out,ack:cursor,purge});
      if (stopped) return;
      failures=0;
      purged=cursor;
      if (unconfirmed>=largeInbox) nextEarlyAck=performance.now()+1800;
      unconfirmed=0;
      outbox.splice(0,out.length);
      const guests = result.guests?.length || 0;
      deliver(result,true);
      for (const packet of pushed.splice(0)) {
        deliver(packet,false);
        if (packet.mail.length===12) wakePending=true;
      }
      if (outbox.length || result.mail.length===12 || wakePending) delay=0;
      else if (socket?.readyState===1) {
        // A push replays the unacknowledged inbox. Retire a large snapshot
        // early but allow the next turn to carry the cursor for free.
        idleChecks=out.length || purge || ack!==cursor ? 0 : idleChecks+1;
        if (Date.now()<syncSoonUntil) delay=950;
        else if (idleChecks>=3 && !(host && awaitingGuest?.())) delay=6500;
        else delay=4500;
        if (unconfirmed>=largeInbox) delay=Math.min(delay,ackDelay());
      }
      else if (host && guests && awaitingGuest?.()) delay=265;
      else if (!host && Date.now()<syncSoonUntil) delay=145;
      else if (out.length || result.mail.length) delay=220;
      else if (host && !guests) delay=1050;
    } catch (error) {
      if (stopped) return;
      // Retry the same sequence if the POST succeeded but its response
      // was lost. A new epoch instead requires a new seat handshake.
      if ((error.status && error.status<500) || ++failures>=3) {
        onFailure(error);
        return;
      }
      delay=400*failures;
    } finally {
      running=false;
      schedule(delay);
    }
  }
  async function open() {
    let result;
    for (let attempt=0;attempt<2;attempt++) {
      try { result=await post("open"); break; }
      catch(error) {
        if (stopped || attempt || (error.status && error.status<500)) throw error;
        // Same credentials and epoch make a lost registration response safe to retry.
        await new Promise(resolve=>setTimeout(resolve,450));
        if (stopped) return;
      }
    }
    if (stopped) return;
    opened=true;
    epoch=result.epoch;
    globalThis.document?.addEventListener?.("visibilitychange",resume);
    globalThis.addEventListener?.("online",wake);
    if (result.live===1) connectLive();
    if (!host) channel("host");
    schedule(0);
  }
  async function flush() {
    const until = Date.now()+1800;
    schedule(0);
    while (!stopped && outbox.length && Date.now()<until) {
      await new Promise(resolve=>setTimeout(resolve,30));
    }
  }
  async function closeRoom() {
    if (!host || !opened || stopped) return;
    // Only an explicit exit closes the table. Reloading the host must not
    // invalidate the session that is about to resume from sessionStorage.
    destroy();
    try { await post("leave"); } catch { /* the heartbeat lease will expire */ }
  }
  function destroy() {
    if (stopped) return;
    stopped=true;
    globalThis.document?.removeEventListener?.("visibilitychange",resume);
    globalThis.removeEventListener?.("online",wake);
    clearTimeout(timer);
    clearTimeout(reconnect);
    detach(socket);
    pushed.length=0;
    requestController?.abort();
    links.clear();
    if (opened && !host) post("leave").catch(()=>{});
  }
  return {open,flush,closeRoom,destroy};
}
