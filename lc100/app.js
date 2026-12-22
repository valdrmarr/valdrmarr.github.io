'use strict';
const $=q=>document.querySelector(q),$$=q=>Array.from(document.querySelectorAll(q));
const icon=name=>'<svg aria-hidden="true"><use href="#'+name+'"/></svg>';
const E=(id,fn)=>$('#'+id).addEventListener('click',fn);
const press=(s,v)=>$(s).setAttribute('aria-pressed',String(v));
const limit=(v,min,max)=>Math.max(min,Math.min(v,max)),pi=Math.PI;
const v=(...a)=>new THREE.Vector3(...a), ids=Object.keys(window.PARTS||{});
const offset={
 body:[0,1.34,-.1],hood:[0,1.74,1.02],roof:[0,2.38,-.27],doorFL:[1.34,1.15,.42],doorFR:[-1.34,1.15,.42],
 doorRL:[1.37,1,-.38],doorRR:[-1.37,1,-.38],hatch:[0,1.45,-1.47],tailgate:[0,.51,-1.7],
 bumperF:[0,.1,2.23],bumperR:[0,.02,-2.36],grille:[0,1,1.65],lampL:[.82,.81,1.22],lampR:[-.82,.81,1.22],
 tailL:[1.05,.65,-1.3],tailR:[-1.05,.65,-1.3],mirrorL:[1.7,1.8,.87],mirrorR:[-1.7,1.8,.87],glass:[0,2.09,.6],
 stepL:[2.24,.14,0],stepR:[-2.24,.14,0],rails:[0,2.98,-.25],fenderL:[1.17,1.18,.79],fenderR:[-1.17,1.18,.79],
 wheelFL:[1.91,0,.98],wheelFR:[-1.91,0,.98],wheelRL:[1.91,0,-1.04],wheelRR:[-1.91,0,-1.04],
 spare:[0,.02,-1.44],frame:[0,.34,-.1],frontAxle:[0,.02,.47],rearAxle:[0,.02,-.58],
 brakes:[0,.03,0],suspensionF:[0,.42,.52],suspensionR:[0,.46,-.55],tank:[.97,.08,-.47],
 exhaust:[-1.24,.1,-.2],engine:[0,.53,1.07],radiator:[0,.31,1.32],battery:[.73,.55,1.08],airbox:[-.73,.55,1.08],
 gearbox:[0,.32,.49],transfer:[0,.21,-.24],driveshaft:[0,-.04,0],
 seatL:[.89,1.77,.4],seatR:[-.89,1.77,.4],sofa:[0,1.88,-.43],dashboard:[0,1.24,.59],steering:[.7,1.72,.38]
};
const colors=[['Тёмный изумруд','#24403f','#294946'],['Серебристый','#adb4b9','#afb7bd'],['Графит','#292b30','#313439'],['Белый перламутр','#eeeae2','#f8f6f1'],['Бордовый','#681728','#812938']];
const views=[['Три четверти',.91,.175],['Спереди',0,.08],['Слева',pi/2,.095],['Сзади',pi,.08],['Справа',-pi/2,.095],['Сверху',0,1.564],['Снизу',0,-1.563],['Под капотом',.12,.84],['Открыть двери',1.27,.26]];
const norm=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[^a-zа-я0-9]/g,'');
const aliases={engine:'мотор v8 4.7 2uz fe двигатель двс бензиновый',gearbox:'коробка передач автомат акпп A750F',transfer:'раздатка раздаточная',airbox:'фильтр воздуховод',battery:'акб',frame:'шасси',brakes:'диск колодки суппорт тормоза',exhaust:'глушитель выхлоп катализатор',glass:'ветровое стекло дворники',tank:'бензобак',sofa:'диван',steering:'руль',dashboard:'торпедо приборы',frontAxle:'передний мост',rearAxle:'редуктор'};
const pad=i=>String(i).padStart(2,'0');
let toast;
function notify(msg){$('#status').textContent=msg;$('#status').hidden=false;clearTimeout(toast);toast=setTimeout(()=>$('#status').hidden=true,2200)}
E('retry',()=>location.reload());
E('assist',()=>$('#about').showModal());$('#about .close').onclick=()=>$('#about').close();
$('#about').onclick=e=>{const r=$('#about').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('#about').close()};
async function launch(){
if(ids.length!==49)throw Error('Missing component descriptions');
const canvas=$('#car'),S=await studio(canvas),{renderer,scene,camera,all,centers,sizes,meshes}=S;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const buttons=$$('#modes button'),ray=new THREE.Raycaster(),pt=new THREE.Vector2();
const panel=$('#panel'),query=$('#query'),slider=$('#slider'),tip=$('#tip');
const dir=Object.fromEntries(ids.map(k=>[k,v(...offset[k])])),hidden=new Set(),hiding=Object.fromEntries(ids.map(k=>[k,0]));
let mode='view',filter='all',section='Все',choice=null,solo=false,spin=false,markers=true,lamps=false,amount=0,expanded=.83,auto=0,transition=0;
let W,H,mobile,landscape,short,dirty=true,initial=true,bay=false,doors=false,lift=0,open=0,selectedMaterial=[],selectedBefore=null;
let yaw=.91,pitch=.175,zoom=1,actualYaw=yaw,actualPitch=pitch,aim=v(),target=v(),pan=v(),dist=11,px=0,py=0;
const pins={hood:[.18,1.27,1.68],wheelFL:[.953,.395,1.58],wheelFR:[-.959,.395,1.58],doorFL:[.958,.996,.351],doorFR:[-.958,.996,.351],wheelRL:[.957,.39,-1.27],wheelRR:[-.966,.39,-1.27],hatch:[0,1.39,-2.32],bumperR:[-.25,.617,-2.49],grille:[0,.959,2.446],roof:[0,1.856,-.73],engine:[0,1.18,1.51],gearbox:[0,.61,.47],rearAxle:[-.1,.41,-1.235],battery:[.562,1.05,1.83],frame:[.51,.49,-.08],airbox:[-.52,1.12,1.53],tank:[.25,.47,-.45],suspensionF:[.59,.48,1.56],brakes:[.79,.44,1.58],radiator:[0,.96,2.32],steering:[.435,1.184,.522],seatL:[.46,1.17,-.12],lampL:[.64,.96,2.36],lampR:[-.64,.96,2.36],tailL:[.77,.93,-2.36],tailR:[-.77,.93,-2.36]};
const marks={};
for(const [k,xyz] of Object.entries(pins)){
 const el=document.createElement('button');el.className='mark';el.setAttribute('aria-label',PARTS[k].name);el.innerHTML=icon('plus');el.hidden=true;
 el.onclick=()=>select(k,false);el.onpointerenter=e=>{if(e.pointerType==='mouse')showTip(k,e.clientX,e.clientY-13)};el.onpointerleave=hideTip;
 $('#marks').append(el);marks[k]={el,point:v(...xyz)}
}
function modelMarkers(){
 const c=Math.cos(actualYaw),left=Math.sin(actualYaw)>0?'L':'R',items=[],project=v(),used=[];
 if(!solo&&!choice&&markers&&!spin&&!pointers.size){
 if(mode==='explode'&&amount>.13)items.push('engine','hood','doorF'+left,'wheelF'+left,'roof','grille','hatch','seatL','battery');
 else if(mode==='xray'){
 const picks=filter==='all'?['engine','gearbox','rearAxle','brakes']:ids.filter(k=>PARTS[k].group===filter&&marks[k]);
 items.push(...picks)
 }else if(bay)items.push('engine','battery','airbox','radiator');
 else if(actualPitch>.99)items.push('roof','hood');
 else if(actualPitch>-.08){
 if(c>.22)items.push('hood');
 if(Math.abs(Math.sin(actualYaw))>.35)items.push('wheelF'+left,'doorF'+left,'wheelR'+left);
 if(c<-.35)items.push('hatch','tail'+left);
 if(c<-.84)items.push('bumperR');
 if(c>.895)items.push('lampL','lampR','grille')
 }}
 for(const [k,{el,point}] of Object.entries(marks)){
 let show=items.includes(k)&&all[k].visible&&!hidden.has(k);
 if(show){
  project.copy(point).applyMatrix4(all[k].matrixWorld).project(camera);
  const x=(1+project.x)*W/2,y=(1-project.y)*H/2;
  show=x>24&&x<W-24&&y>(mobile&&!landscape?115:landscape?49:88)&&y<H-(mobile&&!landscape?140:landscape?51:106)&&Math.abs(project.z)<1&&used.every(([a,b])=>Math.hypot(x-a,y-b)>(mobile?43:61));
  if(show){used.push([x,y]);el.style.transform='translate3d('+x+'px,'+y+'px,0)'}
 }
 el.hidden=!show
 }
}
function resize(){
 W=innerWidth;H=innerHeight;mobile=W<=700;landscape=H<=540&&W>H;short=H<=740;
 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,W<801?2:1.75,Math.sqrt(4000000/(W*H))));renderer.setSize(W,H,false);
 camera.aspect=W/H;camera.updateProjectionMatrix();dirty=true
}
function layout(){
 let top=0,w=W,h=H;
 if(!panel.hidden){if(W>900||landscape)w-=panel.offsetWidth+(landscape?12:34);else {top=mobile?110:74;h=Math.max(80,H-panel.offsetHeight-top)}}
 if(panel.hidden||landscape||W>900){
   top=landscape?43:mobile?(short?177:211):(panel.hidden?H*.145:H*.123);
   h=Math.max(80,H-top-(landscape?49:mobile?(short?121:171):H*.092));
 }
 let cy=top+h*(mobile&&!landscape?.486:.522);
 if(mode!=='view'||solo)cy=top+h*.5;
 const edgeTools=(!panel.hidden&&W<=900||mobile&&!landscape)?0:54;
 let cx=w*.5-(panel.hidden?0:edgeTools*.32);
 let d;
 const fit=(x,y)=>Math.min(Math.max(100,w-edgeTools)/x,h/y);
 if(solo&&choice){
  const b=sizes[choice]; const s=b.length();
  d=fit(s*1.14,s*1.14);
  target.copy(centers[choice]);
 }else if(bay){d=fit(2.51,2.01);target.set(0,.98,1.64)}
 else{
  const side=Math.abs(Math.sin(actualYaw)),flat=Math.abs(Math.sin(actualPitch));
  const ww=mobile&&!landscape?5.66:landscape?6.85:W<=1050?6.14:6.51;
  const hh=mobile&&!landscape?2.99:landscape?2.99:3.24;
  let unit=fit(ww,hh);
  if(flat>.275)unit=Math.min(unit,fit(ww,2.67+flat*(3.46-1.37*side)));
  let ex=fit(mobile&&!landscape?11.55:11.42,6.6+flat*3.29);
  d=1/((1-amount)/unit+amount/(ex*1.075));
  target.set(0,.925+amount*1.29,.0);
 }
 target.add(pan);
 if(!solo&&!bay){
  if(!mobile||landscape){
    // Leave room for the toolbars and the closest wheel when the camera tilts down.
    const tip=Math.min(1,Math.abs(Math.sin(actualPitch))*3.25);
    cx+=Math.sin(actualYaw*2)*w*.017;
    cy-=h*(.019+tip*.021+amount*.031);
    d*=1-.117*amount-.029*tip;
  }else if(!panel.hidden){cy-=h*.035}
 }
 const wanted=H/(2*Math.tan(camera.fov*pi/360)*d*zoom);
 return {cx,cy,wanted}
}
const pivot=v(),arm=v();
function move(k,t){
 const g=all[k],r=hiding[k];g.rotation.set(0,0,0);
 if(solo){g.visible=k===choice;g.scale.setScalar(1);g.position.set(0,0,0);return}
 const muted=mode==='xray'&&filter!=='all'&&PARTS[k].group!==filter;
 g.visible=r<.998&&(!muted||PARTS[k].group==='Кузов');
 if(!g.visible)return;
 const s=1-r*r;
 g.position.copy(dir[k]).multiplyScalar(t+r*.61);g.position.addScaledVector(centers[k],1-s);g.scale.setScalar(s);
 const spread=limit(((panel.hidden?W:W-panel.offsetWidth)/H-1.22)*.46,0,.29)*t;
 g.position.x+=dir[k].x*spread;g.position.z+=dir[k].z*spread;
 if(k==='hood'&&lift>.0001){
  pivot.set(0,1.28,.985);g.rotation.x=-1.03*lift;g.position.add(pivot).sub(arm.copy(pivot).applyQuaternion(g.quaternion))
 }
 if(open>.0001&&/^(door|mirror)/.test(k)){
 const sign=k.endsWith('L')?1:-1;const rear=k.startsWith('doorR');
 pivot.set(.91*sign,1,rear?-.203:.932);g.rotation.y=-sign*open*(rear?.94:1.05);g.position.add(pivot).sub(arm.copy(pivot).applyQuaternion(g.quaternion))
 }
}
function update(now){
 const dt=Math.min(.09,(now-last)/1000);last=now;
 if(auto){
 let x=expanded+dt*.35*auto;
 if(x>=1||x<=0){x=limit(x,0,1);stopAnimation()}
 expanded=x;writeSlide()
 }
 if(spin)yaw+=dt*.32;
 if(!spin&&!auto&&!dirty&&!transition&&!initial){requestAnimationFrame(update);return}
 const t=reduced||initial?1:1-Math.exp(-dt*10.6);
 let anim=!!auto||spin,render=dirty||anim;
 function ease(a,b,m=t){if(Math.abs(a-b)<.00008)return b;anim=render=true;return a+(b-a)*m}
 actualYaw=ease(actualYaw,yaw);actualPitch=ease(actualPitch,pitch);
 amount=ease(amount,mode==='explode'?expanded:0);
 lift=ease(lift,bay?1:0);open=ease(open,doors?1:0);
 const {cx,cy,wanted}=layout();dist=ease(dist,wanted);
 px=ease(px,cx);py=ease(py,cy);
 for(const ax of ['x','y','z'])aim[ax]=ease(aim[ax],target[ax]);
 for(const k of ids)hiding[k]=ease(hiding[k],hidden.has(k)?1:0);
 if(render||initial||transition){
 for(const k of ids)move(k,amount);
 const ct=Math.cos(actualPitch);
 camera.position.set(Math.sin(actualYaw)*ct,Math.sin(actualPitch),Math.cos(actualYaw)*ct).multiplyScalar(dist).add(aim);
 camera.setViewOffset(W,H,W*.5-px,H*.5-py,W,H);camera.lookAt(aim);camera.updateMatrixWorld();
 S.shadows((1-amount*.57)*(mode==='xray'?.52:1)*(1-hidden.size/ids.length)*(hidden.has('body')?.62:1),solo);
 document.body.classList.toggle('closeup',solo||bay||zoom>1.18);
 renderer.render(scene,camera);modelMarkers();
 if(initial){initial=false;$('#wait').hidden=true;document.body.classList.add('ready')}
 dirty=!!anim;transition=Math.max(0,transition-1)
 }
 requestAnimationFrame(update)
}
function writeSlide(){
 const x=Math.round(expanded*100);slider.value=x;slider.style.setProperty('--progress',x+'%');$('#percent').value=x+'%';dirty=true
}
function stopAnimation(){auto=0;$('#animate').innerHTML=icon('play')}
function setSpin(val){spin=val;press('#orbit',spin);dirty=true;hideTip()}
function resetCamera(){
 setSpin(false);pan.set(0,0,0);zoom=1;bay=false;doors=false;
 const k=solo&&choice;
 yaw=k?(/wheel|door|fender|mirror|step/.test(k)?(/R$/.test(k)?-1.2:1.2):/tail|hatch|bumperR|steering/.test(k)?2.63:.76):mode==='view'?.91:mode==='xray'?.96:.92;
 yaw+=Math.round((actualYaw-yaw)/(pi*2))*pi*2;
 pitch=k?(/hood|roof|engine|frame/.test(k)?.77:.26):mode==='view'?.175:mode==='xray'?.33:.39;
 dirty=true
}
function setMode(m){
 leave(false);mode=m;filter='all';document.body.dataset.mode=m;stopAnimation();
 if(m==='explode'&&expanded<.025)expanded=.83;
 writeSlide();for(const b of buttons)b.setAttribute('aria-pressed',b.dataset.mode===m);
 $('#amount').hidden=m!=='explode';$('#rotate').hidden=m!=='view';$('#xfilter').hidden=m!=='xray';
 $$('#xfilter button').forEach(b=>b.classList.toggle('chosen',b.dataset.filter===filter));resetCamera();styleModel();angles(false)
}
function styleModel(){
 for(const [o,mat] of selectedMaterial){o.material=o.userData.original;mat.dispose()}
 selectedMaterial=[];S.theme(mode==='xray',choice);
 if(choice&&!solo&&!hidden.has(choice)){
 all[choice].traverse(obj=>{if(obj.isMesh){
 const m=obj.material.clone();if(m.emissive){m.emissive.set(0xff511c);m.emissiveIntensity=.33}
 selectedMaterial.push([obj,m]);obj.material=m
 }})
 }
 dirty=true;transition=3
}
function showTip(key,x,y){
 if(!key||pointers.size||solo||spin)return hideTip();
 tip.hidden=false;tip.textContent=PARTS[key].name;
 const r=tip.offsetWidth*.5+12;tip.style.left=limit(x,r,W-r)+'px';tip.style.top=Math.max(65,y-16)+'px'
}
function hideTip(){tip.hidden=true}
function pick(x,y){
 if(solo)return null;pt.set(x/W*2-1,1-y/H*2);ray.setFromCamera(pt,camera);
 const hits=ray.intersectObjects(meshes.filter(o=>all[o.userData.key].visible&&!o.userData.ghost&&!hidden.has(o.userData.key)),false);
 return hits.length?hits[0].object.userData.key:null
}
const pointers=new Map();
let down=null,pointBefore=null,gap=0,drag=false,moveEvent,raf=0;
function midpoint(){let a=[...pointers.values()];return [a.reduce((s,p)=>s+p[0],0)/a.length,a.reduce((s,p)=>s+p[1],0)/a.length]}
function span(){let [a,b]=pointers.values();return a&&b?Math.hypot(a[0]-b[0],a[1]-b[1]):0}
function changeZoom(f){zoom=limit(zoom*f,.44,solo?5.6:8);dirty=true;hideTip()}
canvas.addEventListener('contextmenu',e=>e.preventDefault());
canvas.onpointerdown=e=>{
 if(e.button!==0&&e.button!==2)return;angles(false);setSpin(false);
 canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);pointBefore=midpoint();gap=span();
 down=[e.clientX,e.clientY];drag=pointers.size>1||e.button===2;canvas.classList.add('drag');dirty=true
};
canvas.onpointermove=e=>{
 if(!pointers.has(e.pointerId)){
 if(e.pointerType!=='mouse'||solo)return;moveEvent=e;
 if(!raf)raf=requestAnimationFrame(()=>{raf=0;if(pointers.size||spin||solo)return;
 const {clientX:x,clientY:y}=moveEvent;const k=pick(x,y);canvas.style.cursor=k?'pointer':'grab';showTip(k,x,y)});
 return
 }
 pointers.set(e.pointerId,[e.clientX,e.clientY]);const p=midpoint(),dx=p[0]-pointBefore[0],dy=p[1]-pointBefore[1];
 if(down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)drag=true;
 if(pointers.size>1||e.buttons===2||e.shiftKey){
 const g=span();if(gap>0&&g>0)changeZoom(g/gap);gap=g;
 const factor=2*dist*Math.tan(camera.fov*pi/360)/H;
 pan.addScaledVector(v(1,0,0).applyQuaternion(camera.quaternion),-dx*factor);
 pan.addScaledVector(v(0,1,0).applyQuaternion(camera.quaternion),dy*factor);
 pan.clampLength(0,solo&&choice?sizes[choice].length():5);
 }else if(drag){
 yaw-=dx*5.7/Math.min(Math.max(455,W),1050);
 pitch=limit(pitch+dy*4.12/Math.max(500,H),-1.56,1.56)
 }
 pointBefore=p;dirty=true
};
function up(e){
 if(!pointers.has(e.pointerId))return;
 pointers.delete(e.pointerId);dirty=true;
 if(pointers.size){pointBefore=midpoint();gap=span();drag=true;return}
 canvas.classList.remove('drag');
 if(!drag&&down&&e.type==='pointerup'){
 const k=pick(e.clientX,e.clientY);
 if(k)select(k,false);else if(!panel.hidden&&!solo)leave()
 }
 down=null;drag=false
}
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=up;
canvas.onpointerleave=()=>{hideTip();canvas.style.cursor='grab'};
canvas.addEventListener('wheel',e=>{e.preventDefault();changeZoom(Math.exp(-limit(e.deltaY,-150,150)*.00165))},{passive:false});
canvas.ondblclick=()=>{if(choice&&!hidden.has(choice))isolate(!solo)};
function panelOpen(card){
 panel.hidden=false;document.body.classList.add('panel');$('#finder').hidden=card;$('#card').hidden=!card;angles(false);dirty=true;hideTip();setSpin(false);stopAnimation()
}
function leave(recenter=true){
 const was=solo;panel.hidden=true;document.body.classList.remove('panel');choice=null;solo=false;hideTip();styleModel();if(was&&recenter)restoreView()
}
function restoreView(){
 if(selectedBefore){({yaw,pitch,zoom,bay,doors}=selectedBefore);pan.copy(selectedBefore.pan);selectedBefore=null;dirty=true}
 else resetCamera()
}
function catalog(){
 if(solo)restoreView();solo=false;choice=null;panelOpen(false);styleModel();results()
}
function results(){
 const q=norm(query.value);$('#results').replaceChildren();let count=0;
 for(const [i,k] of ids.entries()){
 const row=PARTS[k];
 if(section!=='Все'&&section!==row.group)continue;
 const codes=k.startsWith('wheel')?'шина диск резина колесо':aliases[k]||'';
 if(q&&!norm(row.name+codes+row.fact+row.group).includes(q)&&q!==pad(i+1))continue;
 const b=document.createElement('button');b.innerHTML='<span>'+pad(i+1)+'</span>'+row.name+icon(hidden.has(k)?'hide':'next');b.classList.toggle('removed',hidden.has(k));
 b.onclick=()=>select(k,true);$('#results').append(b);count++
 }
 if(!count)$('#results').innerHTML='<p>Совпадений нет. Измените запрос или выберите «Все».</p>'
}
function info(){
 const k=choice,r=PARTS[k],gone=hidden.has(k),i=ids.indexOf(k);
 $('#pager span').textContent=pad(i+1)+' / '+ids.length;
 $('#copy').innerHTML='<h4>'+r.group+(gone?' · снято':'')+'</h4><h2>'+r.name+'</h2><p>'+r.desc+'</p><div class="fact">'+r.fact+'</div><h3>Как устроено</h3><p>'+r.detail+'</p>'+(k==='bumperF'?'<p>На 3D-модели показан тюнинговый бампер. Описание относится к штатной конструкции.</p>':'')+'<a href="'+r.source+'" target="_blank" rel="noopener">'+(r.source.includes('diagram/')?'Схема в каталоге':'Источник данных')+' '+icon('arrow')+'</a>';
 if(mode==='view'&&!gone&&/^(hood|door)/.test(k)){
 const b=document.createElement('button');b.className='soft openpart';b.style.cssText='display:flex;margin:14px 0 0;padding:0 15px';b.textContent=k==='hood'?'Заглянуть под капот':'Открыть двери';
 b.onclick=()=>{const left=k.endsWith('L');leave(false);resetCamera();if(k==='hood'){bay=true;yaw=.12;pitch=.84}else{doors=true;yaw=left?1.27:-1.27;pitch=.26}};
 $('#copy').append(b)
}
 $('#copy').scrollTop=0;$('#inspect').innerHTML=icon(solo?'back':'cube')+(solo?'К машине':'Рассмотреть');$('#take').innerHTML=icon(gone?'plus':'minus')+(gone?'Установить':'Снять деталь')
}
function isolate(val){
 if(val&&!solo)selectedBefore={yaw,pitch,zoom,bay,doors,pan:pan.clone()};solo=val;
 if(solo){resetCamera();initial=true}else restoreView();
 styleModel();info()
}
function select(k,inspect){
 if(!PARTS[k])return;
 panelOpen(true);choice=k;
 if(inspect)isolate(true);else {if(solo)restoreView();solo=false;styleModel();info()}
}
function changeHidden(){
 const k=choice,was=hidden.has(k);if(was)hidden.delete(k);else hidden.add(k);
 if(solo)restoreView();solo=false;leave(false);restoreUI();
 if(was&&mode==='xray'&&S.shell(k))setMode('view');
 notify(PARTS[k].name+(was?' · на месте':' · снято'))
}
function restoreUI(){
 $('#restore').hidden=!hidden.size;$('#rebuild span').textContent='Вернуть всё · '+hidden.size;dirty=true
}
function angles(show){$('#presets').hidden=!show;$('#angle').setAttribute('aria-expanded',show)}
for(const [i,[name,a,b]] of views.entries()){
 const btn=document.createElement('button');btn.textContent=name;btn.onclick=()=>{
 leave(false);if(i>=7)setMode('view');resetCamera();yaw=a+Math.round((actualYaw-a)/(2*pi))*pi*2;pitch=b;bay=i===7;doors=i===8;angles(false);dirty=true
 };$('#presets').append(btn)
}
for(const group of ['Все','Кузов','Двигатель','Трансмиссия','Шасси','Салон']){
 const b=document.createElement('button');b.textContent=group;b.classList.toggle('chosen',group===section);
 b.onclick=()=>{section=group;$$('#filters button').forEach(e=>e.classList.toggle('chosen',e===b));results();$('#results').scrollTop=0};$('#filters').append(b)
}
for(const [i,[name,paint,swatch]] of colors.entries()){
 const b=document.createElement('button');b.title=name;b.setAttribute('aria-label',name);b.style.setProperty('--swatch',swatch);b.setAttribute('aria-pressed',i===0);
 b.onclick=()=>{S.color(paint);$$('#paints button').forEach(e=>e.setAttribute('aria-pressed',e===b));$('#paintname').textContent=name;dirty=true};
 $('#paints').append(b)
}
S.color(colors[0][1]);
query.oninput=results;buttons.forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
E('catalog',()=>!panel.hidden&&!$('#finder').hidden?leave():catalog());E('tocatalog',catalog);
$$('#panel .close').forEach(b=>b.onclick=()=>leave());E('prev',()=>select(ids[(ids.indexOf(choice)+ids.length-1)%ids.length],true));E('nextpart',()=>select(ids[(ids.indexOf(choice)+1)%ids.length],true));
E('inspect',()=>isolate(!solo));E('take',changeHidden);E('rebuild',()=>{hidden.clear();restoreUI();if(bay||doors)resetCamera();notify('Все детали на месте')});
E('zin',()=>changeZoom(1.23));E('zout',()=>changeZoom(1/1.23));E('home',resetCamera);
E('points',()=>{markers=!markers;press('#points',markers);hideTip();dirty=true});
E('lamps',()=>{lamps=!lamps;press('#lamps',lamps);S.lights(lamps);dirty=true});
if(!document.fullscreenEnabled)$('#full').hidden=true;
E('full',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{notify('Полноэкранный режим недоступен')}});
E('angle',()=>angles($('#presets').hidden));document.addEventListener('pointerdown',e=>{if(!e.target.closest('#angles'))angles(false)});
E('orbit',()=>setSpin(!spin));
slider.oninput=()=>{stopAnimation();expanded=Number(slider.value)/100;writeSlide()};E('animate',()=>{if(auto)stopAnimation();else {auto=expanded>.5?-1:1;$('#animate').innerHTML=icon('pause')}});
$$('#xfilter button').forEach(b=>b.onclick=()=>{leave();filter=b.dataset.filter;$$('#xfilter button').forEach(t=>t.classList.toggle('chosen',b===t));styleModel()});
window.addEventListener('keydown',e=>{
 if($('#about').open)return;
 if(e.key==='Escape'){if(!$('#presets').hidden)angles(false);else if(solo)isolate(false);else if(!panel.hidden)leave();else{setSpin(false);if(bay||doors)resetCamera()}return}
 if(e.target.tagName==='INPUT')return;
 if(e.key==='ArrowRight')yaw-=.17;else if(e.key==='ArrowLeft')yaw+=.17;
 else if(e.key==='ArrowUp')pitch=limit(pitch+.13,-1.56,1.56);else if(e.key==='ArrowDown')pitch=limit(pitch-.13,-1.56,1.56);
 else if(e.key==='+'||e.key==='=')changeZoom(1.23);else if(e.key==='-')changeZoom(1/1.23);else if(e.code==='KeyR')resetCamera();else return;
 e.preventDefault();dirty=true
});
let last=performance.now();window.addEventListener('resize',resize);resize();setMode('view');update(last)
}
launch().catch(err=>{console.error(err);$('#wait').hidden=true;$('#fail').hidden=false})
