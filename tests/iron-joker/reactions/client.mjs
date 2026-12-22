import {createContext, Script} from 'node:vm';
import assert from 'node:assert/strict';
import {setImmediate as flush} from 'node:timers/promises';
import {scripts} from './source.mjs';
import {Events, tableDOM} from './dom.mjs';

export const names = ['Алан','Борис','Вадим','Георгий'];
export const signal = (extra = {}) => ({seat:1, id:'clap', at:10000, match:1, ...extra});
const copy = x => JSON.parse(JSON.stringify(x));

function clock() {
  let now = 1700000000000, id = 0;
  const timers = new Map();
  return {
    api:{
      Date:class extends Date { static now() { return now; } },
      setTimeout(fn, ms) { timers.set(++id, {fn, at:now+ms}); return id; },
      clearTimeout(key) { timers.delete(key); }
    },
    async tick(ms = 0) {
      const end = now + ms;
      await flush();
      for (let n = 0; ; n++) {
        const first = [...timers].filter(([,t]) => t.at <= end).sort((a,b) => a[1].at - b[1].at)[0];
        if (!first) break;
        assert.ok(n < 500, 'runaway timer loop');
        const [key, timer] = first;
        timers.delete(key);
        now = timer.at;
        timer.fn();
        await flush();
      }
      now = end;
    }
  };
}

export async function client({viewer=0, prefix='J', watch=false, socket=true, enabled=true} = {}) {
  const ui = tableDOM(), events = new Events(), time = clock(), store = new Map();
  const sockets = [], http = [], received = [], errors = [], states = [];
  const code = prefix + 'ABCDEFGH';
  const navigator = {onLine:true};
  let random = 100 + viewer, current;
  class Socket {
    readyState = 0;
    sent = [];
    constructor(url) { this.url = url; sockets.push(this); }
    send(data) {
      const p = JSON.parse(data);
      this.sent.push(p);
      if (this.autoSync && p.op === 'sync') queueMicrotask(() => this.ack(p,{unchanged:true}));
    }
    push(packet) { this.onmessage({data:JSON.stringify(packet)}); }
    ack(request, extra = {}) { this.push({rid: request.rid, ...extra}); }
    close() { this.readyState = 3; }
    drop(code = 1006) { this.close(); this.onclose({code}); }
    async open(reply = {unchanged:true}) {
      this.readyState = 1;
      this.onopen();
      assert.equal(this.sent[0]?.op,'sync');
      this.ack(this.sent[0], reply);
      await time.tick();
    }
  }
  // HTTP requests stay in flight until the test completes, rejects or times them out.
  function fetch(url, options) {
    const body = JSON.parse(options.body);
    return new Promise((resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(new Error('timeout')), {once:true});
      const req = {url:String(url), options, body,
        reply(data={}, status=200) {
          const packet = copy({rid:body.rid, ...data});
          resolve({ok:status < 400, status, json:async () => packet});
        },
        fail() { reject(new Error('link down')); }
      };
      http.push(req);
      if (['join','watch','resume'].includes(body.op)) req.reply(snapshot());
    });
  }
  const context = createContext({
    ...time.api, URL, AbortController, fetch, WebSocket:socket ? Socket : undefined,
    getComputedStyle:() => ({visibility:'visible'}), document:ui.document, navigator, location:new URL('https://game.invalid/'),
    MutationObserver:class {observe() {}}, console:{error:e => errors.push(e)},
    crypto:{getRandomValues:array => array.fill(++random % 256)},
    addEventListener:events.addEventListener.bind(events),
    ClubStore:{get length(){return store.size;}, key:i => [...store.keys()][i],
      getItem:key => store.get(key) ?? null, setItem:(key,v) => store.set(key,v), removeItem:key => store.delete(key)}
  });
  context.window = context;
  // Seed the deck only. All application scripts are executed unmodified.
  new Script('let seed=17; Math.random=()=> (seed=seed*16807%2147483647)/2147483647').runInContext(context);
  for (const script of scripts) script.runInContext(context);
  const api = context.TableRooms, net = context.TableNetGame;
  const game = net.create({seats:names});
  function snapshot({match=1, revision=1, reactions=[], roster=game, extra={}} = {}) {
    return {room:{code, revision, gameRevision:revision, seat:viewer, started:true,
      seats:roster.players.map(p => ({name:p.name,online:true})), spectator:watch,
      matchNumber:match, reactions:enabled, ...extra},
      view:watch ? net.watch(roster) : net.view(roster,viewer), reactions};
  }
  api.on(state => {current = state; states.push(state.status);});
  api.onReaction(r => received.push(copy(r)));
  if (watch) await api.watch(code);
  else await api.join({code,name:names[viewer]});
  const tick = async ms => { await time.tick(ms); assert.deepEqual(errors, []); };
  if (sockets.length) await sockets[0].open();
  await tick();
  assert.equal(current.status,'ready');
  return {api, ui, navigator, events, states, tick, code, http, sockets, received, snapshot,
    get ws(){return sockets.at(-1);}, get state(){return current;},
    posts:(op='react') => http.filter(r => r.body.op === op),
    frames:(op='react') => sockets.flatMap(ws => ws.sent.filter(p => p.op === op)),
    async poll(data, delay=880) {
      const before = http.length;
      await tick(delay);
      const req = http.slice(before).find(r => r.body.op === 'sync');
      assert.ok(req, 'expected a new HTTP poll');
      req.reply(data);
      await tick();
    }
  };
}
