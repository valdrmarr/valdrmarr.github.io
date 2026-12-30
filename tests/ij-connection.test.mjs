// The shipped transport runs in a fresh browser context for each test. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../iron-joker/transport.js',import.meta.url),'utf8');
const report='https://iron-joker-playtest.vesternblack.workers.dev/api/table/JNETSTATS';
const preference='ij.connection.disabled.v1',outbox='ij.connection.unsent.v1',history='iron-joker.link-health.v1';
const now=1700000000000,day=86400000;
const restored={state:'ok',path:'ws',ms:925};

function storage(entries={}){
  const rows=new Map(Object.entries(entries));
  return {get length(){return rows.size},key:i=>[...rows.keys()][i],
    getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k)};
}
function browser({stats='web',local=storage(),tab=storage(),privacy={},respond=()=>Promise.resolve()}={}){
  const calls=[],events=new Map(),timers=new Map();
  const env={
    AbortController,Date:class extends Date{static now(){return now}},
    navigator:{onLine:true,...privacy},document:{currentScript:{dataset:{stats}},hidden:false},
    localStorage:local,sessionStorage:tab,
    addEventListener(type,fn){events.set(type,fn)},
    setTimeout(fn,delay){timers.set(fn,delay);return fn},
    clearTimeout(id){timers.delete(id)},
    fetch(url,options){calls.push({url,...options});return respond(options.signal)}
  };
  env.window=env;
  runInNewContext(source,env);
  const health=env.IJNetHealth;
  return {health,env,calls,timers,tab,local,
    emit:(type,event={})=>events.get(type)?.(event),
    finish:(kind='socket',result=restored)=>health.update(health.start(kind,181,true),result),
    samples:()=>calls.map(c=>JSON.parse(c.body))};
}

test('only a shared incident emits one anonymous, credential-free POST on completion',()=>{
  const b=browser(),h=b.health;
  const row=h.start('change',181,true);
  h.update(row,{last:'timeout',move:'retry'});
  h.update({...row},restored);
  assert.equal(b.calls.length,0);
  h.update(row,{...restored,token:'private',name:'private',room:'private',cards:['private']});
  h.update(row,restored);
  h.update(row,{state:'left'});
  b.emit('pagehide');
  assert.deepEqual(b.samples(),[{platform:'web',kind:'change',state:'ok',path:'ws',bucket:2}]);
  const {signal,body,headers,...request}=b.calls[0];
  assert.deepEqual(request,{url:report,method:'POST',mode:'cors',credentials:'omit',redirect:'error',
    referrerPolicy:'no-referrer',cache:'no-store',keepalive:true});
  assert.deepEqual({...headers},{'Content-Type':'text/plain;charset=UTF-8'});
  assert.equal(signal.aborted,false);
  assert.ok(Buffer.byteLength(body)<=192);
  assert.doesNotMatch(body,/private/);
});

test('no upload of local history on upgrade, online, close or diagnostics-only updates',()=>{
  const local=storage({[history]:JSON.stringify([{at:now-1000,kind:'change',...restored}])});
  const b=browser({local}),h=b.health;
  assert.equal(h.read().length,1);
  h.update(h.start('http',75),restored);
  h.start('change',14,false);
  b.emit('online');
  b.emit('pagehide');
  assert.equal(h.read().length,3);
  assert.equal(b.calls.length,0);
  assert.equal(b.tab.length,0);
});

test('every duration boundary is inclusive and invalid durations, routes and kinds are discarded',()=>{
  const b=browser({stats:'android'});
  const limits=[250,500,1000,2000,3000,5000,10000,15000,30000,60000,120000,300000];
  const expected=[];
  for(const [bucket,limit] of limits.entries()){
    for(const ms of [limit,limit+1]){
      b.finish('timeout',{...restored,path:'relay',ms});
      expected.push({platform:'android',kind:'timeout',state:'ok',bucket:bucket+Number(ms>limit),path:'relay'});
    }
  }
  for(const ms of [-1,1.5,NaN,Infinity,'15',null,day+1])b.finish('change',{...restored,ms});
  for(const path of ['private','__proto__','constructor',null])b.finish('socket',{...restored,path});
  for(const kind of ['private','toString','__proto__'])b.finish(kind);
  assert.deepEqual(b.samples(),expected);
});

test('background, explicit exit and loss of the document are distinct from restored connections',()=>{
  const b=browser();
  b.env.document.hidden=true;
  b.finish('socket',{...restored,path:'direct',ms:0});
  b.env.document.hidden=false;
  b.finish('busy',{...restored,state:'left'});
  const row=b.health.start('offline',8,true);
  b.emit('pagehide',{persisted:true});
  assert.equal(b.calls.length,2);
  b.emit('pagehide',{persisted:false});
  b.emit('pagehide');
  b.health.update(row,restored);
  assert.deepEqual(b.samples(),[
    {platform:'web',kind:'background',state:'ok',path:'direct',bucket:0},
    {platform:'web',kind:'busy',state:'left'},
    {platform:'web',kind:'offline',state:'unknown'}
  ]);
});

test('opt-out, Do Not Track, Global Privacy Control and unavailable storage fail closed',()=>{
  for(const options of [{local:storage({[preference]:'1'})},{privacy:{doNotTrack:'1'}},
    {privacy:{globalPrivacyControl:true}},{local:null},{stats:null},{stats:'untrusted'}]){
    const tab=storage({[outbox]:JSON.stringify([{at:now,kind:'change',state:'left'}])});
    const b=browser({...options,tab});
    b.finish();
    b.emit('online');
    b.emit('pagehide');
    assert.equal(b.calls.length,0);
    assert.equal(b.health.read()[0].ms,925);
  }
});

test('disabling in another tab clears queued and pending events even if later re-enabled',()=>{
  const b=browser();
  b.env.navigator.onLine=false;
  b.finish('offline',{state:'left'});
  assert.ok(b.tab.getItem(outbox));
  const row=b.health.start('socket',88,true);
  b.local.setItem(preference,'1');
  b.emit('storage',{key:preference});
  assert.equal(b.tab.getItem(outbox),null);
  b.local.setItem(preference,'0');
  b.env.navigator.onLine=true;
  b.emit('online');
  b.health.update(row,restored);
  assert.equal(b.calls.length,0);
  b.finish();
  assert.equal(b.calls.length,1);
});

test('offline queue is tab-only, keeps at most eight incomplete incidents and flushes once',()=>{
  const b=browser();
  b.env.navigator.onLine=false;
  for(let i=0;i<10;i++)b.finish(i<2?'busy':'offline',{state:'left'});
  b.finish('socket',restored);
  assert.equal(b.calls.length,0);
  assert.equal(b.local.getItem(outbox),null);
  assert.equal(JSON.parse(b.tab.getItem(outbox)).length,8);
  b.env.navigator.onLine=true;
  b.emit('online');
  b.emit('online');
  assert.equal(b.tab.getItem(outbox),null);
  assert.deepEqual(b.samples(),Array(8).fill({platform:'web',kind:'offline',state:'left'}));
});

test('startup flush validates the queue again and excludes future, expired and injected fields',()=>{
  const row={at:now-1,kind:'socket',state:'unknown'};
  const rows=[{...row,at:now-day},{...row,at:now+1},{...row,state:'ok'},{...row,kind:'private'},
    {...row,name:'private',cards:['private'],ms:125,path:'ws',token:'private'}];
  const b=browser({tab:storage({[outbox]:JSON.stringify(rows)})});
  assert.deepEqual(b.samples(),[{platform:'web',kind:'socket',state:'unknown'}]);
  assert.equal(b.tab.getItem(outbox),null);
  for(const value of ['{','null','{}',' '.repeat(2048)+JSON.stringify(rows)]){
    assert.equal(browser({tab:storage({[outbox]:value})}).calls.length,0);
  }
});

test('unanswered telemetry aborts in 4.5 seconds without retry or effect on local recovery',async()=>{
  const b=browser({respond:signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout'))))});
  b.finish();
  assert.equal(b.health.read()[0].state,'ok');
  assert.deepEqual([...b.timers.values()],[4500]);
  for(const abort of b.timers.keys())abort();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(b.calls[0].signal.aborted,true);
  assert.equal(b.timers.size,0);
  b.emit('online');
  b.emit('pagehide');
  assert.equal(b.calls.length,1);
  assert.equal(b.tab.length,0);
});
