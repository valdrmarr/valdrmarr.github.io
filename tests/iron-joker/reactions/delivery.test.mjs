import test from 'node:test';
import assert from 'node:assert/strict';
import {client,signal} from './client.mjs';

const eventId = 'a'.repeat(32);
const accepted = {ok:true,reactionStatus:'accepted',eventId};
const duplicate = {...accepted,reactionStatus:'duplicate'};
const limited = retryAfterMs => ({ok:false,reactionStatus:'rate_limited',retryAfterMs});
const stale = {ok:false,reactionStatus:'stale'};
const notice = c => c.ui.document.getElementById('game').querySelector('.rx-notice');

for (const socket of [true,false]) {
  const name = socket ? 'WS' : 'HTTPS';
  test(name+' rate limit: obey retryAfterMs, keep the exact payload, echo once', async()=>{
    const c=await client({socket});
    assert.ok(c.api.react('thanks-1'));
    const request = socket ? c.frames()[0] : c.posts()[0].body;
    if (socket) c.ws.ack(request,limited(480));
    else c.posts()[0].reply(limited(480));
    await c.tick(509);
    assert.equal(c.posts().length,Number(!socket));
    await c.tick(1);
    const retry = c.posts().at(-1);
    assert.deepEqual(retry.body,request);
    assert.equal(c.posts().length,Number(!socket)+1);
    if (socket) c.ws.ack(request,stale); // old negative ACK during the second attempt
    retry.reply(socket ? accepted : duplicate);
    await c.tick(1990);
    assert.equal(notice(c).hidden,true);
    assert.deepEqual(c.received,[{seat:0,id:'thanks-1'}]);
    assert.ok(c.api.react('fire'),'local 2500 ms interval must not drift with retry latency');
  });
}

test('Rate limit on an HTTPS replay after lost WS ACK still uses just one delayed retry',async()=>{
  const c=await client();
  c.api.react('heart');
  await c.tick(1400);
  c.posts()[0].reply(limited(1));
  await c.tick(31);
  assert.deepEqual(c.posts().map(p=>p.body),[c.frames()[0],c.frames()[0]]);
  c.posts()[1].reply(limited(1));
  await c.tick(110);
  assert.equal(notice(c).hidden,false);
  assert.equal(c.ui.reader(),'Реплика не отправлена');
  await c.tick(2200);
  assert.equal(notice(c).hidden,true);
  assert.equal(c.posts().length,2);
  assert.equal(c.frames().length,1);
  assert.equal(c.received.length,1);
  assert.equal(c.state.status,'ready');
});

test('Retry at server interval upper boundary has one bounded HTTP attempt',async()=>{
  const c=await client();
  c.api.react('fire');
  c.ws.ack(c.frames()[0],limited(2400));
  await c.tick(2429);
  assert.equal(c.posts().length,0);
  await c.tick(1);
  assert.deepEqual(c.posts()[0].body,c.frames()[0]);
  await c.tick(1500);
  assert.equal(c.posts().length,1);
  assert.ok(c.posts()[0].options.signal.aborted);
  assert.equal(c.ui.reader(),'Стол не подтвердил реплику');
  assert.equal(notice(c).hidden,false);
  assert.equal(c.ws.readyState,1);
});

test('Reject stale action, invalid wait hints and explicit errors with a local notice',async()=>{
  for (const reply of [stale,{error:'rejected',status:403},...[null,0,-1,2401,'20',1.25].map(limited)]) {
    const c=await client();
    c.ui.choose(2,'good');
    c.ws.ack(c.frames()[0],reply);
    await c.tick();
    assert.equal(notice(c).hidden,false);
    assert.equal(c.ui.reader(),'Реплика не отправлена');
    await c.tick(2901);
    assert.equal(c.frames().length,1);
    assert.equal(c.posts().length,0);
    assert.equal(c.state.status,'ready');
    assert.ok(c.api.saved(c.code));
  }
});

test('Legacy success, accepted and duplicate are quiet; no ACK is visibly uncertain',async()=>{
  for (const reply of [{ok:true},accepted,duplicate,null]) {
    const c=await client();
    c.ui.choose(3,'thanks');
    if (reply) c.ws.ack(c.frames()[0],reply);
    await c.tick(2901);
    assert.equal(notice(c).hidden,!!reply);
    if (!reply) assert.equal(c.ui.reader(),'Стол не подтвердил реплику');
    assert.equal(c.state.status,'ready');
  }
});

for (const change of ['match','seat','permission','offline','leave','newer']) {
  test('Delayed rate limit retry is scoped to the current reaction and session: '+change,async()=>{
    const c=await client();
    c.api.react('fire');
    await c.tick(500);
    c.ws.ack(c.frames()[0],limited(2400));
    await c.tick(2000);
    if (change==='newer') {
      assert.ok(c.api.react('heart'));
      c.ws.ack(c.frames().at(-1),accepted);
    } else if (change==='offline') c.events.emit('offline');
    else if (change==='leave') await c.api.leave();
    else {
      const options=change==='match'?{match:2}:change==='seat'?{extra:{seat:2}}:{extra:{reactions:false}};
      c.ws.push(c.snapshot({revision:2,...options}));
    }
    await c.tick(500);
    assert.equal(c.posts().length,0);
    assert.equal(c.frames().length,change==='newer'?2:1);
    assert.equal(notice(c).hidden,true);
  });
}

test('Rematch resets send interval and receiver IDs, without cross-match replies',async()=>{
  const c=await client();
  c.ui.choose(1,'bravo');
  c.ws.push({reaction:signal({eventId})});
  c.ws.push(c.snapshot({revision:2,match:2,reactions:[signal({eventId,match:2})]}));
  c.ui.choose(1,'thanks');
  const [first,second]=c.frames();
  assert.equal(second.match,2);
  c.ws.ack(first,stale);
  c.ws.ack(second,accepted);
  await c.tick();
  assert.equal(notice(c).hidden,true);
  assert.equal(c.ui.bubble(0)?.dataset.emote,'thanks-1');
  assert.deepEqual(c.received.map(r=>r.id),['bravo-1','clap','clap','thanks-1']);
});

test('Stable event ID wins over changed timestamps, without blocking a later distinct event',async()=>{
  const c=await client();
  c.ws.push({reaction:signal({eventId})});
  c.ws.push({unchanged:true,reactions:[
    signal({eventId,at:40000}),signal({eventId:123,at:39000}),signal({eventId:'x',at:38000}),
    signal({eventId,seat:2}),signal({eventId:'b'.repeat(32),at:12500,id:'like'})
  ]});
  await c.tick(1200);
  assert.deepEqual(c.received,[{seat:1,id:'clap'},{seat:2,id:'clap'},{seat:1,id:'like'}]);
});

test('Timestamp bound uses the server clock even when the device is one day behind',async()=>{
  const c=await client(), now=1700000000000+86400000;
  c.ws.push({...c.snapshot({revision:2}),now});
  c.ws.push({reaction:signal({at:now+3600000,eventId})});
  c.ws.push({reaction:signal({at:now,eventId,id:'good'})});
  assert.deepEqual(c.received,[{seat:1,id:'good'}]);
});

test('An unknown solicited reply cannot expire or overwrite the seat, a real push can',async()=>{
  const c=await client();
  c.ws.push({rid:'retired',error:'gone',status:410});
  c.ws.push({rid:'retired',...c.snapshot({revision:5,match:2})});
  assert.equal(c.state.room.matchNumber,1);
  assert.ok(c.api.saved(c.code));
  c.ws.push({error:'gone',status:410});
  assert.equal(c.state.status,'offline');
  assert.equal(c.api.saved(c.code),null);
});

test('Continuous play cannot postpone recovery past the four-second replay window',async()=>{
  const c=await client();
  await c.tick(2499);
  c.api.react('fire');
  c.ws.ack(c.frames()[0],accepted);
  c.ws.push(c.snapshot({revision:2}));
  await c.tick(700);
  assert.equal(c.frames('sync').length,1);
  await c.tick(1);
  const poll=c.frames('sync').at(-1);
  assert.equal(c.frames('sync').length,2);
  const missed=signal({eventId:'c'.repeat(32)});
  c.ws.ack(poll,{unchanged:true,reactions:[missed]});
  await c.tick();
  c.ws.push({reaction:missed});
  assert.deepEqual(c.received,[{seat:0,id:'fire'},{seat:1,id:'clap'}]);
});

for(const via of ['push','sync','rematch','offline'])test('Recover two events from the same seat without replacing the first bubble: '+via,async()=>{
  const c=await client();
  const first=signal({eventId,id:'thanks-1'});
  const next=signal({eventId:'b'.repeat(32),at:12500,id:'like'});
  const packet=via==='sync'?{unchanged:true,reactions:[first,next]}:{reaction:next,previousReaction:first};
  c.ws.push(packet);
  c.ws.push({reaction:first});
  c.ws.push(packet);
  await c.tick(1199);
  assert.equal(c.ui.bubble(1)?.dataset.emote,'thanks-1');
  assert.equal(c.received.length,1);
  if(via==='rematch')c.ws.push(c.snapshot({revision:2,match:2}));
  if(via==='offline')c.events.emit('offline');
  await c.tick(100);
  if(['rematch','offline'].includes(via))assert.equal(c.received.length,1);
  else {
    assert.equal(c.ui.bubble(1)?.dataset.emote,'like');
    assert.deepEqual(c.received,[{seat:1,id:'thanks-1'},{seat:1,id:'like'}]);
  }
});
