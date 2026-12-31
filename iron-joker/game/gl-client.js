// Optional mobile renderer. Warm on the preceding set, not on the sign-in
// screen or during the first hand. The game never waits for the worker.
(()=>{
  "use strict";
  const control=document.getElementById("gl-enabled"),note=document.getElementById("gl-note");
  const key="iron-joker.gl-deal";
  let enabled=false,near=false,idle=null;
  try {enabled=ClubStore.getItem(key)==="1";}catch{}
  let worker,canvas,serial=0,session=null,loading;
  function extent() {
    return {width:innerWidth,height:innerHeight,dpr:devicePixelRatio};
  }
  const api={ready:false,error:null,last:null,start,prepare};
  function describe(){
    if(!note)return;
    const label=!enabled?"Эксперимент для классической колоды в четвёртой и пятой пульках.":
      api.error?"Сейчас используется обычная анимация. Можно выключить и включить ускорение для повторной проверки.":
      api.ready?"WebGL 2 готов для полной раздачи классической колоды.":
      "Включено для полной раздачи в четвёртой и пятой пульках. До готовности работает обычная анимация.";
    if(note.textContent!==label)note.textContent=label;
  }
  function prepare(view){
    if(view)near=view.round>=10 && view.round<20 && view.phase!=="end";
    if(!enabled||worker||idle!=null||api.error||document.hidden||!near)return;
    if(window.TableMotionPrefs?.reduced())return;
    const launch=()=>{
      idle=null;
      if(enabled&&!worker&&!document.hidden&&near)create();
    };
    idle=window.requestIdleCallback?window.requestIdleCallback(launch,{timeout:800}):setTimeout(launch,0);
  }
  function settle(result) {
    if(!session)return;
    const old=session;
    session=null;
    clearTimeout(old.alarm);
    clearTimeout(old.stall);
    window.removeEventListener("resize",old.resize);
    old.signal.removeEventListener("abort",old.stop);
    canvas.remove();
    try{
      if(result.kind!=="done")worker?.postMessage({kind:"cancel",id:old.id});
    }catch{ /* A dead worker cannot acknowledge cancellation. */ }
    finally{
      Object.assign(old.metrics,result);
      old.resolve(result.kind);
      if(!enabled && worker)disable("Disabled");
    }
  }
  function disable(reason){
    api.ready=false;
    api.error=String(reason);
    clearTimeout(loading);
    settle({kind:"failed",reason:api.error});
    worker?.terminate();
    worker=null;
    describe();
  }
  function create(){
    if(!window.Worker || !HTMLCanvasElement.prototype.transferControlToOffscreen ||
       !window.createImageBitmap || !window.WebGL2RenderingContext)return disable("Unsupported browser");
    try{
      worker=new Worker("gl-worker.js?v=0.7.21",{name:"Iron Joker cards"});
      canvas=document.createElement("canvas");
      canvas.setAttribute("aria-hidden","true");
      canvas.style.cssText="position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
      const remote=canvas.transferControlToOffscreen();
      const owner=worker;
      worker.onerror=e=>{e.preventDefault();if(worker===owner)disable(e.message||"Worker failed");};
      worker.onmessageerror=()=>{if(worker===owner)disable("Worker message failure");};
      worker.onmessage=({data:m})=>{
        if(worker!==owner)return;
        if(m.kind==="error")return disable(m.reason);
        if(m.kind==="ready"){
          clearTimeout(loading);
          api.ready=true;api.antialias=m.antialias;api.warm=m.warm;api.readyAt=performance.now();
          describe();
        }else if(m.id===session?.id && m.kind==="progress"){
          session.watch(390);
        }else if(m.id===session?.id && m.kind==="done"){
          if(!m.frames)return disable("No GL frame");
          settle(m);
        }
      };
      loading=setTimeout(()=>disable("Worker initialization timeout"),12000);
      // Only one texture per phone. Keep the smaller allocation on regular
      // screens, and preserve physical resolution on triple-density displays.
      const metrics=extent();
      const width=Math.max(64,Math.min(100,Math.min(metrics.width,metrics.height)*.187));
      api.atlasDpr=Math.ceil(width)*metrics.dpr>192?4:3;
      worker.postMessage({kind:"init",canvas:remote,...metrics,atlasDpr:api.atlasDpr},[remote]);
    }catch(e){disable(e.message);}
  }
  function start(layer,specs,epoch,gap,signal){
    if(!enabled||!api.ready||session||signal.aborted||specs.length!==36)return null;
    const total=gap*(specs.length-1)+specs[0].duration;
    const size=extent(),id=++serial;
    // Keep the native renderer if the real landing slots exceed this sheet.
    if(specs.some(c=>c.width*size.dpr>64*api.atlasDpr || c.height*size.dpr>94*api.atlasDpr))return null;
    const metrics={id,epoch,gap,total,queued:performance.now(),count:specs.length,kind:"playing",...size};
    api.last=metrics;
    let resolve;
    const result=new Promise(r=>{resolve=r;});
    const stop=()=>settle({kind:"aborted"});
    const resize=()=>settle({kind:"resized"});
    const watch=delay=>{
      if(session?.id!==id)return;
      clearTimeout(session.stall);
      session.stall=setTimeout(()=>{
        if(session?.id===id)disable("Worker frame timeout");
      },delay);
    };
    session={id,signal,stop,resize,metrics,resolve,watch};
    watch(Math.max(0,epoch-performance.now())+280);
    session.alarm=setTimeout(()=>disable("Worker deadline exceeded"),Math.max(0,epoch-performance.now())+total+550);
    signal.addEventListener("abort",stop,{once:true});
    window.addEventListener("resize",resize,{once:true});
    try {
      layer.append(canvas);
      worker.postMessage({kind:"play",id,epoch:performance.timeOrigin+epoch,gap,specs,...size});
    }catch(e){disable(e.message);return null;}
    return result;
  }
  function apply(){
    if(enabled){
      window.TableGL=api;
      api.error=null;
      prepare();
    }else{
      if(window.TableGL===api)delete window.TableGL;
      if(idle!=null){
        if(window.cancelIdleCallback)window.cancelIdleCallback(idle);
        else clearTimeout(idle);
        idle=null;
      }
      if(!session&&worker)disable("Disabled");
    }
    describe();
  }
  if(control){
    control.checked=enabled;
    control.addEventListener("change",()=>{
      enabled=control.checked;
      try{ClubStore.setItem(key,enabled?"1":"0");}catch{}
      if(enabled && typeof displayedState!=="undefined" && displayedState)near=displayedState.round>=10;
      apply();
    });
  }
  window.addEventListener("pagehide",()=>disable("Page hidden"));
  window.addEventListener("pageshow",e=>{if(e.persisted)apply();});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)prepare();});
  apply();
})();
