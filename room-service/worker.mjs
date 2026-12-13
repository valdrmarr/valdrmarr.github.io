// An addressed, short-lived HTTPS mailbox. The host browser deals and validates moves.
const allowedOrigins = new Set(["https://valdrmarr.github.io", "https://localhost", "http://localhost", "capacitor://localhost"]);
const codePattern = /^R[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;
const tokenPattern = /^[0-9a-f]{32}$/;
const guestPattern = /^[0-9a-f]{64}$/;
const lease = 60;
const maxBytes = 180000;
const superseded = "Стол открыт в другой вкладке ведущего.";

function problem(status, message) { throw Object.assign(new Error(message), {status}); }
async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, "0")).join("");
}
async function bodyOf(request) {
  if (!request.body || Number(request.headers.get("content-length")) > maxBytes) problem(413, "Слишком большой пакет.");
  const reader = request.body.getReader(), chunks = [];
  let length = 0;
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) { await reader.cancel(); problem(413, "Слишком большой пакет."); }
    chunks.push(value);
  }
  try { return JSON.parse(await new Blob(chunks).text()); }
  catch { problem(400, "Повреждён пакет."); }
}
async function cleanup(db, now) {
  await db.batch([
    db.prepare("DELETE FROM mail WHERE created < ?").bind(now - 180),
    db.prepare("DELETE FROM links WHERE seen < ?").bind(now - 180),
    db.prepare("DELETE FROM rooms WHERE seen < ?").bind(now - 86400)
  ]);
}
async function run(db, route, p, hash, now) {
  if (!p || typeof p.code !== "string" || !codePattern.test(p.code) || typeof p.host !== "boolean") problem(400, "Некорректный адрес стола.");
  const {code, host} = p;
  const id = host ? "host" : hash;
  const sql = (query, ...values) => db.prepare(query).bind(...values);
  if (route === "open" && host) {
    if (typeof p.epoch !== "string" || !tokenPattern.test(p.epoch)) problem(400, "Некорректный номер подключения.");
    // Publish the room and the host mailbox atomically. Otherwise a friend's
    // very first hello can be acknowledged before there is a host to receive it.
    // A retired host link also fences off delayed retries of an old /open.
    const active = "EXISTS(SELECT 1 FROM rooms WHERE code=? AND owner=? AND epoch=? AND closed=0)";
    const identity = [code, hash, p.epoch];
    const [registration] = await db.batch([
      sql(`INSERT INTO rooms(code,owner,epoch,seen) VALUES(?,?,?,?)
        ON CONFLICT(code) DO UPDATE SET epoch=excluded.epoch,seen=MAX(seen,excluded.seen)
        WHERE owner=excluded.owner AND closed=0 AND (epoch=excluded.epoch OR NOT EXISTS(
          SELECT 1 FROM links WHERE code=excluded.code AND epoch=excluded.epoch AND id='host'))`,
        ...identity, now),
      sql(`INSERT INTO links(code,epoch,id,seen) SELECT ?,?,'host',? WHERE ${active}
        ON CONFLICT(code,epoch,id) DO UPDATE SET seen=MAX(seen,excluded.seen)`,
        code,p.epoch,now,...identity),
      sql(`DELETE FROM mail WHERE code=? AND epoch<>? AND ${active}`,code,p.epoch,...identity),
      sql(`DELETE FROM links WHERE code=? AND epoch<>? AND id!='host' AND ${active}`,code,p.epoch,...identity)
    ]);
    if (!registration.meta.changes) {
      const current = await sql("SELECT owner,closed FROM rooms WHERE code=?",code).first();
      if (current?.owner===hash) problem(409, current.closed ? "Ведущий закрыл стол." : superseded);
      problem(409, "Код уже занят. Создайте новый стол.");
    }
    return {epoch:p.epoch};
  }
  const room = await sql(`SELECT r.owner,r.epoch,r.seen,r.closed,l.seen AS linkSeen,l.sent FROM rooms r
    LEFT JOIN links l ON l.code=r.code AND l.epoch=r.epoch AND l.id=? WHERE r.code=?`, id, code).first();
  if (room?.closed) problem(409, "Ведущий закрыл стол.");
  if (!room || room.seen < now - lease) problem(404, "Стол сейчас недоступен. Проверьте код и открытую вкладку ведущего.");
  if (host && hash !== room.owner) problem(403, "Этот стол принадлежит другому ведущему.");
  const epoch = room.epoch;
  if (route === "open") {
    // The limit check lives in the same INSERT so simultaneous joins cannot overflow the room.
    const link = await sql(`INSERT INTO links(code,epoch,id,seen) SELECT ?,?,?,?
      WHERE EXISTS(SELECT 1 FROM rooms WHERE code=? AND epoch=? AND closed=0 AND seen>=?)
      AND (SELECT COUNT(*) FROM links WHERE code=? AND epoch=? AND id!='host' AND id!=? AND seen>=?)<8
      ON CONFLICT(code,epoch,id) DO UPDATE SET seen=MAX(seen,excluded.seen)`,
      code,epoch,id,now,code,epoch,now-lease,code,epoch,id,now-lease).run();
    if (!link.meta.changes) problem(429, "За этим столом уже много подключений. Попробуйте чуть позже.");
    return {epoch};
  }
  if (p.epoch !== epoch) {
    if (host) problem(409, superseded);
    problem(410, "Ведущий переподключился. Восстанавливаем стол.");
  }
  if (!room.linkSeen || room.linkSeen < now-lease) problem(410, "Восстанавливаем соединение со столом.");
  if (route === "leave") {
    if (host) {
      await db.batch([sql("UPDATE rooms SET closed=1 WHERE code=? AND epoch=?",code,epoch),
        sql("DELETE FROM mail WHERE code=? AND epoch=?",code,epoch),
        sql("DELETE FROM links WHERE code=? AND epoch=?",code,epoch)]);
    } else {
      await db.batch([
        sql("DELETE FROM links WHERE code=? AND epoch=? AND id=?",code,epoch,id),
        sql("DELETE FROM mail WHERE code=? AND epoch=? AND (sender=? OR dest=?)",code,epoch,id,id)
      ]);
    }
    return {};
  }
  if (!Number.isSafeInteger(p.ack) || p.ack < 0 || !Array.isArray(p.out) || p.out.length > 12) problem(400, "Повреждена очередь хода.");
  const work = [];
  // The committed sequence number outlives delivered mail. Retrying a POST whose
  // response was lost can never play a card twice, even if its mail was already read.
  for (const [i, m] of p.out.entries()) {
    if (!m || !Number.isSafeInteger(m.seq) || m.seq < 1 || (i && m.seq!==p.out[i-1].seq+1) ||
      typeof m.raw !== "string" || m.raw.length > (host ? 17000 : 1500) ||
      typeof m.to !== "string" || (host ? !guestPattern.test(m.to) : m.to!=="host")) problem(400, "Недопустимое сообщение стола.");
    if (m.seq<=room.sent) continue;
    if (m.seq>room.sent+1 && (!i || p.out[i-1].seq!==m.seq-1)) problem(409, "Нарушена очередь хода.");
    work.push(sql(`INSERT INTO mail(code,epoch,sender,dest,payload,created)
      SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM links WHERE code=? AND epoch=? AND id=? AND sent<?)
      AND EXISTS(SELECT 1 FROM links WHERE code=? AND epoch=? AND id=? AND seen>=?)`,
      code,epoch,id,m.to,m.raw,now,code,epoch,id,m.seq,code,epoch,m.to,now-lease));
  }
  const last = p.out.at(-1)?.seq || 0;
  if (last>room.sent || room.linkSeen<=now-18) {
    work.push(sql("UPDATE links SET seen=MAX(seen,?),sent=MAX(sent,?) WHERE code=? AND epoch=? AND id=?",now,last,code,epoch,id));
  }
  if (host && room.seen<=now-18) work.push(sql("UPDATE rooms SET seen=MAX(seen,?) WHERE code=? AND epoch=?", now, code, epoch));
  if (p.purge && p.ack) work.push(sql("DELETE FROM mail WHERE code=? AND epoch=? AND dest=? AND id<=?",code,epoch,id,p.ack));
  if (host) work.push(sql("SELECT id FROM links WHERE code=? AND epoch=? AND id!='host' AND seen>=?",code,epoch,now-lease));
  work.push(sql("SELECT id,sender,payload FROM mail WHERE code=? AND epoch=? AND dest=? AND id>? ORDER BY id LIMIT 12",code,epoch,id,p.ack));
  const result = await db.batch(work);
  return {guests:host ? result.at(-2).results.map(row=>row.id) : undefined, mail:result.at(-1).results};
}

export default {
  async fetch(request, env, ctx) {
    const {pathname:path, origin:serviceOrigin} = new URL(request.url);
    const origin = request.headers.get("origin") || "";
    const headers = {"Cache-Control":"no-store", "Content-Type":"application/json; charset=utf-8", "Vary":"Origin"};
    const reply = (data,status=200) => new Response(data===null ? null : JSON.stringify(data), {status,headers});
    if (origin && origin!==serviceOrigin && !allowedOrigins.has(origin) && origin!==env.GAME_ORIGIN) return reply({},403);
    if (origin) headers["Access-Control-Allow-Origin"]=origin;
    if (request.method==="GET" && path==="/health") {
      try {
        // Check the schema used by /sync, including migrations after 0000.
        await env.DB.prepare(`SELECT r.closed,l.sent,m.payload FROM rooms r
          LEFT JOIN links l ON l.code=r.code AND l.epoch=r.epoch
          LEFT JOIN mail m ON m.code=r.code AND m.epoch=r.epoch AND m.dest=l.id WHERE 0`).first();
        return reply({rooms:1});
      }
      catch { return reply({error:"Database unavailable"},503); }
    }
    if (!/^\/v1\/(open|sync|leave)$/.test(path)) return reply({},404);
    if (request.method==="OPTIONS") {
      Object.assign(headers,{"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Authorization, Content-Type","Access-Control-Max-Age":"86400"});
      return reply(null,204);
    }
    if (request.method!=="POST") return reply({},405);
    const bearer = /^Bearer ([0-9a-f]{32})$/.exec(request.headers.get("Authorization") || "");
    if (!bearer) return reply({},401);
    const now = Math.floor(Date.now()/1000);
    try {
      const data = await run(env.DB, path.slice(4), await bodyOf(request), await digest(bearer[1]), now);
      if (Math.random()<0.01) ctx.waitUntil(cleanup(env.DB,now));
      return reply(data);
    } catch (error) {
      return reply({error:error.status ? error.message : "Сервис столов временно недоступен."},error.status || 503);
    }
  },
  async scheduled(_event, env, ctx) { ctx.waitUntil(cleanup(env.DB, Math.floor(Date.now()/1000))); }
};
