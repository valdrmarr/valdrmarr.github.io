// Desired behaviour, deliberately strict. Do not mark as skip/todo on 0.7.6.
// Protocol assumptions and impact are documented separately in the review.
import test from 'node:test';
import assert from 'node:assert/strict';
import {client, signal} from './client.mjs';

for (const status of [429,403]) {
  test('A late negative react ACK ('+status+') must not evict the player or close a live WS',async () => {
    const c = await client(), ws = c.ws;
    c.api.react('clap');
    const [frame] = c.frames();
    await c.tick(1400);
    assert.deepEqual(c.posts()[0].body,frame);
    c.posts()[0].reply({error:'reaction refused'},status);
    await c.tick(1);
    ws.ack(frame,{error:'reaction refused',status});
    await c.tick();
    const actual = {socket:ws.readyState, state:c.state.status, seat:!!c.api.saved(c.code)};
    assert.deepEqual(actual,{socket:1,state:'ready',seat:true});
    // A replayed ACK must still be ignored, even after the first late reply.
    ws.ack(frame,{error:'duplicate',status});
    await c.tick();
    assert.equal(ws.readyState,1);
    assert.equal(c.state.status,'ready');
  });
}

test('A late bare success ACK must not trigger a full game sync',async () => {
  const c = await client();
  c.api.react('good');
  await c.tick(1400);
  c.posts()[0].reply();
  await c.tick(1);
  c.ws.ack(c.frames()[0]);
  await c.tick();
  assert.equal(c.frames('sync').length,1,'expected only the opening sync');
});

test('A reaction tagged for the previous match must be dropped even without at',async () => {
  const c = await client();
  c.ws.push(c.snapshot({revision:2,match:2}));
  c.ws.push({reaction:signal({id:'thanks-3',match:1,at:undefined})});
  await c.tick();
  assert.equal(c.state.room.matchNumber,2);
  assert.deepEqual(c.received,[]);
  c.ws.push({reaction:signal({match:2,at:null})});
  c.ws.push({reaction:signal({match:2,at:undefined})});
  assert.deepEqual(c.received,[]);
});

test('Duplicate J signal with missing at over WS and HTTP must not play twice',async () => {
  const c = await client(), msg = signal({at:undefined});
  c.ws.push({reaction:msg});
  const first = c.ui.bubble(1);
  c.ws.drop();
  await c.poll({unchanged:true,reactions:[msg]},100);
  const replaced = !!first && c.ui.bubble(1) !== first;
  assert.ok(c.received.length<=1 && !replaced, 'events = '+c.received.length+', bubble replaced = '+replaced);
});

for (const socket of [true,false]) {
  test((socket?'WS':'HTTPS')+' must not retry an old reaction after a rematch',async () => {
    const c = await client({socket});
    assert.equal(c.api.react('bravo-1'),true);
    const next = c.snapshot({revision:2,match:2});
    if (socket) c.ws.push(next);
    else await c.poll(next);
    assert.equal(c.state.room.matchNumber,2);
    await c.tick(socket?1400:520);
    const transmissions = [...c.frames(),...c.posts().map(x=>x.body)];
    assert.deepEqual(transmissions.map(p=>p.match),[1],'one initial send, no delayed retry for match 1');
  });
}

test('WS handshake supersedes a poll: preserve unique same-match reaction without rolling back state',async () => {
  const c = await client();
  c.ws.drop();
  await c.poll({unchanged:true},100);
  for (let i=0; i<4; i++) await c.poll({unchanged:true});
  assert.equal(c.ws.readyState,0);
  // A slow upgrade allows a poll to start. Its body arrives after WS sync.
  await c.tick(880);
  const poll = c.posts('sync').at(-1);
  assert.equal(c.posts('sync').length,6);
  await c.ws.open(c.snapshot({revision:2}));
  assert.equal(poll.options.signal.aborted,false);
  poll.reply({unchanged:true,reactions:[signal(),signal({seat:3,match:0})]});
  await c.tick();
  assert.equal(c.state.room.revision,2);
  assert.deepEqual(c.received,[{seat:1,id:'clap'}]);
});

test('Invalid item must not swallow a valid reaction later in the same list',async () => {
  const c = await client({socket:false});
  await c.poll({unchanged:true,reactions:[null,signal()]});
  assert.deepEqual({status:c.state.status,events:c.received},
    {status:'ready',events:[{seat:1,id:'clap'}]});
  await c.poll({unchanged:true,reactions:{bad:true}});
  assert.equal(c.state.status,'ready');
  assert.equal(c.received.length,1);
});
