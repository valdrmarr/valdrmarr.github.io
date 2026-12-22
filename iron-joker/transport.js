// Both destinations are fixed by the shipped page. They terminate at the
// same table. Never take a destination or a credential from an invite URL.
window.ClubTransport=(()=>{
  "use strict";
  let preferRelayUntil=0;
  const retryable=new Set([408,425,429,500,502,503,504]);
  const safeRace=new Set(["inspect","sync","create","join","resume","watch"]);
  const failure=()=>Object.assign(new Error("Нет ответа от стола. Проверяем соединение…"),{network:true});
  const stopped=()=>Object.assign(failure(),{cancelled:true});
  function networkChanged(){preferRelayUntil=0;}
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
    const since=Date.now(), preferred=since<preferRelayUntil?1:0;
    const hosts=[direct,relay];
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
      if(signal?.aborted)return cancel();
      signal?.addEventListener("abort",cancel,{once:true});
      function next(){
        if(done||second)return;
        second=true;
        attempt(1-preferred);
      }
      async function attempt(index){
        const controller=new AbortController();
        live.push(controller);
        try{
          const response=await fetch(new URL(path,hosts[index]),{
            method:"POST",body,headers:{"Content-Type":"text/plain;charset=UTF-8"},
            signal:controller.signal,keepalive,credentials:"omit",mode:"cors",cache:"no-store",
            redirect:"error",referrerPolicy:"strict-origin"
          });
          if(done)return;
          const data=await response.json();
          if(done)return;
          // Captive portals, ingress errors and unrelated replies can never
          // invalidate a seat. Only a matching authoritative answer can.
          if(!data || typeof data!=="object" || data.rid!==payload.rid)throw failure();
          if(!response.ok||data.error){
            const status=data.status||response.status;
            const err=Object.assign(new Error(data.error||"Стол временно недоступен."),{status,confirmed:!!data.error});
            if(op==="react" || !retryable.has(status))return complete(null,err,index);
            throw err;
          }
          complete(data,null,index);
        }catch(error){
          if(done)return;
          lastError=error.status?error:failure();
          if(++failed===2 || navigator.onLine===false || (op==="react" && !retryReaction?.()))
            return complete(null,lastError,index);
          next();
        }
      }
      alarm=setTimeout(()=>complete(null,lastError||failure()),timeout);
      // Read and idempotent admissions may overlap a stalled transport.
      // For a move, send a second request only after a failure, using its
      // original command ID and game revision.
      if(safeRace.has(op))backup=setTimeout(next,Math.min(hedge,timeout*.45));
      // A WS replay has only one HTTPS attempt. HTTP-only reactions get
      // 1400 ms on the first route and the remaining 1500 ms on the other.
      else if(op!=="react" || retryReaction) backup=setTimeout(()=>{
        if(!done&&!second)live[0].abort();
      },op==="react"?1400:Math.min(timeout*.5,1900));
      attempt(preferred);
    });
  }
  return Object.freeze({post,networkChanged,diagnostics:()=>metrics.map(m=>({...m}))});
})();
