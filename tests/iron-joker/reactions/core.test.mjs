import test from 'node:test';
import assert from 'node:assert/strict';
import {client, names, signal} from './client.mjs';
import {transport} from './source.mjs';

for (const full of [false,true]) {
  const shape = full ? 'snapshot' : 'unchanged';
  const packet = (c, signals) => full ? c.snapshot({revision:2,reactions:signals}) : {unchanged:true,reactions:signals};
  test('WS → HTTPS ' + shape + ' → new WS: one rendering per signal', async () => {
    const c = await client(), a = signal(), b = signal({id:'fire',seat:2});
    const old = c.ws;
    old.push({reaction:a});
    const bubble = c.ui.bubble(1);
    assert.ok(bubble);
    old.drop();
    await c.poll(packet(c,[a,a,b]),100);
    assert.equal(c.ui.bubble(1),bubble);
    assert.equal(c.ui.bubble(2)?.dataset.emote,'fire');
    // Wait for retryAt with an actual series of HTTP sync responses.
    for (let i=0; i<4; i++) await c.poll({unchanged:true});
    assert.equal(c.sockets.length,2);
    await c.ws.open({unchanged:true, reactions:[b]});
    old.push({reaction:signal({at:20000})});
    c.ws.push({reaction:a});
    c.ws.push({reaction:signal({at:15000,id:'wow'})});
    assert.deepEqual(c.received,[{seat:1,id:'clap'},{seat:2,id:'fire'},{seat:1,id:'wow'}]);
    assert.equal(c.state.status,'ready');
  });
  test('HTTPS ' + shape + ' → WS: restore before rendering and suppress replay', async () => {
    const c = await client(), a = signal();
    if (!full) {
      // The first HTTP poll during a pending upgrade can return unchanged.
      c.ws.drop();
      await c.poll(packet(c,[a,a]),100);
      for (let i=0; i<4; i++) await c.poll({unchanged:true});
    } else {
      c.events.emit('offline');
      assert.equal(c.state.status,'reconnecting');
      assert.equal(c.api.react('wow'),false);
      c.events.emit('online');
      await c.poll(packet(c,[a,a]),0);
      assert.equal(c.posts('sync')[0].body.fresh,1);
    }
    assert.equal(c.ui.bubble(1)?.dataset.emote,'clap');
    await c.ws.open();
    c.ws.push({reaction:a});
    await c.tick();
    assert.deepEqual(c.received,[{seat:1,id:'clap'}]);
  });
}

test('Simultaneous senders, duplicate timestamps, stale and invalid signals', async () => {
  const c = await client();
  for (const extra of [{id:'bad'},{id:'thanks-0'},{id:'premium-4'},{seat:0},{seat:4},
    {seat:1.5},{seat:'1'},{at:'10000'},{at:1.25},{at:2**53},{match:2},{match:undefined}]) {
    c.ws.push({reaction:signal(extra)});
  }
  for (const seat of [1,2,3]) {
    c.ws.push({reaction:signal({seat})});
    c.ws.push({reaction:signal({seat,id:'fire'})});
    c.ws.push({reaction:signal({seat,at:7000})});
    c.ws.push({reaction:signal({seat,at:12500})});
  }
  await c.tick();
  assert.deepEqual(c.received,[1,1,2,2,3,3].map(seat => ({seat,id:'clap'})));
});

test('Lost ACK: 1399/1400 ms boundary, identical HTTPS replay, echo once, live game socket', async () => {
  const c = await client(), socket = c.ws;
  assert.equal(c.api.react('thanks-1'),true);
  const [frame] = c.frames();
  assert.equal(frame.match,1);
  assert.match(frame.rid,/^[a-f0-9]{32}$/);
  await c.tick(1399);
  assert.equal(c.posts().length,0);
  await c.tick(1);
  assert.equal(c.posts().length,1);
  const [p] = c.posts();
  assert.deepEqual(p.body,frame);
  assert.equal(p.url,'https://table.invalid/api/table/'+c.code);
  assert.equal(p.options.method,'POST');
  assert.equal(p.options.credentials,'omit');
  assert.equal(p.options.headers['Content-Type'],'text/plain;charset=UTF-8');
  p.reply();
  socket.push({reaction:signal({seat:0,id:frame.id})});
  await c.tick(1501);
  assert.deepEqual(c.received,[{seat:0,id:frame.id}]);
  assert.equal(c.posts().length,1);
  assert.equal(socket.readyState,1);
  // A real command must still use the same connection.
  const done = c.api.act({type:'bid',amount:1});
  assert.equal(socket.sent.at(-1).op,'act');
  socket.ack(socket.sent.at(-1),{unchanged:true});
  await done;
  assert.equal(c.state.pending,false);
});

for (const [label,reply] of [['success',{}], ['refusal',{error:'cooldown',status:429}]]) {
  test('WS ' + label + ' at 1399 ms cancels replay', async () => {
    const c = await client();
    c.api.react('laugh');
    await c.tick(1399);
    c.ws.ack(c.frames()[0],reply);
    await c.tick(1600);
    assert.equal(c.posts().length,0);
    assert.equal(c.ws.readyState,1);
    assert.equal(c.received.length,1);
  });
}

test('Lost WS ACK and lost HTTPS response: no third attempt, no reconnect', async () => {
  const c = await client();
  c.api.react('fire');
  await c.tick(2901);
  assert.equal(c.posts().length,1);
  assert.ok(c.posts()[0].options.signal.aborted);
  assert.equal(c.frames().length,1);
  assert.equal(c.ws.readyState,1);
  assert.equal(c.received.length,1);
});

test('Pending ACK on disconnect: immediate HTTPS replay with original rid and no second echo', async () => {
  const c = await client();
  c.api.react('wow');
  c.ws.drop();
  await c.tick();
  assert.deepEqual(c.posts().map(x=>x.body),c.frames());
  assert.equal(c.posts().length,1);
  c.posts()[0].reply();
  await c.poll({unchanged:true},100);
  await c.poll({unchanged:true});
  await c.poll({unchanged:true});
  assert.equal(c.posts().length,1);
  assert.deepEqual(c.received,[{seat:0,id:'wow'}]);
});

test('HTTP-only timeout: two attempts with identical body, both bounded', async () => {
  const c = await client({socket:false});
  assert.equal(c.api.react('wave'),true);
  await c.poll({unchanged:true});
  await c.tick(519);
  assert.equal(c.posts().length,1);
  await c.tick(1);
  const [a,b] = c.posts();
  assert.equal(a.options.signal.aborted,true);
  assert.deepEqual(a.body,b.body);
  if (transport) assert.equal(b.url,'https://relay.invalid/api/table/'+c.code);
  await c.tick(1500);
  assert.equal(b.options.signal.aborted,true);
  assert.equal(c.posts().length,2);
  assert.equal(c.received.length,1);
});

for (const reason of ['429','offline','leave','network','wrong rid']) {
  test('HTTP-only retry policy: ' + reason, async () => {
    const c = await client({socket:false});
    c.api.react('heart');
    const req = c.posts()[0];
    if (reason === '429') req.reply({error:'cooldown'},429);
    else if (reason === 'wrong rid') req.reply({rid:'unrelated'});
    else {
      if (reason === 'offline') c.navigator.onLine = false;
      if (reason === 'leave') await c.api.leave();
      req.fail();
    }
    await c.tick();
    const count = ['network','wrong rid'].includes(reason) ? 2 : 1;
    assert.equal(c.posts().length,count);
    if (count === 2) {
      assert.deepEqual(c.posts()[1].body,req.body);
      c.posts()[1].reply();
    }
    await c.tick();
    assert.equal(c.received.length,1);
  });
}

test('Cooldown expires at 2500 ms and assigns a fresh rid', async () => {
  const c = await client();
  assert.equal(c.api.react('thanks-4'),false);
  assert.equal(c.api.react('good'),true);
  c.ws.ack(c.frames()[0]);
  await c.tick(2499);
  assert.equal(c.api.react('good'),false);
  await c.tick(1);
  assert.equal(c.api.react('good'),true);
  assert.equal(c.frames().length,2);
  assert.notEqual(c.frames()[0].rid,c.frames()[1].rid);
});

test('Rematch: discard old match and older revision, reset per-seat timestamps and UI', async () => {
  const c = await client();
  c.ws.push({reaction:signal()});
  c.ui.avatars[3].querySelector('.portrait-action').click();
  assert.equal(c.ui.menu().hidden,false);
  const fresh = signal({match:2,at:4000,id:'good-3'});
  c.ws.push(c.snapshot({revision:2,match:2,reactions:[signal({seat:2}),fresh]}));
  c.ws.push({reaction:signal({at:25000})});
  c.ws.push({reaction:fresh});
  c.ws.push(c.snapshot({revision:1,match:1,reactions:[signal({seat:3})]}));
  await c.tick();
  assert.equal(c.state.room.matchNumber,2);
  assert.ok(c.ui.menu().hidden);
  assert.equal(c.ui.bubble(1).textContent,'Хороший ход, Алан!');
  assert.deepEqual(c.received,[{seat:1,id:'clap'},{seat:1,id:'good-3'}]);
  c.ws.push(c.snapshot({revision:1,match:2,extra:{seat:2},reactions:[signal({match:2,seat:2})]}));
  assert.equal(c.received.length,2);
  assert.equal(c.state.room.seat,0);
});

test('Leave with pending ACK, then resume: old socket cannot write into new session', async () => {
  const c = await client(), old = c.ws;
  c.api.react('fire');
  await c.api.leave();
  await c.api.resume(c.code);
  await c.ws.open();
  assert.notEqual(old,c.ws);
  old.push({reaction:signal()});
  c.ws.push({reaction:signal()});
  await c.tick(1500);
  assert.equal(c.posts().length,0);
  assert.deepEqual(c.received,[{seat:0,id:'fire'},{seat:1,id:'clap'}]);
});

test('Spectator cannot transmit or receive reactions; disabled room blocks sending', async () => {
  for (const opts of [{watch:true},{enabled:false}]) {
    const c = await client(opts);
    assert.equal(c.api.react('fire'),false);
    c.ws.push({reaction:signal()});
    await c.tick();
    if (opts.watch) assert.equal(c.received.length,0);
    assert.equal(c.ui.bubble(1),undefined);
    assert.equal(c.frames().length + c.posts().length,0);
  }
});

for (const prefix of ['R','S']) test(prefix+' tables still deduplicate by seq over HTTP',async () => {
  const c = await client({prefix});
  assert.equal(c.sockets.length,0);
  const a = {seq:12,id:'fire',seat:1};
  await c.poll({unchanged:true,reactions:[a,a,{...a,seq:11},{...a,seq:13,seat:2}]});
  assert.deepEqual(c.received,[{seat:1,id:'fire'},{seat:2,id:'fire'}]);
});

const phrases = {
  thanks:'Спасибо, @!',good:'Хороший ход, @!',bravo:'Браво, @!',clever:'Хитро, @!',
  saved:'Вот это взятка, @!',unlucky:'Не повезло, @!',premium:'@ идёт на премию!'
};
// Absolute player identities are the oracle. The client itself generates the
// wire id by clicking a portrait, and each receiver runs its own net-game view.
for (const sender of [0,1,2,3]) test('All personal phrases, 3 targets × 4 viewers, sender '+names[sender],async () => {
  const table = await Promise.all(names.map((_,viewer)=>client({viewer})));
  const from = table[sender];
  for (const c of table) c.ws.autoSync = true;
  let at = 10000;
  for (const target of names.filter(n=>n!==names[sender])) {
    const offset = from.state.view.players.findIndex(p=>p.name===target);
    for (const [key,template] of Object.entries(phrases)) {
      const before = from.frames().length;
      from.ui.choose(offset,key);
      assert.equal(from.frames().length,before+1);
      const frame = from.frames().at(-1);
      assert.equal(frame.id,key+'-'+offset);
      assert.equal(names.some(n=>JSON.stringify(frame).includes(n)),false);
      from.ws.ack(frame);
      for (const c of table) {
        const seat = c.state.view.players.findIndex(p=>p.name===names[sender]);
        const msg = signal({seat,id:frame.id,at});
        const count = c.received.length;
        c.ws.push({reaction:msg});
        c.ws.push({unchanged:true,reactions:[msg]});
        assert.equal(c.received.length,count+Number(c!==from));
        const label = template.replace('@',target);
        assert.equal(c.ui.bubble(seat)?.textContent,label);
        assert.equal(c.ui.reader(),names[sender]+' — '+label);
        assert.deepEqual(c.received.at(-1),{seat,id:frame.id});
      }
      at+=2500;
      await Promise.all(table.map(c=>c.tick(2500)));
    }
  }
});

test('Overlapping HTTP poll and WS handshake deliver the same reaction only once',async () => {
  const c = await client();
  c.ws.drop();
  await c.poll({unchanged:true},100);
  for (let i=0; i<4; i++) await c.poll({unchanged:true});
  await c.tick(880);
  const poll = c.posts('sync').at(-1);
  assert.equal(c.posts('sync').length,6);
  assert.equal(c.ws.readyState,0);
  const a = signal({seat:3,id:'saved-2'});
  await c.ws.open({unchanged:true,reactions:[a]});
  const bubble = c.ui.bubble(3);
  assert.equal(bubble?.textContent,'Вот это взятка, Борис!');
  poll.reply({unchanged:true,reactions:[a]});
  await c.tick();
  assert.equal(c.ui.bubble(3),bubble);
  assert.deepEqual(c.received,[{seat:3,id:'saved-2'}]);
});

test('Page restored from cache: no resend during pause, same seat and tab, same match deduplication', async () => {
  const c = await client(), ws = c.ws;
  ws.push({reaction:signal()});
  c.api.react('like');
  c.events.emit('pagehide');
  await c.tick(1500);
  assert.equal(c.posts().length,0);
  assert.equal(c.frames('away').length + c.posts('away').length,0);
  assert.equal(ws.readyState,3);
  c.events.emit('pageshow',{persisted:true});
  await c.poll(c.snapshot({revision:2,reactions:[signal()]}),0);
  const next = c.posts('sync')[0].body;
  assert.equal(next.fresh,1);
  assert.equal(next.tab,c.frames()[0].tab);
  assert.equal(next.token,c.frames()[0].token);
  await c.ws.open();
  assert.deepEqual(c.received,[{seat:1,id:'clap'},{seat:0,id:'like'}]);
});

test('A pending reaction cannot consume another request’s ACK or replay its game command',async () => {
  const c = await client();
  c.api.react('wow');
  const action = c.api.act({type:'bid',amount:2});
  const [move] = c.frames('act');
  assert.notEqual(move.rid,c.frames()[0].rid);
  await c.tick(1400);
  assert.equal(c.state.pending,true);
  assert.deepEqual(c.posts().map(p=>p.body),c.frames());
  c.posts()[0].reply();
  await c.tick();
  assert.equal(c.state.pending,true);
  c.ws.ack(move,{unchanged:true});
  await action;
  assert.equal(c.state.pending,false);
  assert.equal(c.posts('act').length,0);
});

test('Unsolicited session expiry is still authoritative',async () => {
  const c = await client();
  c.ws.push({error:'seat expired',status:403});
  await c.tick();
  assert.equal(c.state.status,'offline');
  assert.equal(c.api.saved(c.code),null);
  assert.equal(c.ws.readyState,3);
});

test('Duplicate does not restart the 3800 ms bubble timer', async () => {
  const c = await client();
  c.ws.push({reaction:signal()});
  await c.tick(3799);
  c.ws.push({reaction:signal()});
  assert.ok(c.ui.bubble(1)?.classList.contains('rx-placed'));
  await c.tick(1);
  assert.equal(c.ui.bubble(1),undefined);
  assert.equal(c.received.length,1);
});
