// Offline edge cases. All HTTP requests and WebSockets are test doubles.
import test from 'node:test';
import assert from 'node:assert/strict';
import {client,signal,names} from './client.mjs';
import {transport} from './source.mjs';

const status = c => ({ws:c.ws.readyState,status:c.state.status,saved:!!c.api.saved(c.code)});
const healthy = {ws:1,status:'ready',saved:true};

for (const n of [64,65]) test('Correlation boundary: first lost ACK returns 403 at '+n+' reactions',async()=>{
  const c=await client();
  c.ws.autoSync=true;
  assert.equal(c.api.react('clap'),true);
  const first=c.frames()[0];
  await c.tick(1400);
  assert.deepEqual(c.posts()[0].body,first);
  c.posts()[0].reply({error:'reaction refused'},403);
  await c.tick(1100);
  for(let i=1;i<n;i++) {
    assert.equal(c.api.react('like'),true);
    c.ws.ack(c.frames().at(-1));
    if(i<n-1) await c.tick(2500);
  }
  assert.equal(new Set(c.frames().map(r=>r.rid)).size,n);
  assert.deepEqual(status(c),healthy);
  c.ws.ack(first,{status:403,error:'reaction refused'});
  await c.tick();
  assert.deepEqual(status(c),healthy);
});

for (const ms of [1399,1400,1401,2899,2900,2901]) test('ACK arrives at '+ms+' ms: at most one replay and one local echo', async()=>{
  const c=await client();
  c.api.react('heart');
  await c.tick(ms);
  c.ws.ack(c.frames()[0]);
  if(ms>=1400) c.posts()[0].reply();
  await c.tick(3000-ms);
  assert.equal(c.posts().length,ms<1400?0:1);
  assert.equal(c.frames().length,1);
  assert.deepEqual(c.received,[{seat:0,id:'heart'}]);
  assert.deepEqual(status(c),healthy);
});

for(const mode of ['pagehide','offline','ij-network','ij-resume']) test('No replay into a new network epoch on '+mode,async()=>{
  const c=await client(), previous=c.ws;
  c.api.react('clap');
  await c.tick(1399);
  c.events.emit(mode);
  if(mode==='pagehide') c.events.emit('pageshow',{persisted:true});
  if(mode==='offline') c.events.emit('online');
  await c.poll(c.snapshot({revision:2}),0);
  await c.ws.open();
  previous.ack(c.frames()[0],{status:403,error:'old response'});
  previous.push({reaction:signal()});
  await c.tick(1501);
  assert.deepEqual(status(c),healthy);
  assert.equal(c.posts().length,0);
  assert.deepEqual(c.received,[{seat:0,id:'clap'}]);
});

for (const change of ['match','seat','permission']) test('Pause HTTP failover when '+change+' changes',async()=>{
  const c=await client({socket:false});
  assert.equal(c.api.react('wow'),true);
  const options=change==='match'?{match:2}:change==='seat'?{extra:{seat:2}}:{extra:{reactions:false}};
  await c.poll(c.snapshot({revision:2,...options}));
  await c.tick(519);
  c.posts()[0].fail();
  await c.tick(2);
  assert.equal(c.posts().length,1);
  assert.equal(c.state.status,'ready');
});

test('Four clients send the same ID at the same time: no cross-sender filtering',async()=>{
  const table=await Promise.all(names.map((_,viewer)=>client({viewer})));
  for(const c of table) assert.equal(c.api.react('wow'),true);
  for(const c of table){
    c.ws.ack(c.frames()[0]);
    const packets=[3,1,2].map(seat=>signal({seat,id:'wow'}));
    for(const reaction of packets) c.ws.push({reaction});
    c.ws.push({unchanged:true,reactions:[...packets].reverse()});
    await c.tick();
    assert.deepEqual(c.received.map(r=>r.seat),[0,3,1,2]);
    for(const seat of [0,1,2,3]) assert.equal(c.ui.bubble(seat)?.dataset.emote,'wow');
  }
});

test('4 simultaneous senders, independent ACK loss and duplicate frames, 24 rounds',async()=>{
  const table=await Promise.all(names.map((_,viewer)=>client({viewer})));
  for(const c of table)c.ws.autoSync=true;
  for(let round=0;round<24;round++) {
    const at=5000+round*2500;
    const target=names.map((_,s)=>(s+1+(round%3))%4);
    for(const [s,c] of table.entries()){
      const offset=c.state.view.players.findIndex(p=>p.name===names[target[s]]);
      c.ui.choose(offset,'thanks');
      if((s+round)%3!==0)c.ws.ack(c.frames().at(-1));
    }
    await Promise.all(table.map(c=>c.tick(1401)));
    for(const [s,c] of table.entries()){
      if((s+round)%3===0){
        const replay=c.posts().at(-1);
        assert.deepEqual(replay.body,c.frames().at(-1));
        replay.reply();
        c.ws.ack(c.frames().at(-1));
      }
    }
    for(const [v,c] of table.entries()) {
      const incoming=[];
      for(let i=0;i<4;i++){
        const s=(round+v+i)%4;
        const seat=c.state.view.players.findIndex(p=>p.name===names[s]);
        const reaction=signal({at,seat,id:table[s].frames().at(-1).id});
        c.ws.push({reaction});
        incoming.unshift(reaction);
      }
      c.ws.push({unchanged:true,reactions:incoming});
      assert.equal(c.received.length,4*(round+1));
      for(let s=0;s<4;s++){
        const speaker=c.state.view.players.findIndex(p=>p.name===names[s]);
        assert.equal(c.ui.bubble(speaker)?.textContent,'Спасибо, '+names[target[s]]+'!');
      }
    }
    await Promise.all(table.map(c=>c.tick(1099)));
  }
  assert.equal(table.flatMap(c=>c.posts()).length,32);
});

test('A matching rid from HTTPS contains an explicit refusal: no third route',async()=>{
  const c=await client();
  c.api.react('fire');
  await c.tick(1400);
  c.posts()[0].reply({error:'cooldown'},429);
  c.ws.ack(c.frames()[0],{error:'cooldown',status:429});
  await c.tick(1600);
  assert.deepEqual(status(c),healthy);
  assert.equal(c.posts().length,1);
  assert.deepEqual(c.received,[{seat:0,id:'fire'}]);
});

test('WS outruns HTTP poll, reply from previous match cannot leak through',async()=>{
  const c=await client();
  c.ws.drop();
  await c.poll({unchanged:true},100);
  for(let i=0;i<4;i++) await c.poll({unchanged:true});
  await c.tick(880);
  const old=c.posts('sync').at(-1);
  await c.ws.open(c.snapshot({revision:2,match:2}));
  old.reply({unchanged:true,reactions:[signal(),signal({match:2,seat:2})]});
  await c.tick();
  assert.equal(c.state.room.matchNumber,2);
  assert.equal(c.received.length,0);
});

test('Older reaction and older room both lose to current state',async()=>{
  const c=await client();
  c.ws.push(c.snapshot({match:2,revision:3,reactions:[signal({match:2,at:9000})]}));
  c.ws.push(c.snapshot({match:2,revision:2,reactions:[signal({match:2,at:8000})]}));
  c.ws.push(c.snapshot({match:1,revision:1,reactions:[signal({match:1,at:50000})]}));
  assert.equal(c.state.room.revision,3);
  assert.equal(c.state.room.matchNumber,2);
  assert.deepEqual(c.received,[{seat:1,id:'clap'}]);
});

test('Defensive contract: inconsistent equal-revision snapshot cannot undo a rematch',async()=>{
  const c=await client();
  c.ws.push(c.snapshot({match:2,revision:2}));
  c.ws.push(c.snapshot({match:1,revision:2,reactions:[signal()]}));
  await c.tick();
  assert.deepEqual({match:c.state.room.matchNumber,events:c.received},{match:2,events:[]});
});

test('Defensive contract: far-future timestamp must not suppress all later valid reactions',async()=>{
  const c=await client();
  const now=1700000000000;
  c.ws.push({now,reaction:signal({at:Number.MAX_SAFE_INTEGER,id:'laugh'})});
  c.ws.push({now,reaction:signal({at:now,id:'fire'})});
  await c.tick();
  assert.deepEqual(c.received,[{seat:1,id:'fire'}]);
});

test('Client visibility: a hidden-tab arrival is consumed even if replayed on wake',async()=>{
  const c=await client();
  c.ui.document.hidden=true;
  c.ui.document.emit('visibilitychange');
  c.ws.push({reaction:signal()});
  assert.equal(c.ui.bubble(1),undefined);
  c.ui.document.hidden=false;
  c.ui.document.emit('visibilitychange');
  await c.poll(c.snapshot({revision:2,reactions:[signal()]}),0);
  await c.ws.open();
  assert.deepEqual(c.received,[{seat:1,id:'clap'}]);
  assert.equal(c.ui.bubble(1),undefined);
});

if(transport) test('HTTPS hedged sync: first successful result cancels its competitor',async()=>{
  const c=await client({socket:false});
  await c.tick(1530);
  const [direct,relay]=c.posts('sync');
  assert.equal(direct.body.rid,relay.body.rid);
  relay.reply({unchanged:true,reactions:[signal({id:'fire'})]});
  await c.tick();
  assert.equal(direct.options.signal.aborted,true);
  direct.reply({unchanged:true,reactions:[signal({seat:2,id:'heart'})]});
  await c.tick();
  assert.deepEqual(c.received,[{seat:1,id:'fire'}]);
});
