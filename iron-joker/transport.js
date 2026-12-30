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
  const metrics=[], paths=new WeakMap();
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
      let done=false,second=false,failed=0,alarm,backup,lastError,backoff;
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
        paths.set(value,index===1?"relay":"direct");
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
          const throttled=response.status===429 || response.status===503 && header!==null;
          if(throttled){
            clearTimeout(backup);
            // This deadline applies to all requests even if the body never arrives.
            if(header!==null)backoff=limited(code,response.status,header);
          }
          let data;
          try { data=await response.json(); } catch {}
          if(done)return;
          const hint=data && data.rid===payload.rid && Number.isSafeInteger(data.retryAfterMs) && data.retryAfterMs>=0
            ? data.retryAfterMs : null;
          // A proxy's generic 503 can limit retries but cannot queue a move.
          // Only a matching service response can promise a paused game clock.
          const paused=response.status===503 && data?.status===503 && data.pausedService===true &&
            data.rid===payload.rid && !!payload.rid;
          if(paused || throttled){
            const delay=header===null?hint:(hint??0);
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
      alarm=setTimeout(()=>{
        if(backoff)backoff.retryAfterMs=retryIn(code);
        complete(null,backoff||lastError||failure());
      },timeout);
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
  return Object.freeze({post,networkChanged,retryIn,routeOf:packet=>paths.get(packet),diagnostics:()=>metrics.map(m=>({...m}))});
})();

// On-device diagnostic history. No network calls, payloads or room identifiers.
// Persist a closed schema only. Revalidate it when reading another document.
window.IJNetHealth=(()=>{
  "use strict";
  const key="iron-joker.link-health.v1", day=86400000;
  const labels={
    background:"Сбой в фоне", offline:"Устройство без сети", change:"Смена сети", socket:"Связь со столом прервалась",
    upgrade:"WebSocket не открылся", timeout:"Нет ответа по WebSocket", http:"Нет ответа по HTTPS",
    busy:"Лимит запросов (429)", server:"Ошибка сервера (5xx)", pause:"Сервер приостановил игру",
    restart:"Возврат с неподтверждённым ходом", snapshot:"Запрошено полное состояние"
  };
  const routes={ws:"WebSocket",direct:"HTTPS",relay:"HTTPS через резервный маршрут",unknown:"синхронизация"};
  const outcomes={pending:"нет подтверждения",ok:"связь восстановлена",left:"выход со стола"};
  const moves={retry:"повтор с тем же номером",changed:"стол обновился, без повтора",rejected:"ход отклонён"};
  const valid=(map,v)=>typeof v==="string" && Object.hasOwn(map,v);
  const number=(n,max)=>Number.isSafeInteger(n) && n>=0 && n<=max;
  let local=[], memoryOnly=false;
  const storage=()=>typeof ClubStore!=="undefined" ? ClubStore : window.localStorage;
  function clean(x) {
    if(!x || !number(x.at,Date.now()) || Date.now()-x.at>=day || !valid(labels,x.kind))return null;
    const result={at:x.at,kind:x.kind,state:valid(outcomes,x.state)?x.state:"pending"};
    if(valid(labels,x.last))result.last=x.last;
    if(valid(moves,x.move))result.move=x.move;
    if(number(x.rtt,30000))result.rtt=x.rtt;
    if(result.state==="ok" && number(x.ms,day) && valid(routes,x.path)){
      result.ms=x.ms;result.path=x.path;
    }
    return result;
  }
  function read() {
    let rows=local;
    if(!memoryOnly)try{
      const data=storage().getItem(key);
      rows=data && data.length<8192 ? JSON.parse(data) : [];
    }catch{memoryOnly=true;}
    return Array.isArray(rows)?rows.slice(-20).map(clean).filter(Boolean):[];
  }
  function write(rows) {
    local=rows.slice(-20).map(clean).filter(Boolean);
    try {
      if(local.length)storage().setItem(key,JSON.stringify(local));
      else storage().removeItem(key);
      memoryOnly=false;
    } catch {memoryOnly=true;}
  }
  // Only the two shipped club pages select a reporting platform. The history
  // above is never uploaded, including on the first launch of a new version.
  const platform=document.currentScript?.dataset?.stats;
  const reportURL="https://iron-joker-playtest.vesternblack.workers.dev/api/table/JNETSTATS";
  const preference="ij.connection.disabled.v1", outbox="ij.connection.unsent.v1";
  const bounds=[250,500,1000,2000,3000,5000,10000,15000,30000,60000,120000,300000];
  let tracking=null, blocked=false;
  function enabled() {
    try {
      return !blocked && (platform==="web" || platform==="android") &&
        navigator.globalPrivacyControl!==true && navigator.doNotTrack!=="1" &&
        window.localStorage.getItem(preference)!=="1";
    } catch {return false;}
  }
  function sample(kind,state,ms,path) {
    if(!valid(labels,kind))return;
    if(state==="left" || state==="unknown")return {platform,kind,state};
    if(state!=="ok" || !number(ms,day) || !valid(routes,path))return;
    const bin=bounds.findIndex(limit=>ms<=limit);
    return {platform,kind,state,bucket:bin<0?bounds.length:bin,path};
  }
  function transmit(item) {
    // One best-effort POST. Do not resend after an ambiguous response.
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),4500);
    fetch(reportURL,{method:"POST",mode:"cors",credentials:"omit",redirect:"error",
      referrerPolicy:"no-referrer",cache:"no-store",keepalive:true,
      headers:{"Content-Type":"text/plain;charset=UTF-8"},body:JSON.stringify(item),
      signal:controller.signal}).catch(()=>{}).finally(()=>clearTimeout(timer));
  }
  function queued() {
    const raw=window.sessionStorage.getItem(outbox);
    if(!raw || raw.length>2048)return [];
    const rows=JSON.parse(raw), now=Date.now();
    return Array.isArray(rows)?rows.slice(-8).filter(x=>number(x?.at,now) && now-x.at<day &&
      valid(labels,x.kind) && (x.state==="left" || x.state==="unknown")):[];
  }
  function flush() {
    try {
      if(!enabled()){window.sessionStorage.removeItem(outbox);return;}
      if(navigator.onLine===false)return;
      const rows=queued();
      window.sessionStorage.removeItem(outbox);
      for(const row of rows)transmit(sample(row.kind,row.state));
    } catch {}
  }
  function complete(entry,state,ms,path) {
    if(!tracking || tracking.entry!==entry)return;
    const kind=tracking.kind;
    tracking=null;
    if(!enabled())return;
    try {
      const item=sample(kind,state,ms,path);
      if(!item)return;
      if(navigator.onLine===false){
        // A lost connection cannot be reported until connectivity returns.
        // Keep only unfinished outcomes in this tab, with a one-day cutoff.
        if(state!=="ok")window.sessionStorage.setItem(outbox,JSON.stringify(
          [...queued(),{at:Date.now(),kind,state}].slice(-8)));
      } else transmit(item);
    } catch {}
  }
  if(platform==="web" || platform==="android"){
    window.addEventListener("online",flush);
    window.addEventListener("pagehide",e=>{
      if(!e.persisted && tracking)complete(tracking.entry,"unknown");
    });
    window.addEventListener("storage",e=>{
      if(e.key===preference && !enabled()){
        tracking=null;
        try{window.sessionStorage.removeItem(outbox);}catch{}
      }
    });
    flush();
  }
  function start(kind,rtt,share=false) {
    if(!valid(labels,kind))return;
    const entry=clean({at:Date.now(),kind,rtt});
    if(share && enabled())tracking={entry,kind:document.hidden?"background":kind};
    write([...read(),entry]);
    return entry;
  }
  function update(entry,changes) {
    if(!entry)return;
    if(changes.state==="ok" || changes.state==="left")complete(entry,changes.state,changes.ms,changes.path);
    const rows=read();
    const row=rows.reverse().find(x=>x.at===entry.at && x.kind===entry.kind && x.state==="pending");
    if(!row)return;
    for(const k of ["state","ms","path","move","last"])if(Object.hasOwn(changes,k) && changes[k]!==undefined)row[k]=changes[k];
    write(rows.reverse());
  }
  function summary() {
    const rows=read().reverse();
    if(!rows.length)return "За последние сутки событий связи нет.";
    return ["Ирон Джокер · Связь за 24 ч · МСК",...rows.map(x=>{
      const date=new Date(x.at+10800000).toISOString();
      const when=date.slice(8,10)+"."+date.slice(5,7)+" "+date.slice(11,19);
      const items=[when+"  "+labels[x.kind]];
      if(x.last && x.last!==x.kind)items.push(labels[x.last]);
      if(x.rtt!=null)items.push("RTT "+x.rtt+" мс");
      items.push(outcomes[x.state]);
      if(x.path)items.push(routes[x.path]+" за "+x.ms+" мс");
      if(x.move)items.push(moves[x.move]);
      return items.join(" · ");
    })].join("\n");
  }
  const clear=()=>write([]);
  // Sweep once on opening either document, including a return to the menu
  // after Android killed the WebView. Never touch another live decision.
  try {
    const db=storage();
    if(db.getItem(key)!=null)write(read());
    const now=Date.now();
    for(let i=db.length-1;i>=0;i--){
      const k=db.key(i);
      if(!k?.startsWith("iron-joker.pending-play.v1."))continue;
      let item;
      try{item=JSON.parse(db.getItem(k));}catch{}
      if(!Number.isSafeInteger(item?.at) || now<item.at || now-item.at>=15000 ||
         typeof item.rid!=="string" || !/^[0-9a-f]{32}$/.test(item.rid))db.removeItem(k);
    }
  }catch{}
  function show() {
    const dialog=document.createElement("dialog");
    dialog.setAttribute("aria-labelledby","ij-health-heading");
    dialog.style.cssText="box-sizing:border-box;width:min(92vw,460px);max-height:94vh;overflow:auto;background:#102821;color:#f8edd3;border:1px solid #9a8554;border-radius:20px;padding:clamp(10px,4vh,18px);margin:auto;font:15px/1.35 system-ui;box-shadow:0 12px 55px #0009";
    dialog.innerHTML='<header style="display:flex;align-items:center;justify-content:space-between"><strong id="ij-health-heading" style="font-size:19px">Диагностика связи</strong><button type="button" aria-label="Закрыть"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" style="display:block"><path d="M4 4l12 12M4 16L16 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></header>'+
      '<p style="font-size:13px;margin:4px 0 8px">Личный отчёт за сутки хранится на устройстве. Имена, карты и коды столов в него не входят.</p>'+
      '<label style="display:flex;align-items:center;gap:9px;min-height:42px;font-weight:600;cursor:pointer"><input type="checkbox" style="width:20px;height:20px;accent-color:#e6c27a;flex:none">Делиться статистикой сбоев</label>'+
      '<p style="font-size:13px;margin:0 0 10px">В общую сводку за 7 дней попадут только платформа, признак сбоя, результат, маршрут и интервал восстановления.</p>'+
      '<textarea readonly aria-label="Отчёт о связи" style="display:block;width:100%;height:clamp(64px,calc(92vh - 324px),250px);box-sizing:border-box;padding:12px;border:1px solid #ffffff30;color:#f7f6ec;border-radius:10px;background:#071e19;resize:none;font:14px/1.5 system-ui;user-select:text;-webkit-user-select:text"></textarea>'+
      '<div role="status" style="min-height:18px;font-size:13px;margin:4px 0"></div>'+
      '<footer style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" style="flex:1;background:#e6c27a;color:#14251f">Скопировать</button><button type="button">Очистить</button></footer>';
    const [close,copy,erase]=dialog.querySelectorAll("button");
    for(const el of [close,copy,erase])el.style.cssText+=";min-width:42px;min-height:42px;padding:8px 12px;border:1px solid #ffffff42;border-radius:12px;font:600 14px system-ui;cursor:pointer";
    for(const el of [close,erase]){el.style.background="transparent";el.style.color="inherit";}
    const field=dialog.querySelector("textarea"), status=dialog.querySelector('[role="status"]');
    const toggle=dialog.querySelector("input");
    toggle.checked=enabled();
    toggle.onchange=()=>{
      try {
        const on=toggle.checked;
        window.localStorage.setItem(preference,on?"0":"1");
        blocked=!on;
        if(!on){tracking=null;try{window.sessionStorage.removeItem(outbox);}catch{}}
        toggle.checked=enabled();
        status.textContent=on&&!toggle.checked?"Отправку запрещают настройки приватности.":
          toggle.checked?"Отправка включена":"Отправка отключена";
      } catch {
        blocked=true;
        toggle.checked=false;
        status.textContent="Не удалось сохранить выбор. Отправка приостановлена.";
      }
    };
    field.value=summary();
    close.onclick=()=>{if(dialog.close)dialog.close();else dialog.remove();};
    dialog.addEventListener("keydown",event=>{
      if(event.key==="Escape"){event.preventDefault();event.stopPropagation();close.click();}
    });
    dialog.onclose=()=>dialog.remove();
    copy.onclick=async()=>{
      try {await navigator.clipboard.writeText(field.value);status.textContent="Отчёт скопирован";}
      catch {field.focus();field.select();status.textContent="Выделено. Скопируй текст вручную.";}
    };
    erase.onclick=()=>{clear();field.value=summary();status.textContent="История очищена";};
    document.body.append(dialog);
    if(dialog.showModal)dialog.showModal();
    else {dialog.setAttribute("open","");dialog.style.cssText+=";position:fixed;inset:0;z-index:2147483647";}
    close.focus();
  }
  // The club replaces the root's children on navigation. Never observe the
  // animated table, or change the settings grid's existing event handlers.
  const app=document.getElementById?.("app");
  if(app && document.getElementById("clubNav") && window.MutationObserver){
    const attach=()=>{
      const about=app.querySelector('.v-settings .settings [data-a="about"]');
      if(!about || app.querySelector("[data-ij-health]"))return;
      const button=about.cloneNode(false);
      button.removeAttribute("data-a");
      button.setAttribute("data-ij-health","");
      button.setAttribute("aria-haspopup","dialog");
      button.innerHTML='<span class="symbol"><svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 19v-3m6 3v-7m6 7V8m6 11V4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></span><span class="desc"><strong>Диагностика связи</strong><small>События за сутки</small></span><span aria-hidden="true">›</span>';
      button.onclick=show;
      about.before(button);
    };
    new MutationObserver(attach).observe(app,{childList:true});
    attach();
  }
  return Object.freeze({start,update,read,clear,summary});
})();
