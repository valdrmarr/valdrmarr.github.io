// Offline: IJ_SERVER_ROOT=/path/to/server node --test tests/ij-mobile-network.test.mjs
// Set IJ_MOBILE_DEALS=20 for a complete match, with the same disruptions.
// Each phone runs the shipped client and its own timers, storage and network
// listeners. Only the transports, clock and Durable Object context are local fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';

const root=process.env.IJ_SERVER_ROOT || fileURLToPath(new URL('../../srv/',import.meta.url));
const skip=!process.env.IJ_SERVER_ROOT && !existsSync(join(root,'server-table.mjs'))
  && 'Set IJ_SERVER_ROOT to the server checkout';
const server=path=>import(pathToFileURL(join(root,path)));
const scripts=['game/engine.js','game/net-game.js','transport.js','game/rooms.js','game/server-rooms.js']
  .map(name=>readFileSync(new URL('../iron-joker/'+name,import.meta.url),'utf8')).join('\n');
const dataset={tables:'https://tables.invalid',relay:'https://relay.invalid',invite:'https://game.invalid/'};
const names=['Алан','Борис','Вадим','Георгий'];
const plain=x=>JSON.parse(JSON.stringify(x));

function clock(t) {
  let now=1700000000000,serial=0,seed=7164;
  const queue=new Map();
  t.mock.method(Date,'now',()=>now);
  t.mock.method(Math,'random',()=> (seed=seed*16807%2147483647)/2147483647);
  t.mock.method(globalThis,'fetch',async()=>assert.fail('Network disabled'));
  function after(ms,fn) {
    queue.set(++serial,{at:now+ms,fn});
    return serial;
  }
  const cancel=id=>queue.delete(id);
  async function until(done,label,max=25000) {
    const deadline=now+max;
    for(let i=0;i<2500;i++){
      // Flush promises, including Response.json() and client command callbacks.
      await new Promise(resolve=>setImmediate(resolve));
      if(done())return;
      const [id,job]=[...queue].sort((a,b)=>a[1].at-b[1].at)[0]||[];
      assert.ok(job && job.at<=deadline,'Virtual timeout: '+label);
      queue.delete(id);
      now=job.at;
      await job.fn();
    }
    assert.fail('Unbounded retry loop: '+label);
  }
  async function run(promise,label,max) {
    let result;
    promise.then(value=>{result={value}},error=>{result={error}});
    await until(()=>!!result,label,max);
    if(result.error)throw result.error;
    return result.value;
  }
  const wait=ms=>run(new Promise(resolve=>after(ms,resolve)),'delay',ms);
  return {after,cancel,until,run,wait};
}

async function tableFixture(t) {
  const [{ServerTable},{reactionStore},{TableNetGame}]=await Promise.all([
    server('server-table.mjs'),server('test/fixtures/reaction-store.mjs'),server('server-rules.mjs')
  ]);
  const time=clock(t);
  const peers=[],store=reactionStore();
  let alarm;
  const table=new ServerTable({getWebSockets:()=>peers,storage:{kv:store.kv,setAlarm(at){
    time.cancel(alarm);
    alarm=time.after(Math.max(1,at-Date.now()),()=>table.alarm());
  }}});
  // Model the service's commit gate, including a failed write before the
  // underlying table is touched. Recovery moves the deadline, not the turn.
  const service={
    cutTcp(){table.unreachable=true;for(const b of clients)b.socket.fail()},
    listen(){table.unreachable=false},
    pause(){table.unavailableSince=Date.now();time.cancel(alarm)},
    async restore(){
      const elapsed=Date.now()-table.unavailableSince;
      table.unavailableSince=0;
      const state=store.kv.get('match');
      state.due+=elapsed;
      for(const member of state.members){
        for(const [tab,expiry] of Object.entries(table.visits(member)))
          table.mark(member,tab,expiry+elapsed,Date.now());
      }
      await table.persist(state,Date.now());
      return elapsed;
    },
    commit:p=>table.execute(store.match.code,p)
  };
  const clients=names.map((_,i)=>phone(i,time,table,peers));
  for(const [i,b] of clients.entries()){
    const p=i===0?b.api.create({name:names[i]}):b.api.join({name:names[i],code:store.match.code});
    await time.run(p,'admission '+i);
    await time.until(b.connected,'subscribe '+i);
  }
  const ids=store.match.members.map(m=>m.id);
  await time.run(clients[0].api.start(),'start');
  const current=b=>b.state.status==='ready' && !b.state.pending &&
    b.state.room.gameRevision===store.match.gameRevision;
  async function check(excluded) {
    const online=clients.filter(b=>b!==excluded);
    await time.until(()=>online.every(current),'all connected players reach game revision '+store.match.gameRevision,6000);
    assert.deepEqual(store.match.members.map(m=>m.id),ids,'four original seats');
    for(const b of online){
      const {room,view}=b.state;
      assert.equal(room.seat,b.index);
      assert.equal(room.matchNumber,1);
      assert.equal(view.players[0].name,names[b.index]);
      assert.deepEqual(plain(view),plain(TableNetGame.view(store.match.game,b.index)),
        'private view and rotated score sheet for seat '+b.index);
      assert.ok(view.players.slice(1).every(p=>p.hand.every(c=>c===null)));
    }
  }
  return {time,store,clients,check,service};
}

function phone(index,time,table,peers,storage=new Map()) {
  const listeners=new Map();
  const b={index,sockets:[],requests:[],dropped:[],automatic:0,staleCloses:0,errors:[],reactions:[]};
  const listen=(name,fn)=>listeners.set(name,[...(listeners.get(name)||[]),fn]);
  const dispatch=name=>listeners.get(name)?.forEach(fn=>fn({type:name}));
  const connection={type:'wifi',addEventListener:listen};
  const navigator={onLine:true,connection};
  let serial=index;
  // Distinct directional delays and changing RTT, in milliseconds.
  const lag=()=> (connection.type==='wifi'?22:95)+((++serial*17)%29);
  b.online=value=>{navigator.onLine=value;dispatch(value?'online':'offline')};
  b.change=type=>{connection.type=type;dispatch('change')};
  b.suspend=()=>dispatch('pagehide');
  b.reopen=()=>phone(index,time,table,peers,storage);
  function record(transport,raw){
    const p=JSON.parse(raw);
    b.requests.push({transport,p,at:Date.now()});
    return p;
  }
  function rejection(p) {
    if(!table.unavailableSince && !(b.rejectNextMove && p.op==='act'))return null;
    b.rejectNextMove=false;
    return {rid:p.rid,status:503,error:'Пауза сервера',retryAfterMs:1000,pausedService:true};
  }
  function fetch(url,options) {
    const {body,signal}=options;
    const route=url.origin===dataset.tables?'direct':'relay';
    const p=record(route,body);
    return new Promise((resolve,reject)=>{
      const lost=()=>reject(Error('unreachable'));
      signal.addEventListener('abort',lost,{once:true});
      time.after(lag(),async()=>{
        if(signal.aborted || !navigator.onLine || table.unreachable || (route==='direct' && b.directDown))return lost();
        const refusal=rejection(p);
        const r=refusal ? Response.json(refusal,{status:503,headers:{'Retry-After':'1'}})
          : await table.fetch(new Request(url,{method:'POST',body,headers:options.headers}));
        time.after(lag(),()=>{if(navigator.onLine)resolve(r);else lost()});
      });
    });
  }
  class Socket {
    constructor(url){
      b.sockets.push(this);
      b.socket=this;
      this.readyState=0;
      const client=this;
      this.peer={
        readyState:0,attachment:{code:new URL(url).pathname.split('/').pop()},
        serializeAttachment(a){this.attachment=structuredClone(a)},
        deserializeAttachment(){return structuredClone(this.attachment)},
        send(raw){
          const packet=JSON.parse(raw);
          if(packet.reaction && b.missReaction){b.missReaction=false;return;}
          if(packet.rid && packet.rid===b.dropRid){
            b.dropped.push(packet.rid);b.dropRid=null;
            return;
          }
          // Preserve frame order within a socket even if another response
          // has a shorter transit time. A stale callback may outlive close.
          this.arrival=Math.max(this.arrival||0,Date.now()+lag());
          time.after(this.arrival-Date.now(),()=>client.onmessage({data:raw}));
        },
        close(code){
          if(client.readyState===3)return;
          this.readyState=client.readyState=3;
          time.after(lag(),()=>client.onclose({code}));
        }
      };
      time.after(2*lag(),()=>{
        if(this.readyState!==0)return;
        if(b.wsDown || table.unreachable || !navigator.onLine)return this.fail();
        peers.push(this.peer);
        this.peer.readyState=this.readyState=1;
        this.onopen();
      });
    }
    close(){
      if(this.readyState===3)return;
      this.readyState=this.peer.readyState=3;
      if(!this.peer.attachment.subscribed)return;
      const delay=b.closeDelay||lag();
      b.closeDelay=null;
      time.after(delay,async()=>{
        if(b.socket!==this)b.staleCloses++;
        if(!table.unavailableSince && !table.unreachable)await table.webSocketClose(this.peer);
      });
    }
    fail(){this.close();this.onclose({code:1006});}
    send(raw){
      const p=record('ws',raw);
      if(p.op===b.loseAck){b.dropRid=p.rid;b.loseAck=null;}
      const delay=lag();
      this.arrival=Math.max(this.arrival||0,Date.now()+delay);
      time.after(this.arrival-Date.now(),async()=>{
        if(this.readyState!==1 || !navigator.onLine)return;
        const refusal=rejection(p);
        if(refusal)this.peer.send(JSON.stringify(refusal));
        else await table.webSocketMessage(this.peer,raw);
      });
    }
  }
  const env={
    URL,Date,crypto:webcrypto,AbortController,console,navigator,fetch,WebSocket:Socket,
    Math:Object.assign(Object.create(Math),{random:()=>.5}),location:new URL(dataset.invite),
    addEventListener:listen,document:{addEventListener:listen,querySelector:()=>({dataset})},
    setTimeout:(fn,ms=0)=>time.after(ms,()=>{fn()}),clearTimeout:time.cancel,
    ClubStore:{get length(){return storage.size},key:i=>[...storage.keys()][i],
      getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
  };
  env.window=env;
  const {api,rules}=runInNewContext(scripts+'\n;({api:window.TableRooms,rules:JokerGame})',env);
  b.api=api;
  b.connected=()=>api.socketDiagnostics()?.state==='online';
  api.onReaction(event=>b.reactions.push({seat:event.seat,id:event.id}));
  api.onReactionError(error=>b.errors.push(error));
  api.on(state=>{
    if(state.error && state.status!=='reconnecting')b.errors.push(state.error);
    if(state.room && b.state?.room && state.room.gameRevision<b.state.room.gameRevision)b.errors.push('revision rollback');
    b.automatic+=state.events.filter(e=>e.automatic).length;
    b.state=state;
  });
  b.move=()=>{
    const g=b.state.view;
    assert.equal(g.turn,0,'only the phone whose turn it is can act');
    if(g.phase==='bid')return api.act({type:'bid',amount:rules.legalBids(g).at(-1)});
    if(g.phase==='trump')return api.act({type:'trump',suit:1});
    const card=rules.legalCards(g)[0];
    return api.act({type:'play',cardId:card.id,...(card.suit<0?{mode:'high',...(!g.trick.length?{suit:1}:{})}:{})});
  };
  return b;
}

test('four phones: changing networks, timed-out move receipt, HTTPS fallback and scores',{skip},async t=>{
  const deals=Number(process.env.IJ_MOBILE_DEALS||1);
  assert.ok(Number.isInteger(deals) && deals>=1 && deals<=20);
  const {time,store,clients,check}=await tableFixture(t);
  let cards=0,actions=0;
  while(store.match.game.history.length<deals){
    const {game:g,gameRevision:revision}=store.match;
    if(!Number.isInteger(g.turn)){
      await time.until(()=>store.match.gameRevision>revision,'server alarm');
      continue;
    }
    await check();
    const actor=clients[g.turn];
    const play=g.phase==='play';
    if(play)cards++;
    actions++;
    if(play && cards===1){
      // Drop only the ACK. The move must already be committed before a
      // retry runs. HTTPS must carry the original ID, revision and action.
      actor.loseAck='act';
      const move=actor.move();
      await time.until(()=>actor.dropped.length>0,'commit before lost ACK');
      assert.equal(store.match.gameRevision,revision+1);
      await time.run(move,'HTTPS duplicate');
      const replay=actor.requests.filter(x=>x.p.rid===actor.dropped[0]);
      assert.deepEqual(replay.map(x=>x.transport),['ws','direct']);
      assert.deepEqual(replay[0].p,replay[1].p);
      assert.ok(replay[1].at-replay[0].at>=1900);
      await time.until(actor.connected,'recover push after ACK timeout');
    }else if(play && cards===2){
      // Switch paths after the commit and before the old radio receives
      // its reply. A delayed close from Wi-Fi must not evict the new socket.
      actor.closeDelay=900;
      const move=actor.move();
      await time.until(()=>store.match.gameRevision===revision+1,'handover after commit');
      assert.equal(actor.state.pending,true);
      actor.change('cellular');
      await time.run(move,'interrupted command');
      await time.until(actor.connected,'cellular subscription');
      await time.wait(950);
      assert.ok(actor.staleCloses>0);
      assert.ok(actor.connected());
      const fresh=actor.requests.findLast(x=>x.p.fresh===1);
      assert.equal(fresh.transport,'direct');
      assert.equal(fresh.p.full,1);
      assert.equal(fresh.p.known,undefined);
    }else if(play && cards===3){
      const offline=clients[(g.turn+1)%4];
      offline.online(false);
      const count=offline.requests.length;
      await time.run(actor.move(),'play while another client is offline');
      await time.wait(3400);
      assert.equal(offline.requests.length,count);
      assert.equal(offline.state.room.gameRevision,revision);
      await check(offline);
      offline.online(true);
      await time.until(offline.connected,'recover a missed move without losing the seat');
    }else if(play && cards===5){
      actor.wsDown=actor.directDown=true;
      actor.socket.fail();
      const start=actor.requests.length;
      await time.until(()=>actor.requests.slice(start).some(x=>x.transport==='relay' && x.p.op==='sync'),'relay poll');
      await time.wait(1250);
      assert.equal(actor.connected(),false);
      await time.run(actor.move(),'relay-only move');
      assert.ok(actor.requests.slice(start).some(x=>x.transport==='relay' && x.p.op==='act'));
      actor.wsDown=actor.directDown=false;
      await time.until(actor.connected,'restore WebSocket');
    }else{
      await time.run(actor.move(),'ordinary move');
    }
    assert.equal(store.match.gameRevision,revision+1,'one transition per accepted command');
    await check();
    assert.ok(actions<=42*deals);
  }
  await check();
  assert.equal(cards,36*deals);
  assert.ok(store.match.game.history.every(row=>row.tricks.length===9));
  if(deals===20)assert.equal(store.match.game.phase,'end');
  for(const b of clients){
    assert.equal(b.state.view.history.length,deals);
    assert.equal(b.state.view.players[0].hand.length,0);
    assert.equal(b.automatic,0);
    assert.deepEqual(b.errors,[]);
  }
  t.diagnostic(JSON.stringify({deals,cards,actions,scores:store.match.game.players.map(x=>x.points),
    subscriptions:clients.map(x=>x.api.socketDiagnostics().subscriptions)}));
});

async function firstTurn({time,store,clients,check}) {
  while(store.match.game.phase!=='play'){
    const {game:g,gameRevision}=store.match;
    if(Number.isInteger(g.turn)){
      await check();
      await time.run(clients[g.turn].move(),'bidding');
    }else{
      await time.until(()=>store.match.gameRevision>gameRevision,'advance to bidding');
    }
  }
  await check();
  return clients[store.match.game.turn];
}

test('unconfirmed move waits offline, timeout plays once, seat comes back without replay',{skip},async t=>{
  const f=await tableFixture(t);
  const {time,store,check,clients}=f;
  const actor=await firstTurn(f);
  const {gameRevision,due}=store.match;
  const move=actor.move();
  actor.online(false); // Radio fails while the command is still in flight.
  assert.equal(actor.state.pending,true);
  await time.wait(200);
  assert.equal(store.match.gameRevision,gameRevision);
  assert.equal(store.match.due,due);
  assert.equal(actor.state.status,'reconnecting');
  await time.until(()=>store.match.gameRevision>gameRevision,'one automatic move');
  await time.wait(3800);
  await check(actor);
  assert.equal(store.match.gameRevision,gameRevision+1);
  assert.equal(store.match.game.players[actor.index].hand.length,8);
  assert.equal(store.match.game.trick.length,1);
  for(const b of clients)if(b!==actor)assert.equal(b.automatic,1);
  assert.equal(actor.state.pending,true);
  actor.online(true);
  await time.run(move,'reconcile after server timeout');
  await time.until(actor.connected,'restore after a missed deadline');
  await check();
  assert.equal(actor.requests.filter(x=>x.p.op==='act' && x.p.revision===gameRevision).length,1);
  assert.equal(actor.state.view.players[0].hand.length,8);
  assert.equal(actor.state.room.seats[actor.index].online,true);
  assert.equal(actor.state.pending,false);
  assert.deepEqual(actor.errors,[]);
});

test('all phones offline past their leases, paused table resumes without duplicate actions',{skip},async t=>{
  const f=await tableFixture(t);
  const {time,store,clients,check}=f;
  await firstTurn(f);
  for(const b of clients)b.online(false);
  await time.until(()=>store.match.paused,'server pauses after the last lease expires');
  const frozen=structuredClone(store.match.game);
  await time.wait(60000);
  assert.deepEqual(store.match.game,frozen);
  assert.equal(store.match.due,null);
  for(const b of clients)b.online(true);
  await time.until(()=>clients.every(b=>b.connected()),'four simultaneous subscriptions');
  await check();
  assert.equal(store.match.paused,false);
  assert.deepEqual(store.match.game,frozen);
  assert.ok(store.match.due>Date.now());
  const {gameRevision,game}=store.match;
  await time.run(clients[game.turn].move(),'first manual action after total disconnect');
  await check();
  assert.equal(store.match.gameRevision,gameRevision+1);
  for(const b of clients)assert.deepEqual(b.errors,[]);
});

test('lost reaction ACK and one lost push recover once per seat without tearing down WSS',{skip},async t=>{
  const f=await tableFixture(t);
  const {time,store,clients,check}=f;
  const sender=await firstTurn(f);
  const receiver=clients[(sender.index+1)%4];
  const {gameRevision}=store.match;
  sender.loseAck='react';
  receiver.missReaction=true;
  assert.ok(sender.api.react('wow'));
  await time.until(()=>sender.dropped.length>0,'dropped acknowledgement');
  assert.equal(receiver.missReaction,false);
  assert.equal(receiver.reactions.length,0);
  await time.wait(3850);
  await check();
  const replay=sender.requests.filter(x=>x.p.rid===sender.dropped[0]);
  assert.deepEqual(replay.map(x=>x.transport),['ws','direct']);
  assert.deepEqual(replay[0].p,replay[1].p);
  assert.equal(store.reactionWrites,1);
  assert.equal(store.match.gameRevision,gameRevision);
  for(const b of clients){
    assert.equal(b.sockets.length,1);
    assert.ok(b.connected());
    assert.deepEqual(b.reactions,[{seat:(sender.index+4-b.index)%4,id:'wow'}]);
    assert.deepEqual(b.errors,[]);
  }
});

test('cold WebView restart after missing the score and the next deal restores private history',{skip},async t=>{
  const f=await tableFixture(t);
  const {time,store,clients,check}=f;
  await firstTurn(f);
  for(let card=0;card<36;card++){
    await time.until(()=>Number.isInteger(store.match.game.turn),'next card');
    await check();
    await time.run(clients[store.match.game.turn].move(),'play through the ninth trick');
  }
  await check();
  assert.equal(store.match.game.phase,'trick');
  const old=clients[2];
  old.suspend();
  await time.until(()=>store.match.game.round===1 && store.match.game.phase==='bid','score and second deal');
  assert.equal(old.state.view.history.length,0);
  assert.equal(store.match.game.history.length,1);
  // New VM, empty JS state, same persisted browser storage.
  const fresh=clients[2]=old.reopen();
  assert.equal(fresh.state.room,null);
  assert.equal(fresh.api.saved()?.code,store.match.code);
  await time.run(fresh.api.resume(),'recover seat after restart');
  await time.until(fresh.connected,'resubscribe in the new WebView');
  await check();
  assert.equal(fresh.requests[0].p.op,'resume');
  assert.equal(fresh.state.view.history[0].tricks.length,9);
  assert.equal(fresh.state.view.roundTricks.length,0);
  assert.equal(fresh.state.view.players[0].hand.length,9);
  assert.deepEqual(fresh.errors,[]);
});

function assertPaused(b,rev){
  assert.equal(b.state.status,'reconnecting');
  assert.equal(b.state.pausedService,true);
  assert.match(b.state.error,/паузе/);
  assert.equal(b.state.room.gameRevision,rev);
  assert.equal(b.state.room.turnClock,null);
  assert.equal(b.state.room.nextDealAt,null);
  assert.equal(b.api.saved().code,b.state.room.code);
  assert.equal(b.automatic,0);
}

test('503 during sync freezes all four clocks until a snapshot with a later deadline',{skip},async t=>{
  const f=await tableFixture(t);
  await firstTurn(f);
  const {time,store,clients,service,check}=f;
  const {gameRevision,due}=store.match;
  const original=clients.map(b=>b.state.room.turnClock.until);
  const rev=clients.map(b=>b.state.room.revision);
  service.pause();
  await time.until(()=>clients.every(b=>b.state.pausedService),'four explicit service pauses',4000);
  await time.wait(19000);
  assert.ok(Date.now()>due);
  for(const b of clients)assertPaused(b,gameRevision);
  const elapsed=await service.restore();
  await check();
  assert.equal(store.match.gameRevision,gameRevision);
  for(const b of clients){
    assert.equal(b.state.pausedService,false);
    assert.ok(b.state.room.revision>rev[b.index]);
    assert.equal(b.state.room.turnClock.revision,gameRevision);
    assert.ok(Math.abs(b.state.room.turnClock.until-original[b.index]-elapsed)<150);
    assert.ok(b.state.room.turnClock.until>Date.now());
    const sync=b.requests.at(-1).p;
    assert.equal(sync.op,'sync');
    assert.equal(sync.full,1);
    assert.ok(!('known' in sync));
    assert.equal(b.automatic,0);
  }
});

for(const initial of ['ws','direct'])test('paused '+initial+' move survives outage without changing its ID',{skip},async t=>{
  const f=await tableFixture(t);
  const actor=await firstTurn(f);
  const {time,store,clients,service,check}=f;
  if(initial==='direct'){
    actor.wsDown=true;
    actor.socket.fail();
  }
  const {gameRevision}=store.match;
  const attempts=()=>actor.requests.filter(x=>x.p.op==='act' && x.p.revision===gameRevision);
  service.pause();
  const move=actor.move();
  await time.until(()=>actor.state.pausedService,'503 for first card');
  assert.equal(attempts()[0].transport,initial);
  assert.match(actor.state.error,/Ход/);
  assert.equal(actor.state.pending,true);
  await assert.rejects(actor.move(),/Дождитесь/);
  await time.wait(4600);
  if(initial==='ws'){
    actor.online(false);
    actor.change('cellular');
    await time.wait(1800);
    actor.online(true);
  }
  await time.wait(16000);
  for(const b of clients)assertPaused(b,gameRevision);
  assert.equal(actor.state.pending,true);
  assert.equal(attempts().length,1);
  assert.equal(store.match.game.trick.length,0);
  assert.equal(actor.state.view.players[0].hand.length,9);
  const probes=actor.requests.filter(x=>x.p.op==='sync' && x.at>attempts()[0].at);
  assert.ok(probes.length>=5 && probes.length<25);
  for(let i=1;i<probes.length;i++)assert.ok(probes[i].at-probes[i-1].at>=1000);
  await service.restore();
  // A read succeeded, but the first write can still fail.
  actor.rejectNextMove=true;
  await time.run(move,'held card after two failures');
  await check();
  assert.equal(attempts().length,3);
  for(const {p} of attempts())assert.deepEqual(p,attempts()[0].p);
  assert.equal(store.match.gameRevision,gameRevision+1);
  assert.equal(store.match.game.trick.length,1);
  assert.equal(store.match.game.trick[0].card.id,attempts()[0].p.action.cardId);
  assert.equal(actor.state.view.players[0].hand.length,8);
  assert.equal(actor.state.pending,false);
  for(const b of clients){
    assert.equal(b.state.pausedService,false);
    assert.equal(b.automatic,0);
    assert.deepEqual(b.errors,[]);
  }
});

test('a committed move hidden by an outage is not replayed into the next turn',{skip},async t=>{
  const f=await tableFixture(t);
  const actor=await firstTurn(f);
  const {time,store,service,check}=f;
  const {gameRevision}=store.match;
  service.pause();
  const move=actor.move();
  await time.until(()=>actor.state.pausedService,'ambiguous commit');
  const attempts=()=>actor.requests.filter(x=>x.p.op==='act' && x.p.revision===gameRevision);
  await service.restore();
  await service.commit(attempts()[0].p);
  await time.run(move,'resolve with fresh snapshot');
  await check();
  assert.equal(attempts().length,1);
  assert.equal(store.match.gameRevision,gameRevision+1);
  assert.equal(actor.state.view.players[0].hand.length,8);
  assert.equal(actor.state.pending,false);
});

test('leaving explicitly during a service pause cancels the held move',{skip},async t=>{
  const f=await tableFixture(t);
  const actor=await firstTurn(f);
  const {time,store,service}=f;
  const {gameRevision}=store.match;
  service.pause();
  const move=actor.move();
  await time.until(()=>actor.state.pausedService,'park card');
  await actor.api.leave();
  await time.run(move,'cancel on explicit exit');
  // Let the best-effort away request reach the same closed write gate.
  // A successful voluntary away would legitimately ask the server for a bot.
  await time.wait(200);
  await service.restore();
  await time.wait(4500);
  assert.equal(actor.state.room,null);
  assert.equal(store.match.gameRevision,gameRevision);
  assert.equal(actor.requests.filter(x=>x.p.op==='act' && x.p.revision===gameRevision).length,1);
});

for(const committed of [false,true])test('TCP loss without 503 '+(committed?'after':'before')+' commit',{skip},async t=>{
  const f=await tableFixture(t);
  const actor=await firstTurn(f);
  const {store,clients,time,service,check}=f;
  const {gameRevision,due}=store.match;
  const attempts=()=>actor.requests.filter(x=>x.p.op==='act' && x.p.revision===gameRevision);
  if(committed)actor.loseAck='act';
  const move=actor.move();
  if(committed)await time.until(()=>actor.dropped.length>0,'commit before process exit');
  service.cutTcp();
  // TCP is gone on both routes. The browser and OS still report online.
  await time.wait(2500);
  assert.equal(store.match.gameRevision,gameRevision+Number(committed));
  assert.equal(actor.state.pending,true);
  assert.equal(actor.state.status,'reconnecting');
  assert.equal(actor.state.pausedService,false);
  assert.match(actor.state.error,/Проверяем/);
  assert.ok(Date.now()<due);
  const restart=Date.now();
  service.listen();
  await time.run(move,'automatic delivery to the restarted service');
  await check();
  await time.until(()=>clients.every(b=>b.connected()),'restore all four sockets');
  assert.equal(store.match.gameRevision,gameRevision+1);
  assert.equal(store.match.game.trick.length,1);
  assert.equal(actor.state.view.players[0].hand.length,8);
  assert.equal(actor.state.pending,false);
  // Only an uncommitted card needs a replay after availability returns.
  assert.equal(attempts().filter(x=>x.at>=restart).length,committed?0:1);
  for(const {p} of attempts())assert.deepEqual(p,attempts()[0].p);
  for(const b of clients){
    assert.equal(b.automatic,0);
    assert.deepEqual(b.errors,[]);
  }
});
