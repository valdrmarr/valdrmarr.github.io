// An addressed, short-lived HTTPS mailbox. The host browser deals and validates moves.
const allowedOrigins = new Set(["https://valdrmarr.github.io", "https://localhost", "http://localhost", "capacitor://localhost"]);
const codePattern = /^R[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;
const tokenPattern = /^[0-9a-f]{32}$/;
const guestPattern = /^[0-9a-f]{64}$/;
const lease = 60;
const maxBytes = 180000;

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
  if (!p || !codePattern.test(p.code) || typeof p.host !== "boolean") problem(400, "Некорректный адрес стола.");
  const {code, host} = p;
  const id = host ? "host" : hash;
  const sql = (query, ...values) => db.prepare(query).bind(...values);
  if (route === "open" && host) {
    if (!tokenPattern.test(p.epoch)) problem(400, "Некорректный номер подключения.");
    // A code does not grant the host role, including after the host reloads.
    const registration = await sql(`INSERT INTO rooms(code,owner,epoch,seen) VALUES(?,?,?,?)
      ON CONFLICT(code) DO UPDATE SET epoch=excluded.epoch,seen=excluded.seen WHERE owner=excluded.owner`,
      code, hash, p.epoch, now).run();
    if (!registration.meta.changes) problem(409, "Код уже занят. Создайте новый стол.");
  }
  const room = await sql(`SELECT r.owner,r.epoch,r.seen,l.seen AS linkSeen,l.sent FROM rooms r
    LEFT JOIN links l ON l.code=r.code AND l.epoch=r.epoch AND l.id=? WHERE r.code=?`, id, code).first();
  if (!room || room.seen < now - lease) problem(404, "Стол сейчас недоступен. Проверьте код и открытую вкладку ведущего.");
  if (host && hash !== room.owner) problem(403, "Этот стол принадлежит другому ведущему.");
  const epoch = room.epoch;
  if (route === "open") {
    // The limit check lives in the same INSERT so simultaneous joins cannot overflow the room.
    const link = await sql(`INSERT INTO links(code,epoch,id,seen) SELECT ?,?,?,? WHERE ?='host'
      OR EXISTS(SELECT 1 FROM links WHERE code=? AND epoch=? AND id=?)
      OR (SELECT COUNT(*) FROM links WHERE code=? AND epoch=? AND id!='host' AND seen>=?)<8
      ON CONFLICT(code,epoch,id) DO UPDATE SET seen=excluded.seen`,
      code, epoch, id, now, id, code, epoch, id, code, epoch, now-lease).run();
    if (!link.meta.changes) problem(429, "За этим столом уже много подключений. Попробуйте чуть позже.");
    return {epoch};
  }
  if (p.epoch !== epoch) problem(410, "Ведущий переподключился. Восстанавливаем стол.");
  if (!room.linkSeen || room.linkSeen < now-lease) problem(410, "Восстанавливаем соединение со столом.");
  if (route === "leave") {
    await sql("DELETE FROM links WHERE code=? AND epoch=? AND id=?", code, epoch, id).run();
    return {};
  }
  if (!Number.isSafeInteger(p.ack) || p.ack < 0 || !Array.isArray(p.out) || p.out.length > 12) problem(400, "Повреждена очередь хода.");
  const work = [];
  // The committed sequence number outlives delivered mail. Retrying a POST whose
  // response was lost can never play a card twice, even if its mail was already read.
  for (const [i, m] of p.out.entries()) {
    if (!m || !Number.isSafeInteger(m.seq) || m.seq < 1 || (i && m.seq!==p.out[i-1].seq+1) ||
      typeof m.raw !== "string" || m.raw.length > (host ? 17000 : 1500) ||
      (host ? !guestPattern.test(m.to) : m.to!=="host")) problem(400, "Недопустимое сообщение стола.");
    if (m.seq<=room.sent) continue;
    if (m.seq>room.sent+1 && (!i || p.out[i-1].seq!==m.seq-1)) problem(409, "Нарушена очередь хода.");
    work.push(sql(`INSERT INTO mail(code,epoch,sender,dest,payload,created)
      SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM links WHERE code=? AND epoch=? AND id=? AND sent<?)
      AND EXISTS(SELECT 1 FROM links WHERE code=? AND epoch=? AND id=? AND seen>=?)`,
      code,epoch,id,m.to,m.raw,now,code,epoch,id,m.seq,code,epoch,m.to,now-lease));
  }
  const last = p.out.at(-1)?.seq || 0;
  if (last>room.sent || room.linkSeen<=now-18) {
    work.push(sql("UPDATE links SET seen=?,sent=MAX(sent,?) WHERE code=? AND epoch=? AND id=?",now,last,code,epoch,id));
  }
  if (host && room.seen<=now-18) work.push(sql("UPDATE rooms SET seen=? WHERE code=? AND epoch=?", now, code, epoch));
  if (p.purge && p.ack) work.push(sql("DELETE FROM mail WHERE code=? AND epoch=? AND dest=? AND id<=?",code,epoch,id,p.ack));
  if (host) work.push(sql("SELECT id FROM links WHERE code=? AND epoch=? AND id!='host' AND seen>=?",code,epoch,now-lease));
  work.push(sql("SELECT id,sender,payload FROM mail WHERE code=? AND epoch=? AND dest=? AND id>? ORDER BY id LIMIT 12",code,epoch,id,p.ack));
  const result = await db.batch(work);
  return {guests:host ? result.at(-2).results.map(row=>row.id) : undefined, mail:result.at(-1).results};
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    const origin = request.headers.get("origin") || "";
    const headers = {"Cache-Control":"no-store", "Content-Type":"application/json; charset=utf-8", "Vary":"Origin"};
    const reply = (data,status=200) => new Response(data===null ? null : JSON.stringify(data), {status,headers});
    if (origin && !allowedOrigins.has(origin) && origin!==env.GAME_ORIGIN) return reply({},403);
    if (origin) headers["Access-Control-Allow-Origin"]=origin;
    if (request.method==="GET" && path==="/health") {
      try { await env.DB.prepare("SELECT code FROM rooms LIMIT 1").first(); return reply({rooms:1}); }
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
