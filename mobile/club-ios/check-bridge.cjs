// Contract test only. Does not connect to a server or create a room.
'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, 'IronJoker', file),'utf8');
const server = 'https://iron-joker.youngcarp32.chatgpt.site';
const location = new URL('ironclub://localhost/game/?club=friends');
const jobs = [], events = {}, controls = {};
const button = (id,clicked) => controls[id] = {
  addEventListener(name,fn){ this[name]=fn; },
  click:clicked,
  textContent:''
};
const local = [];
const context = {
  location, Request, Response, Headers, URL, DOMException,
  document: {
    baseURI:location.href, activeElement:null, body:{dataset:{screen:'game'}},
    addEventListener(name,fn){ events[name]=fn; },
    getElementById(id){ return controls[id]; },
    querySelectorAll(){ return []; }
  },
  history:{replaceState(state,title,url) {
    if (url) throw new DOMException('Opaque origin','SecurityError');
    this.state=state;
  }},
  navigator:{},
  fetch: async input => {local.push(String(input));return new Response('asset');},
  webkit:{messageHandlers:{club:{async postMessage(row){
    jobs.push(row);
    return {status:200,text:'{"ok":true}'};
  }}}}
};
context.window=context;
button('room-copy-link');
button('room-code').textContent='S23456789';
vm.runInNewContext(read('Native.js'),context);
events.DOMContentLoaded();
const send = (target,extra={}) => context.fetch(target,{
  method:'POST',headers:{'Content-Type':'application/json'},body:'{}',...extra
});
(async()=>{
  assert.equal(location.origin,'null');
  context.history.replaceState(1, '', '/game/?club=resume');
  assert.equal(context.history.state,1);
  assert.throws(() => context.history.replaceState(2, '', 'https://example.invalid/game/'));
  for(const name of ['create','login','me','save','sessions','revoke','logout','delete']){
    const response=await send('/api/account/'+name);
    assert.deepEqual(await response.json(),{ok:true});
    assert.equal(jobs.at(-1).path,'/api/account/'+name);
    assert.equal(jobs.at(-1).action,'post');
  }
  await send(server+'/api/table/S23456789');
  assert.equal(jobs.at(-1).path,'/api/table/S23456789');
  await send('/api/account/me',{headers:{'Content-Type':'application/json',Authorization:'Bearer placeholder','Cookie':'must-not-pass'}});
  assert.equal(jobs.at(-1).authorization,'Bearer placeholder');
  assert(!JSON.stringify(jobs).includes('must-not-pass'));
  const posted=jobs.length;
  for(const target of ['http://example.invalid/api/account/me','https://example.invalid/api/table/S23456789',
    server+'.invalid/api/account/me',server+'/api/account/create?x=1',server+'/file',
    '/api/table/ABCD','/api/account/other','/api/table/S23456789/','//example.invalid/api/account/save']){
    await assert.rejects(send(target));
  }
  await assert.rejects(send('/api/account/me',{method:'GET'}));
  await assert.rejects(send('/api/account/me',{headers:{}}));
  await assert.rejects(send('/api/account/me',{signal:AbortSignal.abort()}));
  assert.equal(posted,jobs.length);
  assert.equal(local.length,0);
  assert.equal(await (await context.fetch('/game/audio/card-play.mp3')).text(),'asset');
  controls['room-copy-link'].click({stopImmediatePropagation(){}});
  assert.equal(jobs.at(-1).action,'share');
  assert.equal(jobs.at(-1).code,'S23456789');
  assert.deepEqual(Object.keys(jobs.at(-1)).sort(),['action','code']);
  for(const [screen,name] of [['room','room-back'],['game','rules-open'],['watch','watch-exit']]){
    let returned=false;
    button(name,()=>returned=true);
    context.document.body.dataset.screen=screen;
    context.clubBack();
    assert(returned);
  }
  context.navigator.vibrate(12);
  assert.equal(jobs.at(-1).action,'impact');
  await context.Capacitor.Plugins.TableOrientation.setOrientation({orientation:'landscape'});
  assert.equal(jobs.at(-1).mode,'landscape');
  console.log('PASS: offline origin, API routes, local assets, invitations, Back, haptics, rotation');
})().catch(err=>{console.error(err.message);process.exitCode=1;});
