// Offline regression checks for the isolated 0.7.19 guest-table build.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=name=>readFileSync(new URL('../iron-joker/'+name,import.meta.url),'utf8');
const local='http://127.0.0.1:8787';
for(const page of ['index.html','game/index.html']){
  test(page+' uses a guest session and confines table and diagnostic traffic to loopback',async()=>{
    const html=read(page);
    assert.match(html,/name="application-version" content="0\.7\.19"/);
    const policy=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
    assert.ok(policy && html.indexOf(policy)<html.indexOf('<script'));
    assert.equal(policy.split(';').find(s=>s.trim().startsWith('connect-src'))?.trim(),
      'connect-src '+local+' ws://127.0.0.1:8787');
    assert.doesNotMatch(html,/data-stats=|\/account\.js|\/progress\.js|legacy-0\.6\.4|workers\.dev|github\.io|chatgpt\.site/);
    assert.match(html,/src="\/iron-joker\/qa-guest\.js\?/);
    const dataset=Object.fromEntries([...html.matchAll(/data-(tables|relay|invite)="([^"]+)"/g)].map(m=>[m[1],m[2]]));
    assert.equal(dataset.tables,local);
    assert.equal(dataset.relay,local);
    if(page==='game/index.html')assert.equal(dataset.invite,local+'/iron-joker/game/');
    const calls=[];
    const env={URL,AbortController,setTimeout,clearTimeout,navigator:{onLine:true},
      document:{currentScript:{dataset:{}},querySelector:()=>({dataset})},
      fetch:async(url,{body})=>{
        calls.push(url.href);
        return Response.json({rid:JSON.parse(body).rid,ok:true});
      }};
    env.window=env;
    runInNewContext([read('qa-guest.js'),read('transport.js')].join('\n'),env);
    assert.equal(env.ClubAccount.active(),false);
    await env.ClubAccount.flush();
    const event=env.IJNetHealth.start('timeout',250,true);
    env.IJNetHealth.update(event,{state:'ok',path:'direct',ms:500});
    await env.ClubTransport.post('JABCDEFGH',{rid:'test',op:'inspect',wire:2});
    assert.deepEqual(calls,[local+'/api/table/JABCDEFGH']);
  });
}

test('only the exact ticket for a pending create may bypass a 429 to cancel',async()=>{
  const calls=[];
  const env={URL,AbortController,setTimeout,clearTimeout,navigator:{onLine:true},
    document:{querySelector:()=>({dataset:{tables:local,relay:local}})},
    fetch:async(url,{body})=>{
      const p=JSON.parse(body);
      calls.push(p.op);
      if(p.op==='cancelQueue')return Response.json({rid:p.rid,cancelled:true});
      return Response.json({status:429,rid:p.rid,queue:{ticket:'a'.repeat(32),position:2}},
        {status:429,headers:{'Retry-After':'30'}});
    }};
  env.window=env;
  runInNewContext(read('transport.js'),env);
  const post=body=>env.ClubTransport.post('JABCDEFGH',body);
  await assert.rejects(post({op:'create',rid:'a'}),error=>
    error.status===429 && error.queue?.ticket==='a'.repeat(32) && error.queue.position===2);
  await assert.rejects(post({op:'cancelQueue',rid:'b',ticket:'b'.repeat(32)}),{status:429});
  await assert.rejects(post({op:'create',rid:'a',ticket:'a'.repeat(32)}),{status:429});
  const reply=await post({op:'cancelQueue',rid:'c',ticket:'a'.repeat(32)});
  assert.equal(reply.cancelled,true);
  assert.deepEqual(calls,['create','cancelQueue']);
});
