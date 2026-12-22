'use strict';
// This script is served only by local.py. It does not modify the game files.
const QA = (() => {
 const q=s=>document.querySelector(s), all=s=>Array.from(document.querySelectorAll(s));
 const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
 const rnd=x=>Math.round(x*10)/10;
 const box=e=>e.getBoundingClientRect();
 function visible(e){
   if(!e||!e.getClientRects().length||!box(e).width||!box(e).height) return false;
   for(let p=e;p;p=p.parentElement){
     let style=getComputedStyle(p);
     if(style.visibility==='hidden'||style.opacity==='0'||style.display==='none') return false;
   }
   return true;
 }
 function hits(e,x,y){const top=document.elementFromPoint(x,y);return !!top&&(top===e||e.contains(top));}
 function strip(e){
   const b=box(e), end=Math.min(b.bottom,innerHeight,box(q('.felt-body')).bottom);
   let best={length:0};
   for(const f of [.35,.5,.65]){
     const y=Math.floor(b.top+f*(end-b.top));
     let start;
     for(let x=Math.max(0,Math.ceil(b.left)); x<Math.min(innerWidth,b.right);x++){
       if(!hits(e,x,y)){start=undefined;continue;}
       start??=x;
       if(x-start+1>best.length)best={length:x-start+1,x:Math.floor((x+start)/2),y};
     }
   }
   return best;
 }
 function target(e) {
   if(!visible(e)||e.disabled) throw Error('Missing target '+e);
   if(e.matches('#hand .card')) return strip(e);
   const b=box(e);return {x:Math.floor(b.left+b.width/2),y:Math.floor(b.top+b.height/2)};
 }
 async function settle(){
   await document.fonts.ready;
   await Promise.all(all('img').filter(visible).map(e=>e.decode().catch(()=>{})));
   await frame();await frame();
 }
 function check(scene) {
   const fail=[],warn=[],targets=[],overlaps=[],parts=[],cards=[];
   const expect=(cond,msg)=>{if(!cond)fail.push(msg)};
   const width=innerWidth,height=innerHeight;
   const rect=b=>[b.left,b.top,b.width,b.height].map(rnd);
   const outside=b=>b.left<-.75||b.top<-.75||b.right>width+.75||b.bottom>height+.75;
   const add=(name,e,kind='surface')=>{
     if(!visible(e))return;
     const b=box(e);
     parts.push({name,e,kind,b});
     if(kind!=='hand'&&outside(b))fail.push('outside '+name);
   };
   function button(e,name){
     expect(visible(e),'missing '+name);
     if(!visible(e)||e.disabled)return;
     const b=box(e), cx=b.left+b.width/2,cy=b.top+b.height/2;
     const probes=[[0,0],[-.38,0],[.38,0],[0,.38],[0,-.38]].map(([u,v])=>hits(e,cx+u*b.width,cy+v*b.height));
     // Crowns extend their tap area using ::before. Measure real axes through center.
     function axis(horizontal) {
       let n=0;
       for(let d=-Math.ceil((horizontal?b.width:b.height)/2)-9;d<=Math.ceil((horizontal?b.width:b.height)/2)+9;d++)
         if(hits(e,Math.floor(cx)+(horizontal?d:0),Math.floor(cy)+(horizontal?0:d)))n++;
       return n;
     }
     const axes=e.matches('.premium-crown,.portrait-action')?[axis(true),axis(false)]:null;
     targets.push({name,rect:rect(b),probes,axes});
     const short=axes?Math.min(...axes):Math.min(b.width,b.height);
     if(outside(b))fail.push('clipped '+name);
     if(!probes[0])fail.push('blocked center '+name);
     else if(!probes.every(Boolean)) {
       // A crown is a separate button sitting above the portrait by design.
       const errors = name==='close'||name.startsWith('action') ? fail : warn;
       errors.push('edge '+name);
     }
     if(short<23.95)fail.push('under 24 '+name);
     else if(short<43.95)warn.push('under 44 '+name);
   }
   expect(document.body.dataset.screen==='game','not at table');
   expect(!window.errors.length,'JS '+window.errors.join(','));
   expect(all('#seats .avatar img').filter(e=>e.naturalWidth>0).length===4,'avatars');
   expect(all('#hand .card').length===(['last','replies','trick','sheet'].includes(scene)?8:9),'hand size');
   expect(document.documentElement.scrollWidth<=width+1&&document.documentElement.scrollHeight<=height+1,'page overflow');
   const modal={own:'#reactions-menu',trick:'#last-dialog',sheet:'#sheet',replies:'#reactions-menu'}[scene];
   if(modal){
     expect(visible(q(modal)),'missing '+modal);
     add(modal,q(modal));
     const close=q(modal+' '+(['own','replies'].includes(scene)?'.rx-close':'[data-close]'));
     button(close,'close');
     if(scene==='own'){
       expect(q('#rx-title')?.textContent==='За столом','own reactions');
       expect(all('#reactions-menu [data-reaction]').length===20,'20 reactions');
       all('#reactions-menu [data-reaction]').forEach(e=>{
         button(e,e.dataset.reaction);add(e.dataset.reaction,e,'phrase');
       });
       const {x,y}=target(close);
       const owner=document.elementFromPoint(x,y)?.closest('button');
       if(owner!==close)fail.push('close intercepted by '+(owner?.id||'unknown'));
     }
     if(scene==='replies'){
       expect(q('#rx-title')?.textContent==='Реплики для Чико','wrong player');
       expect(all('#reactions-menu [data-reaction]').length===6,'phrases');
       all('#reactions-menu [data-reaction]').forEach(e=>{
         button(e,e.dataset.reaction);add(e.dataset.reaction,e,'phrase');
         expect(e.dataset.reaction.endsWith('-3'),'wrong addressee');
       });
     }
     if(scene==='trick')expect(all('#last-cards .card').length===4,'last trick cards');
     if(scene==='sheet')expect(visible(q('#history')),'score rows');
   }else{
     for(const id of ['rules-open','sheet-open','last-open']){
       const e=q('#'+id);add(id,e);button(e,id);
       if(id==='last-open')expect(e.disabled===(!['last','premium'].includes(scene)),'last disabled');
     }
     expect(visible(q('#trump')),'trump');
     add('trump',q('#trump'));add('info',q('.table-info'));
     add('decision',q('#decision'));
     const seats=all('#seats .seat');
     expect(seats.length===4,'seats');
     for(const seat of seats){
       const i=seat.dataset.seat,find=s=>seat.querySelector(s);
       for(const [suffix,selector] of [['face','.avatar'],['name','.plaque strong'],['stats','.plaque small'],['call','.joker-call']]){
         add(i+suffix,find(selector));
         if(suffix!=='call')expect(visible(find(selector)),'missing '+i+suffix);
       }
       const face=find('.portrait-action'),crown=find('.premium-crown');
       // Resolve the responsive base in the same container as the portrait.
       const probe=document.createElement('i');
       probe.style.cssText='position:absolute;visibility:hidden;width:var(--portrait-base);height:0';
       find('.identity').append(probe);
       const base=box(probe).width;
       probe.remove();
       expect(base>0&&Math.abs(box(find('.avatar')).width-.75*base)<1,'avatar ratio '+i);
       button(face,i+'avatar');
       if(visible(crown))button(crown,i+'crown');
       seat.querySelectorAll('.back-fan .card').forEach(e=>add(i+'fan',e,'fan'));
       add(i+'played',find('.slot .card'),'played');
     }
     if(width>height&&width/height>=1.2&&height<=900){
       const at=i=>box(q('[data-seat="'+i+'"] .avatar'));
       expect(Math.abs(at(1).top-at(3).top)<=1,'flank alignment');
       expect(at(0).right<width/2&&box(q('#sheet-open')).left>width/2,'tool placement');
     }
     if(scene==='bid'||scene==='premium'){
       expect(visible(q('#decision[data-panel="bid"]'))&&all('.bid-option').length===10,'bid options');
       if(scene==='bid')expect(q('[data-bid="3"]')?.disabled&&all('.bid-option:disabled').length===1,'forbidden bid');
       if(scene==='premium')expect(all('.premium-crown:not([hidden])').length===2,'two crowns');
     }
     if(scene==='joker')expect(all('#actions .suit-button').length===8&&visible(q('#actions .undo')),'joker prompt');
     if(scene==='lead')expect(all('#hand .available').length===9,'all playable');
     if(['response','last'].includes(scene))expect(all('#seats .slot .card').length===3&&all('#hand .available').length,'three on table');
     all('#actions button').forEach((e,i)=>button(e,'action'+i));
     all('#hand .card').forEach((e,i)=>{
       add('card'+i,e,'hand');
       if(!e.classList.contains('available'))return;
       const t=strip(e);
       cards.push({index:i,label:e.getAttribute('aria-label'),...t});
       if(t.length<24)fail.push('exposed <24 card'+i);
       else if(t.length<44)warn.push('exposed <44 card'+i);
     });
     // Hit-test transformed artwork too. Restore all original pointer rules before returning.
     const style=document.createElement('style');
     style.textContent='#game .back-fan .card,#game .slot .card,#game .plaque strong,#game .plaque small,#game .avatar,#game .card,#game #decision,#game #trump {pointer-events:auto!important}';
     document.head.append(style);
     const seen=new Set();
     try{
       for(let i=0;i<parts.length;i++)for(const p of parts.slice(i+1)){
         const a=parts[i],b=p;
         if(a.kind===b.kind&&['hand','played','fan'].includes(a.kind)&&(a.kind!=='fan'||a.name===b.name))continue;
         const x=Math.max(a.b.left,b.b.left),y=Math.max(a.b.top,b.b.top);
         const w=Math.min(a.b.right,b.b.right)-x,h=Math.min(a.b.bottom,b.b.bottom)-y;
         const key=[a.name,b.name].join('/');
         if(w<1||h<1||seen.has(key))continue;
         let shared=0;
         for(let u=.5;u<w;u+=Math.max(1,w/10))for(let v=.5;v<h;v+=Math.max(1,h/10)){
           const els=document.elementsFromPoint(x+u,y+v);
           if(els.includes(a.e)&&els.includes(b.e))shared++;
         }
         if(shared>=2){
           overlaps.push({pair:key,intersection:[x,y,w,h].map(rnd),samples:shared});
           seen.add(key);
           fail.push('overlap '+key);
         }
       }
     }finally{style.remove()}
   }
   return {scene,width,height,fail,warn,targets,cards,overlaps,parts:parts.map(p=>[p.name,...rect(p.b)]),userAgent:navigator.userAgent};
 }
 const open={own:'[data-seat="0"] .portrait-action',joker:'#hand .joker.available',replies:'[data-seat="3"] .portrait-action',trick:'#last-open',sheet:'#sheet-open'};
 return {settle,check,open,target,hits};
})();
