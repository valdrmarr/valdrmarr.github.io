// One authenticated mailbox per connection. Only the host holds the room
// ownership key. A guest receives a new mailbox on every connection and
// proves ownership of its old seat to the host before getting a snapshot.
export function makeRelay({endpoint, code, host, token, epoch, label, onGuest, onHost, onFailure}) {
  const base = new URL(endpoint);
  if (!["localhost", "127.0.0.1"].includes(base.hostname) && base.protocol !== "https:") {
    throw new Error("Для подключения к столу нужен защищённый адрес.");
  }

  const links = new Map();
  const outbox = [];
  let stopped = false, running = false, timer, requestController;
  let sent = 0, ack = 0, purged = 0, failures = 0;

  async function post(route, fields = {}) {
    const controller = new AbortController();
    requestController = controller;
    const timeout = setTimeout(() => controller.abort(), 6500);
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
    clearTimeout(timer);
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
    // Strings are already escaped once by rooms.js. Check their actual
    // encoded envelope size so Cyrillic names and nested JSON also fit.
    const packets = [];
    let remaining = 175000;
    for (const packet of outbox.slice(0,12)) {
      remaining -= new TextEncoder().encode(JSON.stringify(packet)).length;
      if (remaining < 0) break;
      packets.push(packet);
    }
    return packets;
  }
  async function sync() {
    if (running || stopped) return;
    running = true;
    const out = batch();
    const cursor = ack;
    let delay = 540;
    try {
      const result = await post("sync", {out,ack:cursor,purge:cursor>purged});
      if (stopped) return;
      failures=0;
      purged=cursor;
      outbox.splice(0,out.length);
      const guests = new Set(result.guests);
      if (host) {
        for (const [id,conn] of links) {
          if (!guests.has(id)) conn.close();
        }
      }
      for (const {id,sender,payload} of result.mail) {
        if (stopped) return;
        if (id<=ack) continue;
        ack=id;
        if (host && !guests.has(sender)) continue;
        const conn=links.get(sender) || (host && channel(sender));
        if (conn?.open) conn.deliver(payload);
      }
      if (outbox.length || result.mail.length===12) delay=0;
      else if (out.length || result.mail.length) delay=220;
      else if (host && !guests.size) delay=1050;
    } catch (error) {
      if (stopped) return;
      // Retry the same sequence if the POST succeeded but its response
      // was lost. A new epoch instead requires a new seat handshake.
      if ((error.status && error.status<500) || ++failures>=3) {
        onFailure(error.message);
        return;
      }
      delay=400*failures;
    } finally {
      running=false;
      schedule(delay);
    }
  }
  async function open() {
    const result = await post("open");
    if (stopped) return;
    epoch=result.epoch;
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
  function destroy() {
    if (stopped) return;
    stopped=true;
    clearTimeout(timer);
    requestController?.abort();
    links.clear();
    if (epoch) post("leave").catch(()=>{});
  }
  return {open,flush,destroy};
}
