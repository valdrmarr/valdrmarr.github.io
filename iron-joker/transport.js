// Both destinations are fixed by the shipped page. They terminate at the
// same table. Never take a destination or a credential from an invite URL.
window.ClubTransport=(()=>{
  "use strict";
  let preferRelayUntil=0;
  const retryable=new Set([408,425,500,502,503,504]);
  const safeRace=new Set(["inspect","sync","create","join","resume","watch"]);
  const failure=()=>Object.assign(new Error("Нет ответа от стола. Проверяем соединение…"),{network:true});
  const stopped=()=>Object.assign(failure(),{cancelled:true});
  function networkChanged(){preferRelayUntil=0;}
  // Direct and relay reach the same room. A network change, a second command
  // or a stale hedge must not bypass an explicit server backoff.
  const limits=new Map();
  function retryIn(code) {
    const left=(limits.get(code)?.until||0)-Date.now();
    if(left>0)return left;
    limits.delete(code);
    return 0;
  }
  function retryHeader(response) {
    const value=response.headers?.get?.("Retry-After")?.trim();
    if(!value)return null;
    if(/^\d+$/.test(value))return Number(value)*1000;
    if(!/^[a-z]{3,9}[ ,]/i.test(value))return null;
    const at=Date.parse(value);
    return Number.isFinite(at)?Math.max(0,at-Date.now()):null;
  }
  function busy({status,pausedService},retryAfterMs) {
    return Object.assign(new Error("Стол временно занят. Повторите попытку позже."),{status,retryAfterMs,pausedService});
  }
  function limited(code,status,delay,pausedService=false) {
    // A table itself expires after a day. Never overflow the browser timer.
    const retryAfterMs=Math.max(retryIn(code),Math.min(86400000,delay??1000));
    if(retryAfterMs){
      if(!limits.has(code) && limits.size>=32)limits.delete(limits.keys().next().value);
      limits.set(code,{status,until:Date.now()+retryAfterMs,pausedService});
    }
    return busy({status,pausedService},retryAfterMs);
  }
  // Timings stay on this device. No room codes, names, tokens or bodies.
  const metrics=[];
  function record(op,start,ok,route) {
    if(metrics.length===120)metrics.shift();
    metrics.push({op,ok,ms:Math.max(0,Date.now()-start),route});
  }
  async function post(code,payload,{signal,timeout=5500,hedge=900,keepalive=false,retryReaction}={}){
    const el=document.querySelector('script[data-tables][data-relay]');
    const direct=el?.dataset.tables;
    const relay=el?.dataset.relay==="same-origin"?location.origin:el?.dataset.relay;
    if(!/^J[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/.test(code)||!direct||!relay) throw new Error("Проверьте адрес стола.");
    const path="/api/table/"+code, body=JSON.stringify(payload), op=payload.op;
    if(signal?.aborted)throw stopped();
    const remaining=retryIn(code);
    // A matching queue cancellation releases capacity. Every other
    // operation must respect all backoff deadlines, including new creates.
    const cancelling=op==="cancelQueue" && payload.ticket && limits.get(code)?.cancelTicket===payload.ticket;
    if(remaining && !cancelling)throw busy(limits.get(code),remaining);
    const routes=[new URL(path,direct),new URL(path,relay)];
    const alternate=routes[0].href!==routes[1].href;
    const since=Date.now(), preferred=alternate && since<preferRelayUntil?1:0;
    return new Promise((resolve,reject)=>{
      let done=false,second=false,failed=0,alarm,backup,lastError;
      const live=[];
      function complete(value,err,index){
        if(done)return;
        done=true;
        clearTimeout(alarm);clearTimeout(backup);
        signal?.removeEventListener("abort",cancel);
        for(const req of live)req.abort();
        if(!err?.cancelled)record(op,since,!err,index===1?"relay":index===0?"direct":"timeout");
        if(err)return reject(err);
        preferRelayUntil=index===1?Date.now()+45000:0;
        resolve(value);
      }
      function cancel(){complete(null,stopped());}
      signal?.addEventListener("abort",cancel,{once:true});
      function next(){
        if(done||second||!alternate)return;
        const wait=retryIn(code);
        if(wait)return complete(null,busy(limits.get(code),wait),preferred);
        second=true;
        attempt(1-preferred);
      }
      async function attempt(index){
        const controller=new AbortController();
        live.push(controller);
        try{
          const response=await fetch(routes[index],{
            method:"POST",body,headers:{"Content-Type":"text/plain;charset=UTF-8"},
            signal:controller.signal,keepalive,credentials:"omit",mode:"cors",cache:"no-store",
            redirect:"error",referrerPolicy:"strict-origin"
          });
          if(done)return;
          // An edge may return HTML or no body, even for a valid Retry-After.
          const header=retryHeader(response);
          if(response.status===429||response.status===503 && header!==null)clearTimeout(backup);
          let data;
          try { data=await response.json(); } catch {}
          if(done)return;
          const hint=data && data.rid===payload.rid && Number.isSafeInteger(data.retryAfterMs) && data.retryAfterMs>=0
            ? data.retryAfterMs : null;
          // A proxy's generic 503 can limit retries but cannot queue a move.
          // Only a matching service response can promise a paused game clock.
          const paused=response.status===503 && data?.status===503 && data.pausedService===true &&
            data.rid===payload.rid && !!payload.rid;
          if(paused || response.status===429 || response.status===503 && header!==null){
            const delay=header===null?hint:Math.max(header,hint??0);
            const error=limited(code,response.status,delay,paused);
            const q=data?.queue;
            if(response.status===429 && op==="create" && payload.rid && data?.rid===payload.rid &&
               typeof q?.ticket==="string" && /^[0-9a-f]{32}$/.test(q.ticket) &&
               Number.isSafeInteger(q.position) && q.position>0) {
              error.queue={ticket:q.ticket,position:q.position};
              const limit=limits.get(code);
              if(limit)limit.cancelTicket=q.ticket;
            }
            return complete(null,error,index);
          }
          // Captive portals, ingress errors and unrelated replies can never
          // invalidate a seat. Only a matching authoritative answer can.
          if(!data || typeof data!=="object" || data.rid!==payload.rid)throw failure();
          if(!response.ok||data.error){
            const status=data.status||response.status;
            if(status===429||status===503 && (header??hint)!==null)
              return complete(null,limited(code,status,header??hint),index);
            const err=Object.assign(new Error(data.error||"Стол временно недоступен."),{status,confirmed:!!data.error});
            if(op==="react" || !retryable.has(status))return complete(null,err,index);
            throw err;
          }
          complete(data,null,index);
        }catch(error){
          if(done)return;
          lastError=error.status?error:failure();
          if(!alternate || ++failed===2 || navigator.onLine===false || (op==="react" && !retryReaction?.()))
            return complete(null,lastError,index);
          next();
        }
      }
      alarm=setTimeout(()=>complete(null,lastError||failure()),timeout);
      // Read and idempotent admissions may overlap a stalled transport.
      // For a move, send a second request only after a failure, using its
      // original command ID and game revision.
      if(alternate && safeRace.has(op))backup=setTimeout(next,Math.min(hedge,timeout*.45));
      // A WS replay has only one HTTPS attempt. HTTP-only reactions get
      // 1400 ms on the first route and the remaining 1500 ms on the other.
      else if(alternate && (op!=="react" || retryReaction)) backup=setTimeout(()=>{
        if(!done&&!second)live[0].abort();
      },op==="react"?1400:Math.min(timeout*.5,1900));
      attempt(preferred);
    });
  }
  return Object.freeze({post,networkChanged,retryIn,diagnostics:()=>metrics.map(m=>({...m}))});
})();
