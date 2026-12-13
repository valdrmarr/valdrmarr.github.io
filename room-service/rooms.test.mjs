import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {createServer} from "node:http";
import {fileURLToPath} from "node:url";
import vm from "node:vm";
import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import worker from "./worker.mjs";

// Exercise the real network transport, migrations, game engine and seat
// projections with independent browser globals and no in-process room bus.
const files = new URL("../trick-table/",import.meta.url);
async function fixture(t, setup) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  const migrations=new URL("drizzle/",import.meta.url);
  for (const name of (await readdir(migrations)).filter(f=>f.endsWith(".sql")).sort()) {
    sqlite.exec(await readFile(new URL(name,migrations),"utf8"));
  }
  function prepare(sql, args=[]) {
    const statement=sqlite.prepare(sql);
    return {
      bind(...values) { return prepare(sql,values); },
      first() { return statement.get(...args) || null; },
      run() { return {meta:statement.run(...args)}; },
      execute() { return statement.columns().length ? {results:statement.all(...args)} : this.run(); }
    };
  }
  const env = {DB:{prepare, batch(statements) {
    sqlite.exec("BEGIN");
    try {const result=statements.map(s=>s.execute()); sqlite.exec("COMMIT"); return result;}
    catch(error) {sqlite.exec("ROLLBACK"); throw error;}
  }}};
  setup?.(sqlite,env);
  const server=createServer(async (req,res)=>{
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const response=await worker.fetch(new Request("http://127.0.0.1:"+server.address().port+req.url,{
      method:req.method, headers:req.headers, ...(chunks.length ? {body:Buffer.concat(chunks)} : {})
    }),env,{waitUntil:promise=>promise.catch(()=>{})});
    res.writeHead(response.status,Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(async()=>{ await new Promise(resolve=>server.close(resolve));sqlite.close(); });
  return "http://127.0.0.1:"+server.address().port+"/";
}
async function browser(endpoint, storage = new Map()) {
  const context=vm.createContext({
    URL,console,setTimeout,clearTimeout,crypto,navigator:{onLine:true}, location:new URL("https://valdrmarr.github.io/trick-table/"),
    document:{currentScript:{src:"https://valdrmarr.github.io/trick-table/rooms.js?v=test", dataset:{relay:endpoint}}},
    sessionStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k) || null,removeItem:k=>storage.delete(k)},
    addEventListener(type,fn){context["on"+type]=fn;}
  });
  context.window=context;
  for (const name of ["engine.js","net-game.js","rooms.js"]) {
    const src = new URL(name,files);
    vm.runInContext(await readFile(src,"utf8"),context,{
      filename:fileURLToPath(src),importModuleDynamically:vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER
    });
  }
  context.TableRooms.on(value=>{context.latest=value;});
  return context;
}
const wait = ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn) {
  const deadline=Date.now()+14000;
  while (!fn()) { if (Date.now()>deadline) assert.fail("room did not converge"); await wait(35); }
}
test("guests join by code/link, get personal hands, resume and play through authenticated HTTP",async t=>{
  const endpoint=await fixture(t);
  const health=await fetch(endpoint+"health");
  assert.deepEqual(await health.json(),{rooms:1});
  const hostMemory=new Map(), guestMemory=new Map();
  const [host,a,b,c]=await Promise.all([browser(endpoint,hostMemory),browser(endpoint,guestMemory),browser(endpoint),browser(endpoint)]);
  const players=[host,a,b,c];
  t.after(()=>players.forEach(p=>p.onpagehide()));
  const room=await host.TableRooms.create({name:"Ведущий",format:"pairs",difficulty:"novice"});
  assert.match(room.code,/^R[A-Z2-9]{8}$/);
  await a.TableRooms.join({name:"А",code:room.inviteLink});
  assert.equal(a.latest.room.seat,2);
  await Promise.all([b.TableRooms.join({name:"Б",code:room.code}),c.TableRooms.join({name:"В",code:room.inviteLink})]);
  assert.equal(host.latest.room.seats.filter(Boolean).length,4);
  const outsider="0".repeat(32);
  async function forged(route,body) {
    return fetch(endpoint+"v1/"+route,{method:"POST",headers:{Authorization:"Bearer "+outsider},body:JSON.stringify({code:room.code,...body})});
  }
  const hostSession=JSON.parse([...hostMemory.values()][0]);
  assert.equal((await forged("open",{host:true,epoch:outsider})).status,409);
  assert.equal((await forged("sync",{host:true,epoch:outsider,out:[],ack:0})).status,403);
  assert.equal(room.inviteLink.includes(hostSession.relayOwner),false);
  await host.TableRooms.start();
  await until(()=>players.every(p=>p.latest.room.started));
  while (["lottery","reveal"].includes(host.latest.view.phase)) await host.TableRooms.act({type:"next"});
  await until(()=>players.every(p=>p.latest.view.phase==="bid"));
  assert.equal(new Set(players.map(p=>p.latest.view.players[0].name)).size,4);
  for (const p of players) {
    assert.equal(p.latest.view.players[0].hand.length,9);
    assert.ok(p.latest.view.players[0].hand.every(card=>card.id));
    assert.ok(p.latest.view.players.slice(1).every(opponent=>opponent.hand.every(card=>card===null)));
    assert.ok(p.latest.view.remaining.every(card=>card===null));
  }
  const active=players.find(p=>p.latest.view.turn===0);
  const other=players.find(p=>p!==active);
  await assert.rejects(other.TableRooms.act({type:"bid",amount:1}));
  const previous=active.latest.room.gameRevision;
  const phase=active.latest.view.phase;
  await active.TableRooms.act(phase==="trump" ? {type:"trump",suit:0} : {type:"bid",amount:0});
  await until(()=>players.every(p=>p.latest.room.gameRevision>previous));
  a.onpagehide();
  const returned=await browser(endpoint,guestMemory);
  players.push(returned);
  await returned.TableRooms.resume();
  assert.equal(returned.latest.room.seat,2);
  assert.equal(returned.latest.view.players[0].name,"А");
  host.onpagehide();
  const restoredHost=await browser(endpoint,hostMemory);
  players.push(restoredHost);
  await restoredHost.TableRooms.resume();
  await until(()=>restoredHost.latest.room.seats.every(person=>person?.online) && returned.latest.status==="ready");
  await restoredHost.TableRooms.leave();
  await until(()=>!returned.latest.room);
});

test("duplicating the host tab leaves just one host and guests can still join",async t=>{
  const endpoint=await fixture(t);
  const memory=new Map();
  const original=await browser(endpoint,memory);
  const tabs=[original];
  t.after(()=>tabs.forEach(tab=>tab.onpagehide()));
  const room=await original.TableRooms.create({name:"Влад"});
  const duplicate=await browser(endpoint,new Map(memory));
  const guest=await browser(endpoint);
  tabs.push(duplicate,guest);
  await duplicate.TableRooms.resume();
  await until(()=>!original.latest.room);
  assert.equal(original.latest.error,"Стол открыт в другой вкладке ведущего.");
  assert.equal(original.TableRooms.saved(),null);
  await guest.TableRooms.join({name:"Коста",code:room.code});
  assert.equal(duplicate.latest.room.seats.filter(Boolean).length,2);
  assert.equal(guest.latest.status,"ready");
  await duplicate.TableRooms.leave();
  await until(()=>!guest.latest.room);
});

const code="RABCDEFGH", epoch="f".repeat(32);
const owner="1".repeat(32), first="2".repeat(32), second="3".repeat(32);
function client(endpoint) {
  return async function rpc(token, route, body={}) {
    const response=await fetch(endpoint+"v1/"+route,{
      method:"POST",headers:{Authorization:"Bearer "+token},body:JSON.stringify({code,epoch,host:token===owner,ack:0,out:[],...body})
    });
    const value=await response.json();
    return {status:response.status,...value};
  };
}
test("a retried delivery stays private and cannot replay after the receiver acknowledges it",async t=>{
  const rpc=client(await fixture(t));
  assert.equal((await rpc(owner,"open")).status,200);
  assert.equal((await rpc(first,"open")).status,200);
  const [id]=(await rpc(owner,"sync")).guests;
  assert.equal((await rpc(second,"open")).status,200);
  const out=[{seq:1,to:id,raw:"private hand"}];
  assert.equal((await rpc(owner,"sync",{out})).status,200);
  assert.equal((await rpc(second,"sync")).mail.length,0);
  assert.equal((await rpc(second,"sync",{out})).status,400);
  const {mail}=await rpc(first,"sync");
  assert.equal(mail[0].payload,"private hand");
  assert.equal((await rpc(first,"sync",{ack:mail[0].id,purge:true})).mail.length,0);
  assert.equal((await rpc(owner,"sync",{out})).status,200);
  assert.equal((await rpc(first,"sync")).mail.length,0);
});

test("an earlier registration cannot reverse a host restart or close the new session",async t=>{
  const rpc=client(await fixture(t));
  assert.equal((await rpc(owner,"open")).status,200);
  assert.equal((await rpc(first,"open")).status,200);
  const [id]=(await rpc(owner,"sync")).guests;
  const out=[{seq:1,to:id,raw:"private hand"}];
  assert.equal((await rpc(owner,"sync",{out})).status,200);
  const restart={epoch:"a".repeat(32)};
  assert.equal((await rpc(owner,"open",restart)).status,200);
  assert.equal((await rpc(owner,"open",restart)).status,200);
  const stale={status:409,error:"Стол открыт в другой вкладке ведущего."};
  assert.deepEqual(await rpc(owner,"open"),stale);
  assert.equal((await rpc(first,"sync")).status,410);
  assert.equal((await rpc(first,"sync",restart)).status,410);
  assert.deepEqual(await rpc(owner,"leave"),stale);
  assert.deepEqual(await rpc(owner,"sync"),stale);
  assert.equal((await rpc(first,"open")).epoch,restart.epoch);
  assert.deepEqual((await rpc(first,"sync",restart)).mail,[]);
  assert.equal((await rpc(owner,"leave",restart)).status,200);
  assert.equal((await rpc(owner,"open")).status,409);
  assert.equal((await rpc(first,"open")).status,409);
});

test("only active retries are exempt from the connection cap",async t=>{
  let sqlite;
  const rpc=client(await fixture(t,db=>{sqlite=db;}));
  await rpc(owner,"open");
  await rpc(first,"open");
  sqlite.exec("UPDATE links SET seen=seen-61 WHERE id!='host'");
  const tokens=Array.from("3456789a",c=>c.repeat(32));
  const guests=await Promise.all(tokens.map(token=>rpc(token,"open")));
  assert.ok(guests.every(guest=>guest.status===200));
  assert.equal((await rpc(first,"open")).status,429);
  assert.equal((await rpc(second,"open")).status,200);
  assert.equal((await rpc(owner,"sync")).guests.length,8);
  await rpc(second,"leave");
  assert.equal((await rpc(first,"open")).status,200);
});

test("a departed guest cannot recover pending mail by reopening the connection",async t=>{
  const rpc=client(await fixture(t));
  await rpc(owner,"open");
  await rpc(first,"open");
  const [id]=(await rpc(owner,"sync")).guests;
  await rpc(owner,"sync",{out:[{seq:1,to:id,raw:"private hand"}]});
  await rpc(first,"sync",{out:[{seq:1,to:"host",raw:"old message"}]});
  assert.equal((await rpc(first,"leave")).status,200);
  assert.equal((await rpc(first,"sync")).status,410);
  await rpc(first,"open");
  assert.deepEqual((await rpc(first,"sync")).mail,[]);
  assert.deepEqual((await rpc(owner,"sync")).mail,[]);
});

test("malformed fields are rejected, and same-origin or trusted browser clients are allowed",async t=>{
  const endpoint=await fixture(t);
  const rpc=client(endpoint);
  const origin="https://valdrmarr.github.io";
  const preflight=await fetch(endpoint+"v1/open",{method:"OPTIONS",headers:{origin}});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get("access-control-allow-origin"),origin);
  const same=new URL(endpoint).origin;
  const local=await fetch(endpoint+"v1/open",{method:"POST",
    headers:{origin:same,Authorization:"Bearer "+owner},body:JSON.stringify({code,epoch,host:true})});
  assert.equal(local.status,200);
  assert.equal(local.headers.get("access-control-allow-origin"),same);
  assert.equal((await fetch(endpoint+"v1/open",{method:"OPTIONS",headers:{origin:"https://other.invalid"}})).status,403);
  assert.equal((await fetch(endpoint+"v1/open",{method:"POST"})).status,401);
  assert.equal((await rpc(owner,"open",{code:[code]})).status,400);
  assert.equal((await rpc(owner,"open",{epoch:[epoch]})).status,400);
  await rpc(owner,"open");
  assert.equal((await rpc(owner,"sync",{out:[{to:["1".repeat(64)],seq:1,raw:""}]})).status,400);
  assert.equal((await rpc(first,"open",{extra:"x".repeat(180000)})).status,413);
});

test("health reports a partially migrated database as unavailable",async t=>{
  const endpoint=await fixture(t,db=>db.exec("ALTER TABLE rooms DROP COLUMN closed"));
  const health=await fetch(endpoint+"health");
  assert.equal(health.status,503);
  assert.deepEqual(await health.json(),{error:"Database unavailable"});
});

test("migrating the original room schema preserves an active table",async t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(await readFile(new URL("drizzle/0000_rooms.sql",import.meta.url),"utf8"));
  db.prepare("INSERT INTO rooms(code,owner,epoch,seen) VALUES(?,?,?,?)").run(code,owner,epoch,10);
  db.prepare("INSERT INTO links(code,epoch,id,seen,sent) VALUES(?,?,'host',?,?)").run(code,epoch,10,7);
  db.exec(await readFile(new URL("drizzle/0001_closed.sql",import.meta.url),"utf8"));
  const row=db.prepare("SELECT owner,closed,sent FROM rooms JOIN links USING(code,epoch)").get();
  assert.deepEqual({...row},{owner,closed:0,sent:7});
});
