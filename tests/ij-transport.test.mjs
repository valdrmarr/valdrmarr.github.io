// Deterministic offline tests for the HTTP transport and the table's retry timers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';

const source=['transport.js','game/rooms.js','game/server-rooms.js']
  .map(file=>readFileSync(new URL('../iron-joker/'+file,import.meta.url),'utf8')).join('\n');
const code='JABCDEFGH', start=1700000000000;
const direct='https://tables.invalid', relay='https://relay.invalid';
const ack=p=>Response.json({rid:p.rid,ok:true});
const limit=(status,after)=>new Response('Busy',{status,headers:after?{'Retry-After':after}:{}});
const snapshot=p=>Response.json({rid:p.rid,room:{code,started:true,reactions:true,seat:1,
  revision:1,gameRevision:1,matchNumber:1,seats:[]},view:{history:[],roundTricks:[]},events:[]});
const flush=()=>new Promise(resolve=>setImmediate(resolve));

function browser(respond,{tables=direct,backup=relay,random=.5}={}){
  let now=start,serial=0;
  const timers=new Map(),requests=[],sockets=[],messages=[],storage=new Map();
  const env={
    Date:class extends Date{static now(){return now}},
    Math:Object.assign(Object.create(Math),{random:()=>random}),crypto:webcrypto,
    URL,console,AbortController,location:new URL(direct),navigator:{onLine:true},
    document:{querySelector:()=>({dataset:{tables,relay:backup}}),addEventListener(){}},
    addEventListener(){},
    ClubStore:{get length(){return storage.size},key:i=>[...storage.keys()][i],
      getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    WebSocket:class {
      constructor(){this.readyState=0;sockets.push(this)}
      close(){this.readyState=3}
      open(){this.readyState=1;this.onopen()}
      send(raw){
        const p=JSON.parse(raw);messages.push(p);
        this.onmessage({data:JSON.stringify({rid:p.rid,unchanged:true})});
      }
    },
    setTimeout(fn,delay=0){timers.set(++serial,{at:now+delay,fn});return serial},
    clearTimeout(id){timers.delete(id)},
    async fetch(url,options){
      const item={origin:url.origin,p:JSON.parse(options.body),at:now-start,signal:options.signal};
      requests.push(item);
      return respond(item,requests.length);
    }
  };
  env.window=env;
  runInNewContext(source,env);
  async function advance(ms) {
    const end=now+ms;
    for(let i=0;i<100;i++){
      await flush();
      const [id,job]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0]||[];
      if(!job || job.at>end){now=end;return;}
      timers.delete(id);now=job.at;job.fn();
    }
    assert.fail('unbounded retry loop');
  }
  return {transport:env.ClubTransport,api:env.TableRooms,advance,requests,sockets,messages,timers};
}

for(const [name,status,header,interval] of [
  ['seconds',429,'3',3000],
  ['HTTP date',503,new Date(start+7000).toUTCString(),7000],
  ['missing header',429,null,1000],
  ['invalid header',429,'-2',1000]
]){
  test('HTTP '+status+' '+name+' blocks relay and early retries for this room only',async()=>{
    const b=browser(({p},n)=>n===1?limit(status,header):ack(p));
    const send=(room=code)=>b.transport.post(room,{op:'sync',rid:'r1'});
    await assert.rejects(send(),{status,retryAfterMs:interval});
    assert.equal(b.timers.size,0);
    b.transport.networkChanged();
    await b.advance(interval-1);
    await assert.rejects(send(),{status,retryAfterMs:1});
    assert.equal(b.requests.length,1);
    await send('JABCDEFGK');
    await b.advance(1);
    await send();
    assert.deepEqual(b.requests.map(x=>x.origin),[direct,direct,direct]);
  });
}

test('only a matching JSON error can advise backoff, while ordinary 503 retains failover',async()=>{
  const b=browser(({p},n)=>{
    if(n===1)return Response.json({rid:'other',status:503,error:'busy',retryAfterMs:10000},{status:503});
    if(n===2)return ack(p);
    return Response.json({rid:p.rid,status:503,error:'busy',retryAfterMs:2750},{status:503});
  });
  await b.transport.post(code,{op:'sync',rid:'p1'});
  await assert.rejects(b.transport.post(code,{op:'act',rid:'p2'}),{status:503,retryAfterMs:2750});
  assert.deepEqual(b.requests.map(x=>x.origin),[direct,relay,relay]);
});

test('a concurrent limit suppresses the hedge for an already stalled sync',async()=>{
  const b=browser(({p})=>p.op==='sync'?new Promise(()=>{}):limit(429,'5'));
  const pending=assert.rejects(b.transport.post(code,{op:'sync',rid:'s'}),{status:429});
  await assert.rejects(b.transport.post(code,{op:'act',rid:'a'}),{status:429});
  await b.advance(900);
  await pending;
  assert.equal(b.requests.length,2);
  assert.ok(b.requests[0].signal.aborted);
});

test('equivalent URLs never double-send a slow read, failed move or reaction',async()=>{
  const b=browser(({p})=>{
    if(p.op==='sync')return new Promise(()=>{});
    throw Error('Offline');
  },{tables:'https://TABLES.invalid:443/other/path',backup:'same-origin'});
  const pending=assert.rejects(b.transport.post(code,{op:'sync',rid:'p'}),{network:true});
  await b.advance(5500);
  await pending;
  for(const op of ['act','react']){
    await assert.rejects(b.transport.post(code,{op,rid:'f'},{retryReaction:()=>true}),{network:true});
  }
  assert.deepEqual(b.requests.map(x=>x.p.op),['sync','act','react']);
});

test('losing a reaction ACK permits one bounded retry, without changing its ID',async()=>{
  const b=browser(({p,signal},n)=>{
    if(n===1)return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout'))));
    return ack(p);
  });
  const pending=b.transport.post(code,{op:'react',rid:'emoji',id:'wow'},{timeout:2900,retryReaction:()=>true});
  await b.advance(1400);
  assert.equal((await pending).ok,true);
  assert.deepEqual(b.requests.map(x=>x.origin),[direct,relay]);
  assert.deepEqual(b.requests[0].p,b.requests[1].p);
  assert.equal(b.timers.size,0);
});

test('admission waits for the server deadline and retries the same reservation',async()=>{
  const b=browser(({p},n)=>n===1?limit(429,'4'):snapshot(p));
  const join=b.api.join({code,name:'Алан'});
  await b.advance(3999);
  assert.equal(b.requests.length,1);
  await b.advance(251);
  await join;
  assert.deepEqual(b.requests[0].p,b.requests[1].p);
  assert.equal(b.requests[1].at,4125);
});

test('3.2 s reaction replay stays intact, first HTTPS after loss spreads, no reconnect during 503',async()=>{
  const times=[];
  for(const random of [.1,.9]){
    const b=browser(({p},n)=>n===2?limit(503,'5'):snapshot(p),{random});
    await b.api.join({code,name:'Алан'});
    b.sockets[0].open();
    await b.advance(3199);
    assert.equal(b.messages.length,1);
    await b.advance(1);
    assert.equal(b.messages.length,2);
    b.sockets[0].onclose({code:1006});
    await b.advance(350);
    const delay=b.requests[1].at-3200;
    times.push(delay);
    assert.ok(delay>=100 && delay<=350);
    await b.advance(5000+delay-351);
    assert.equal(b.sockets.length,1);
    assert.equal(b.requests.length,2);
    await b.advance(251);
    assert.equal(b.requests.length,3);
    assert.equal(b.sockets.length,2);
  }
  assert.notEqual(times[0],times[1]);
});
