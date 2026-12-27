// The same folded fabric is used by the club and the online room document.
// The rail stays accessible on local changes. Document changes cover the whole viewport.
window.ClubVelvet=(()=>{
 'use strict';
 const duration=1360, seam=.475, root=document.documentElement;
 const supported=typeof Animation==='function'&&typeof KeyframeEffect==='function'&&
   typeof Element.prototype.animate==='function';
 const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
 const round=x=>Math.round(x*10000)/10000;
 const source=theme=>'/iron-joker/themes/velvet/'+theme+'.webp';
 // Fetch only this theme. The full deck is never a prerequisite for the menu.
 if(supported&&!ClubShell.quiet()&&(root.dataset.velvet==='open'||document.querySelector('base[href="/iron-joker/game/"]'))){
  const preload=document.createElement('link');
  preload.rel='preload';preload.as='image';preload.href=source(root.dataset.theme);
  document.head.append(preload);
 }
 // Use one time sample for all the pleats and the page underneath. An
 // interrupted vsync must not skip straight through the opaque overlap.
 // Estimate the display cadence from recent frames, ignoring long tasks.
 function drive(tracks,done,reverse=()=>false){
  const length=tracks[0].effect.getTiming().duration;
  let frame=0,last=null,elapsed=0,cadence=1000/60,slowSamples=0,stopped=false;
  let watch=0,travel=0,native=false;
  const started=performance.now();
  for(const a of tracks){a.pause();a.currentTime=0}
  function cancel(){
   stopped=true;
   clearTimeout(watch);
   cancelAnimationFrame(frame);
   tracks[0].onfinish=null;
   document.removeEventListener('visibilitychange',visibility);
  }
  function advance(time){
   elapsed=Math.max(0,Math.min(length,time));
   for(const a of tracks)a.currentTime=elapsed;
  }
  function finish(){
   if(stopped)return;
   advance(reverse()?0:length);
   cancel();done()
  }
  function visibility(){if(document.hidden)finish()}
  // One missed frame should not advance the fabric by a screenful. When
  // callbacks stay throttled, let the compositor complete the remaining
  // distance at the original speed instead of waiting for dozens of ticks.
  function resumeNative(){
   if(stopped)return;
   native=true;
   cancelAnimationFrame(frame);
   clearTimeout(watch);
   const pos=tracks[0].currentTime??elapsed,rate=reverse()?-1:1;
   const remaining=rate<0?pos:length-pos;
   if(remaining<=0){finish();return}
   for(const a of tracks){
    a.playbackRate=rate;
    a.currentTime=pos;
    a.play();
   }
   tracks[0].onfinish=()=>{if(tracks[0].playState==='finished')finish()};
   // Some suspended WebViews deliver neither animation events nor frames.
   watch=setTimeout(finish,remaining+230);
  }
  function checkPace(){
   if(stopped||native)return;
   if(performance.now()-started-travel>180)resumeNative();
   else watch=setTimeout(checkPace,100);
  }
  cancel.redirect=()=>{if(native)resumeNative()};
  function tick(now){
   if(stopped||native)return;
   const dt=last===null?0:Math.max(0,now-last);last=now;
   if(dt>=5&&dt<48){
    if(dt<cadence*1.45){cadence+=.24*(dt-cadence);slowSamples=0}
    else if(++slowSamples>=3){cadence=dt;slowSamples=0}
   }
   const direction=reverse()?-1:1;
   const step=Math.min(dt,cadence*1.24,40);
   travel+=step;
   const next=elapsed+step*direction;
   if(next>=length||direction<0&&next<=0){finish();return}
   advance(next);frame=requestAnimationFrame(tick)
  }
  document.addEventListener('visibilitychange',visibility);
  watch=setTimeout(checkPace,200);
  frame=requestAnimationFrame(tick);
  if(document.hidden)queueMicrotask(()=>{if(!stopped)finish()});
  return cancel;
 }
 // The draw cord moves first. A small travelling wave pinches the pleats,
 // while the free hem arrives later. The two edges overlap through the swap.
 function frames(width,height,side,fold,start,end){
  const keys=[],sign=side?-1:1,unit=.525*width/5;
  const edge=(t,lag)=>{
   const c=smooth((t-lag)/.411)-smooth((t-.473-lag*.84)/.459);
   return width*(.605*c-.08);
  };
  for(let k=0;k<=64;k++){
   const t=start+(end-start)*k/64;
   const top=edge(t,side*.004),foot=edge(t,.066+side*.004);
   const s=Math.atan(sign*(foot-top)/height);
   const closed=smooth((t-.034-side*.004)/.42)-smooth((t-.491-side*.007)/.46);
   const gather=.53+.47*closed;
   const joint=j=>{
    const d=5-j;
    const wave=d===0?0:Math.sin(20.3*t-1.13*d+side*.6)*.074*Math.sin(Math.PI*t);
    return (-d*gather+wave-(j===0?.19:0))*unit;
   };
   const x=joint(fold),sx=(joint(fold+1)-x)/unit;
   keys.push({transform:'translate3d('+round(sign*(top+x))+'px,0,0) skewX('+round(s)+'rad) scaleX('+round(sx)+')'});
  }
  return keys;
 }
 function make(parent,leg='both'){
  if(!supported)return null;
  const stage=document.createElement('div');
  const full=leg!=='both',start=leg==='open'?seam:0,end=leg==='close'?seam:1;
  stage.className='ij-velvet'+(full?' across':'');
  stage.setAttribute('aria-hidden','true');
  const sides=[0,1].map(side=>{
   const panel=document.createElement('div');
   panel.className='valve'+(side?' rightwing':'');
   for(let i=0;i<5;i++)panel.append(document.createElement('i'));
   stage.append(panel);return panel
  });
  parent.append(stage);
  let effects=[],width=0,height=0,image=null,theme='',active=false,ready=false;
  function prepare(){
   if(active)return;
   const w=stage.clientWidth,h=stage.clientHeight;
   if(!w||!h||w===width&&h===height)return;
   width=w;height=h;
   const unit=w*.525/5;
   effects=[];
   for(const [side,panel] of sides.entries()){
    for(const [i,fold] of Array.from(panel.children).entries()){
     // Adjacent folds share two texels. One transform per fold avoids scaling
     // or re-rasterizing a second full-screen compositing surface.
     fold.style.width=(Math.ceil(unit*(i===4?1.375:1))+(i<4?1.6:0))+'px';
     fold.style.backgroundSize=(unit*10.75)+'px 100%';
     fold.style.backgroundPosition=(side?'right ':'left ')+(-unit*i)+'px top 0';
     const pose=frames(w,h,side,i,start,end);
     const effect=new KeyframeEffect(fold,pose,{duration:duration*(end-start),fill:'both',easing:'linear'});
     effects.push(new Animation(effect,document.timeline));
    }
   }
  }
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(prepare):null;
  observer?.observe(stage);
  function use(name){
   if(theme===name)return;
   theme=name;ready=false;
   const img=image=new Image();
   const src=source(name);
   stage.style.setProperty('--textile','url("'+src+'")');
   img.onload=async()=>{
    try{await img.decode?.()}catch{}
    if(img===image)ready=img.naturalWidth>0;
   };
   img.src=src;
   prepare();
  }
  function play(allowCold=false){
   if(active||ClubShell.quiet()||(!ready&&!allowCold))return null;
   prepare();
   if(!effects.length)return null;
   active=true;
   for(const el of sides)el.classList.add('drape');
   for(const a of effects){
    a.playbackRate=1;
    a.currentTime=0;
   }
   return effects;
  }
  function stop(){
   for(const a of effects)a.cancel();
   for(const el of sides)el.classList.remove('drape');
   active=false;
   prepare();
  }
  function dispose(){
   observer?.disconnect();active=false;
   for(const a of effects)a.cancel();
   image=null;stage.remove();
  }
  return {use,play,stop,dispose,stage,get ready(){return ready}};
 }
 let local,cover,endCover;
 function warm(game,theme){
  if(!supported||ClubShell.quiet())return;
  local??=make(game);
  local.use(theme);
 }
 // A cold cache must never block the user's tap. Fall back to a short
 // dissolve until the active texture can be shown without decoding a frame.
 async function closeRoom(){
  if(!local?.ready||ClubShell.quiet())return false;
  cover=make(document.body,'close');
  cover.use(root.dataset.theme);
  const effects=cover.play(true);
  if(!effects){cover.dispose();cover=null;return false}
  await new Promise(resolve=>{
   const cancel=drive(effects,resolve);
   endCover=()=>{cancel();resolve()};
  });
  endCover=null;
  return !!cover&&!ClubShell.quiet()
 }
 function clear(){
  endCover?.();endCover=null;cover?.dispose();cover=null;
  delete root.dataset.velvet;
 }
 // Install the same closed pose before the room UI is painted. It is removed
 // after the first frame of the real room, even if artwork could not load.
 if(root.dataset.velvet==='open'&&supported&&!ClubShell.quiet()){
  cover=make(document.body,'open');
  cover.use(root.dataset.theme);
  const opening=cover.play(true);
  if(!opening)clear();
  else {
   const safeguard=setTimeout(clear,6000);
   document.addEventListener('DOMContentLoaded',()=>requestAnimationFrame(()=>{
    if(!cover)return;
    endCover=drive(opening,()=>{clearTimeout(safeguard);clear()});
   }),{once:true});
  }
 }
 window.addEventListener('pageshow',event=>{if(event.persisted)clear()});
 window.addEventListener('tablemotionchange',()=>{if(ClubShell.quiet())clear()});
 return {duration,drive,warm,play:()=>local?.play(),stop:()=>local?.stop(),closeRoom,clear};
})();
