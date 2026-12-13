import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";
import {fileURLToPath} from "node:url";
import {setTimeout as wait} from "node:timers/promises";
import {serveRelay} from "./local-worker.mjs";

const root = new URL("../trick-table/",import.meta.url);
const origin = "https://valdrmarr.github.io";

async function fixture(t) {
  const service=await serveRelay(origin);
  t.after(service.close);
  return service.url;
}

async function client(t,endpoint,storage=new Map()) {
  const handlers={};
  const context=vm.createContext({
    crypto,console,URL,clearTimeout,setTimeout,TextEncoder,
    document:{currentScript:{src:origin+"/trick-table/rooms.js?v=0.5.0",dataset:{relay:endpoint}}},
    location:new URL(origin+"/trick-table/?v=old&friends=1"),
    navigator:{onLine:true},
    sessionStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)||null,removeItem:k=>storage.delete(k)},
    addEventListener(type,fn){handlers[type]=fn;}
  });
  context.window=context;
  for (const file of ["engine.js","net-game.js","rooms.js"]) {
    const url=new URL(file,root);
    vm.runInContext(await readFile(url,"utf8"),context,{
      filename:fileURLToPath(url),importModuleDynamically:vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER
    });
  }
  const rooms=context.TableRooms;
  const state={rooms,storage,game:vm.runInContext("JokerGame",context),close:()=>handlers.pagehide()};
  t.after(state.close);
  rooms.on(update=>{
    Object.assign(state,update);
    for (const visible of [update.view,...update.events.map(event=>event.state)].filter(Boolean)) {
      if (visible.players.slice(1).some(p=>p.hand.some(Boolean))) state.leak=true;
    }
  });
  return state;
}
async function until(condition, message, timeout=10000) {
  const limit=Date.now()+timeout;
  while (!condition()) {
    if (Date.now()>limit) assert.fail(message);
    await wait(35);
  }
}

test("four clients join by code/link, take turns, and restore seats without showing other hands",async t=>{
  const url=await fixture(t);
  let [host,guest,third,fourth]=await Promise.all(Array.from({length:4},()=>client(t,url)));
  const setup={name:"Влад",format:"pairs",difficulty:"pro",penalty:800,deckId:"atlas"};
  const room=await host.rooms.create(setup);
  assert.match(room.code,/^R[A-Z2-9]{8}$/);
  assert.equal(room.inviteLink,origin+"/trick-table/?room="+room.code+"&v=0.5.0");
  await guest.rooms.join({name:"Вова",code:room.inviteLink});
  assert.equal(guest.room.seat,2);
  assert.equal(guest.room.deckId,"atlas");
  assert.equal(guest.room.penalty,800);
  await Promise.all([third.rooms.join({name:"Шота",code:room.code.toLowerCase()}),
    fourth.rooms.join({name:"Олег",code:room.code})]);
  await until(()=>host.room.seats.every(person=>person?.online),"Missing player");
  const extra=await client(t,url);
  await assert.rejects(extra.rooms.join({name:"Ещё один",code:room.code}),/заняты/);
  const clients=[host,guest,third,fourth].sort((a,b)=>a.room.seat-b.room.seat);
  const checkUpdated=()=>clients.every(c=>c.room?.gameRevision===host.room.gameRevision);
  await host.rooms.start();
  await until(checkUpdated,"Missing lottery");
  assert.equal(guest.view.players[0].name,"Вова");
  assert.equal(guest.view.deckId,"atlas");
  assert.equal(guest.view.penalty,800);
  assert.equal(guest.view.difficulty,"pro");
  await assert.rejects(guest.rooms.act({type:"next"}),/хозяин/);
  await host.rooms.act({type:"next"});
  if (host.view.phase==="reveal") await host.rooms.act({type:"next"});
  await until(checkUpdated,"Missing deal");
  const hands=clients.flatMap(c=>c.view.players[0].hand.map(card=>card.id));
  assert.equal(hands.length,36);
  assert.equal(new Set(hands).size,36);
  assert.ok(clients.every(c=>!c.leak));
  const other=clients.find(c=>c.room.seat!==host.view.turn&&!c.room.host);
  await assert.rejects(other.rooms.act({type:"bid",amount:1}),/другого игрока/);
  for (let i=0; i<4; i++) {
    await clients[host.view.turn].rooms.act({type:"bid",amount:1});
    await until(checkUpdated,"Missed successful bid");
  }
  const first=clients[host.view.turn];
  const foreign=clients[(host.view.turn+1)%4].view.players[0].hand[0];
  await assert.rejects(first.rooms.act({type:"play",cardId:foreign.id}),/Недопустимое/);
  const lead=first.view.players[0].hand.find(card=>card.suit!==-1);
  const revision=first.room.gameRevision;
  await first.rooms.act({type:"play",cardId:lead.id});
  await until(checkUpdated,"Missed played card");
  assert.ok(clients.every(c=>c.view.trick.length===1 && c.view.trick[0].card.id===lead.id));
  await assert.rejects(first.rooms.act({type:"play",cardId:lead.id},revision),/обновился/);
  const cards=guest.view.players[0].hand.map(card=>card.id).join(",");
  guest.close();
  guest=await client(t,url,guest.storage);
  await guest.rooms.resume();
  clients[2]=guest;
  assert.equal(guest.room.seat,2);
  assert.equal(guest.view.players[0].hand.map(card=>card.id).join(","),cards);
  host.close();
  host=await client(t,url,host.storage);
  await host.rooms.resume();
  clients[0]=host;
  await until(()=>host.room.seats.every(person=>person?.online)&&clients.every(c=>c.status==="ready"),"Room did not recover");
  assert.equal(guest.view.players[0].hand.map(card=>card.id).join(","),cards);
  await guest.rooms.leave();
  await until(()=>!host.room.seats[2],"Seat not released");
  await host.rooms.leave();
  await until(()=>third.status==="offline"&&fourth.status==="offline","Host close not delivered");
});

test("retries are idempotent and only the authenticated addressee sees a packet", async t=>{
  const url=await fixture(t);
  const code="RABCDEFGH",epoch="a".repeat(32);
  async function post(route, token, host, packet={}) {
    const response=await fetch(url+"/v1/"+route,{
      method:"POST",headers:{Origin:origin,Authorization:"Bearer "+token.repeat(32),"Content-Type":"application/json"},
      body:JSON.stringify({code,host,epoch,ack:0,out:[],...packet})
    });
    return {status:response.status,...await response.json()};
  }
  assert.equal((await post("open","a",true)).status,200);
  assert.equal((await post("open","c",true)).status,409);
  await post("open","b",false);
  const {guests}=await post("sync","a",true);
  await post("open","c",false);
  const packet={out:[{seq:1,to:guests[0],raw:"seat-1"}]};
  await post("sync","a",true,packet);
  assert.deepEqual((await post("sync","c",false)).mail,[]);
  const returned=await post("sync","b",false);
  assert.deepEqual(returned.mail.map(m=>m.payload),["seat-1"]);
  await post("sync","b",false,{ack:returned.mail[0].id,purge:true});
  await post("sync","a",true,packet);
  assert.deepEqual((await post("sync","b",false)).mail,[]);
  assert.equal((await post("sync","b",false,packet)).status,400);
});

test("a full online match keeps both score sheets in sync across a late reload", {timeout:90000}, async t=>{
  // Only shorten the idle gap between polls. All action deadlines, message
  // framing, fetch calls, SQLite writes and per-seat projections stay real.
  const original=globalThis.setTimeout;
  t.mock.method(globalThis,"setTimeout",(fn,ms,...args)=>
    original(fn,fn.name==="sync" && ms<1100 ? 12 : ms,...args));
  const url=await fixture(t);
  const host=await client(t,url);
  let guest=await client(t,url);
  const {code}=await host.rooms.create({name:"Влад",difficulty:"novice",penalty:1000,deckId:"russian"});
  await guest.rooms.join({name:"Алан",code});
  await host.rooms.start();
  let actions=0, reloaded=false;
  for (;;) {
    const deadline=Date.now()+6500;
    while (guest.room?.gameRevision!==host.room.gameRevision || guest.pending) {
      if (Date.now()>deadline) assert.fail("Lost sync at action "+actions+" "+guest.error);
      await wait(2);
    }
    const table=host.view;
    assert.equal(guest.view.phase,table.phase);
    assert.equal(guest.view.history.length,table.history.length);
    assert.ok(!guest.leak && !host.leak);
    if (table.phase==="end") break;
    if (!reloaded && table.history.length===18) {
      guest.close();
      guest=await client(t,url,guest.storage);
      await guest.rooms.resume();
      reloaded=true;
      continue;
    }
    assert.ok(++actions<900);
    const actor=table.turn===1 ? guest : host;
    const view=actor.view;
    let action;
    if (view.phase==="bid") action={type:"bid",amount:actor.game.legalBids(view)[0]};
    else if (view.phase==="trump") action={type:"trump",suit:2};
    else if (view.phase==="play") {
      const card=actor.game.legalCards(view)[0];
      action={type:"play",cardId:card.id};
      if (card.suit===-1) {
        action.mode="high";
        if (!view.trick.length) action.suit=1;
      }
    } else action={type:"next"};
    // Keep requests inside the same rate limit used by ordinary players.
    if (actor===guest) await wait(120);
    await actor.rooms.act(action);
  }
  assert.ok(reloaded);
  assert.equal(guest.view.history.length,20);
  for (let i=0;i<20;i++) {
    const a=host.view.history[i], b=guest.view.history[i];
    for (let seat=0;seat<4;seat++) {
      assert.equal(a.players[seat].points,b.players[(seat+3)%4].points);
    }
    const cards=deal=>deal.tricks.flatMap(trick=>trick.cards.map(p=>p.card.id)).join(",");
    assert.equal(cards(a),cards(b));
    assert.equal(a.tricks.length,9);
  }
  await host.rooms.leave();
});
