(()=>{
'use strict';
const $=id=>document.getElementById(id);
let app=$('app');
const box=$('overlay'),game=$('game');
const icons={
sound:'M3 9h4l6-6v18l-6-6H3z M17 7q5 5 0 10M20 4q7 8 0 16',
mute:'M3 9h4l6-6v18l-6-6H3z M17 9l6 6M23 9l-6 6',
book:'M12 6Q8 2 1.5 4v16q5.5-2 10.5 1 5-3 10.5-1V4Q16 2 12 6v15',
settings:'M10 2h4l.6 2.4 2 .8 2.2-1.1 2.9 2.8-1.2 2.3.8 1.9 2.1.5v3.8l-2.4.7-.7 1.9 1 2-2.7 2.9-2.2-1.2-1.9.9-.5 2.3h-4l-.6-2.4-2-.8-2.2 1.1L2.4 20l1.1-2.2-.8-1.9-2.2-.6v-3.8l2.3-.6.8-2-1.1-2.1 2.8-2.8 2.2 1.1 1.9-.8Z M16 13.2a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
home:'M2 11L12 2l10 9M4.2 9v12h5.3v-6.7h5V21h5.3V9',
rank:'M2.5 13h4.8v8H2.5zM9.6 8h4.8v13H9.6zM16.8 3h4.8v18h-4.8z',
friends:'M14 7.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0 M1 21a8.5 7.2 0 0 1 17 0zM16.2 3.8a4.1 4.1 0 1 1 0 7.6 M16 13.8q7 .9 7 7h-5',
medals:'M8 10L3 2h18l-5 8M9 2l4.4 7 M19 15.6a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M12 12.6l.9 2 2.2.3-1.6 1.5.4 2.1-1.9-1-1.9 1 .4-2.1-1.6-1.5 2.2-.3z',
profile:'M16.4 7a4.4 4.4 0 1 1-8.8 0 4.4 4.4 0 1 1 8.8 0 M2.8 21a9.2 7.4 0 0 1 18.4 0z',
spark:'M12 1C13.7 8.3 15.7 10.3 23 12 15.7 13.7 13.7 15.7 12 23 10.3 15.7 8.3 13.7 1 12 8.3 10.3 10.3 8.3 12 1Z',
back:'M21 12H3M11 4l-8 8 8 8', arrow:'M3 12h18m-8-8 8 8-8 8',chev:'M9 5l7 7-7 7',
x:'M5 5l14 14m-14 0L19 5', check:'M4 13l5 5L21 6',copy:'M9 8h12v13H9zM15 5V3H4v12h2',
edit:'M15 5l4 4M4 16L17 3Q19 1 22 6L9 20l-6 1Z',
quick:'M14 1L4 14h7l-1 9L21 9h-8z',cards:'M4 5l8-3 2 4H8v12l-4-13zm4 1h13v16H8z M14.5 10l3 4-3 4-3-4z',
cup:'M6 3H18V9Q18 15 12 15T6 9Z M6 5H2Q2 12 7 12M18 5h4q0 7-5 7M12 15v6M7 21h10',
add:'M12 4v16M4 12h16',mail:'M2 5h20v14H2zM2 5l10 8L22 5',
eye:'M2 12Q12 -2 22 12Q12 26 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
lock:'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6',device:'M6 2h12v20H6zM10 19h4',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2C5 7 5 17 12 22 19 17 19 7 12 2',
download:'M12 3v12M6 10l6 6 6-6M3 16v5h18v-5',
};
const ico=(n,extra='')=>'<svg aria-hidden="true" class="ico'+(extra?' '+extra:'')+'" viewBox="'+(n==='settings'?'-1 0 26 26':'0 0 24 24')+'"><path '+(n==='spark'?'fill="currentColor" ':'')+'d="'+icons[n]+'"/></svg>';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(a,t,c='plainbtn',attributes='')=>'<button type="button" class="'+c+'" data-a="'+a+'" '+attributes+'>'+t+'</button>';
const ib=(n,a,label,c='hotkey')=>btn(a,ico(n),c,'aria-label="'+label+'" title="'+label+'"');
const gem='<div class="gem" aria-hidden="true"><svg viewBox="0 0 62 44" fill="none" stroke="currentColor" stroke-width="2.7"><path d="M5 22l8-8 8 8-8 8ZM23 10l8-8 8 8-8 8ZM23 34l8-8 8 8-8 8ZM41 22l8-8 8 8-8 8ZM17 22L31 8l14 14-14 14Z"/></svg></div>';

const key='iron-joker.club-settings', statKey='iron-joker.club-stats';
const themes=[
 {id:'club',name:'Горный клуб'},
 {id:'fan',name:'Веер'},
 {id:'trick',name:'Фокус Сырдона'},
 {id:'flight',name:'Полёт карт'}
];
const levels=['novice','amateur','pro'], penalties=[400,800,500,1000], orientations=['auto','landscape','portrait'];
// Same editions and preview suits as the 0.6.4 table catalog.
const deckCatalog={
 default:{name:'Ирон Джокер',king:0,queen:1,
  description:'Тёплая бумага, строгая гравюра и два джокера в золоте и серебре. На тёмной рубашке тонкий латунный узор.'},
 bee:{name:'Пчёлка USA',king:0,queen:1,
  description:'Синяя ромбовидная сетка и две встречные пчёлы на рубашке. Фигуры в традиционном американском стиле.'},
 atlas:{name:'Атласная · 1863',king:3,queen:2,
  description:'Герои с эскизов Адольфа Шарлеманя в оттенках охры, синего и алого. Знакомые русские буквы и розовая рубашка.'},
 russian:{name:'Русский стиль · 1911',king:1,queen:2,
  description:'Портреты с исторических карт в парадных нарядах. Детали костюмов перекликаются с золотым орнаментом рубашки.'}
};
const decks=Object.keys(deckCatalog);
function savedDeck(id,fallback='default'){
 return id==='standard'?'bee':valid(id,decks,fallback)
}
const read=k=>{try{return ClubStore.getItem(k)}catch{return null}};
const json=k=>{try{return JSON.parse(read(k))||{}}catch{return {}}};
const valid=(val,list,fallback)=>list.includes(val)?val:fallback;
const natural=value=>Number.isSafeInteger(value)&&value>=0?value:0;
const cleanNick=n=>String(n||'').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,24);
const stored=json(key), tablePrefs=json('iron-joker.table-options'), counts=json(statKey);
const state={
 theme:valid(stored.theme,themes.map(t=>t.id),themes[0].id),
 nickname:cleanNick(read('iron-joker.nickname')||stored.nick),
 face:valid(stored.avatar,Array.from({length:19},(_,i)=>i),0),flag:typeof stored.flag==='string'?stored.flag:'',
 ai:levels.indexOf(valid(read('iron-joker.bot-difficulty')||stored.difficulty,levels,'amateur')),
 pairs:stored.format==='pairs',penalty:valid(tablePrefs.penalty??stored.penalty,penalties,500),
 deckId:savedDeck(tablePrefs.deckId,savedDeck(stored.deckId)),orient:valid(read('iron-joker.orientation.v1'),orientations,'auto'),
 hints:read('iron-joker.card-hints')==='1',reduced:read('iron-joker.card-motion')==='reduced',vibe:stored.vibe!==false,
 played:natural(counts.played),hits:natural(counts.hits),taken:natural(counts.taken),matches:natural(counts.matches),
 best:Number.isFinite(counts.best)?counts.best:null,last:Array.isArray(counts.last)?counts.last:null
};
const person=()=>state;
Object.defineProperty(state,'name',{get(){return state.nickname},set(n){state.nickname=n}});
const me=()=>esc(state.nickname||'Гость');
function save(){
 try{
  ClubStore.setItem(key,JSON.stringify({...json(key),nick:state.nickname,avatar:state.face,flag:state.flag,theme:state.theme,
    difficulty:levels[state.ai],format:state.pairs?'pairs':'solo',penalty:state.penalty,deckId:state.deckId,vibe:state.vibe}));
  if(state.nickname)ClubStore.setItem('iron-joker.nickname',state.nickname);
  ClubStore.setItem('iron-joker.table-options',JSON.stringify({deckId:state.deckId,penalty:state.penalty}));
  ClubStore.setItem('iron-joker.bot-difficulty',levels[state.ai]);
  ClubStore.setItem('iron-joker.orientation.v1',state.orient);
  ClubStore.setItem('iron-joker.card-hints',state.hints?'1':'0');
  ClubStore.setItem('iron-joker.card-motion',state.reduced?'reduced':'full');
  ClubAccount.schedule();return true
 }catch{toast('Чтобы сохранить настройки, разреши хранение данных сайта.');return false}
}
function interruptedSolo(){
 const solo=json('trick-table.match.v1');
 return !solo.online&&solo.phase&&solo.phase!=='end'&&solo.players?.length===4;
}
// Keep the launch target separate from an interrupted game with bots. An old
// invitation, a reserved seat and a finished match are not games in progress.
const seatPrefix='iron-joker.server-seat.v1.';
const tableConfig=document.querySelector('script[data-relay][src*="menu.js"]')?.dataset;
const checks=new Map();
function savedSeats(){
 const seats=[];
 try{
  for(const k of ClubStore.keys()){
   if(!k?.startsWith(seatPrefix))continue;
   const seat=json(k);
   if(k!==seatPrefix+seat.code||!/^[JSR][ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/.test(seat.code)||
      !/^[0-9a-f]{64}$/.test(seat.token)||seat.confirmed===false||seat.ended===true||
      !Number.isFinite(seat.seen)||seat.seen>Date.now()+60000||Date.now()-seat.seen>=86400000)continue;
   seats.push(seat);
  }
 }catch{}
 return seats.sort((a,b)=>b.seen-a.seen).slice(0,12)
}
function checkedSeat(seat){
 const entry=checks.get(seat.code);
 return entry?.token===seat.token&&entry.seen===seat.seen?entry:null;
}
function inProgress(seat){
 return checkedSeat(seat)?.active??(seat.confirmed===true&&seat.started===true&&seat.ended===false);
}
function activeSeat(){
 return savedSeats().find(inProgress);
}
const hasSavedTable=()=>!!activeSeat();
async function inspectSeat({code,token}){
 const rid=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
 const payload={op:'inspect',rid,token};
 if(code[0]==='J'&&window.ClubTransport)return window.ClubTransport.post(code,payload,{timeout:3500});
 // Endpoint comes exclusively from the bundled script, never a link or a save.
 const source=code[0]==='S'?tableConfig.relay:tableConfig.tables;
 const origin=source==='same-origin'?location.origin:new URL(source).origin;
 if(origin!==location.origin&&!origin.startsWith('https://'))throw Error();
 const wire=code.replace(/^R/,'S');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),3500);
 try{
  const response=await fetch(origin+'/api/table/'+wire,{method:'POST',body:JSON.stringify(payload),
   headers:{'Content-Type':code[0]==='R'||origin===location.origin?'application/json':'text/plain;charset=UTF-8'},
   credentials:'omit',mode:'cors',redirect:'error',cache:'no-store',referrerPolicy:'strict-origin',signal:controller.signal});
  const packet=await response.json();
  if(packet?.rid!==rid)throw Error();
  if(!response.ok||packet.error)throw Object.assign(Error(),{status:packet.status||response.status,confirmed:!!packet.error});
  return packet;
 }finally{clearTimeout(timer)}
}
function updateReturnButton(){
 const active=hasSavedTable(),home=app.querySelector('.lobby');
 if(home&&home.classList.contains('hasMatch')!==active){
  home.classList.toggle('hasMatch',active);
  home.querySelector('.summary').innerHTML=homeSummary(active);
  home.querySelector('.startButtons .primary').outerHTML=homePrimary(active);
  sizeHome();
 }else if(view==='friends'&&!modal&&!!app.querySelector('[data-a="resume"]')!==active)refresh()
}
let checking=false,recheck=false,checkTimer;
async function checkSeats(){
 clearTimeout(checkTimer);
 updateReturnButton();
 if(document.hidden||navigator.onLine===false)return;
 if(checking){recheck=true;return}
 checking=true;
 // A read-only check cannot claim a seat, affect presence or stop a bot.
 // Try most recent first, never refresh every seat on each redraw.
 const seats=savedSeats(),unavailable=new Set();
 for(const seat of seats){
  if(document.hidden||recheck||navigator.onLine===false)break;
  const previous=checkedSeat(seat);
  if(previous?.next>Date.now()){
   if(previous.active)break;
   continue
  }
  if(unavailable.has(seat.code[0]))continue;
  let active=inProgress(seat);
  let delay=12000;
  try{
   const info=await inspectSeat(seat);
   if(typeof info?.seated==='boolean'&&typeof info.started==='boolean'&&typeof info.ended==='boolean'){
    active=info.seated&&info.started&&!info.ended;
    delay=info.seated&&!info.ended?(active?30000:15000):300000;
   }else unavailable.add(seat.code[0]);
  }catch(e){
   // A timeout is not evidence the player lost their seat.
   if(e.confirmed&&[403,404,410].includes(e.status)){active=false;delay=300000}
   else unavailable.add(seat.code[0]);
  }
  checks.set(seat.code,{token:seat.token,seen:seat.seen,active,next:Date.now()+delay});
  updateReturnButton();
  if(active)break;
 }
 checking=false;
 if(recheck){recheck=false;checkSeats()}
 else if(seats.length&&!document.hidden)checkTimer=setTimeout(checkSeats,15000)
}
let view='home',trail=[],modal='',toastTimer,editAvatar=0,achieve=0,nextMode='';

const avatar=i=>{
 const n=i===-1?person().face:i;
 return '<span class="avatar face'+(Number.isInteger(n)&&n>=0&&n<19?n:0)+'"></span>'
};
const av=(i=-1,live=false)=>'<span class="ava'+(live?' online':'')+'">'+avatar(i)+'</span>';
const mark=()=>'<span class="mark" role="img" aria-label="Горная пика"></span>';
// A single live navigation bar stays mounted while sections change.
const navs=[['home','Главная'],['rank','Рейтинг'],['friends','Друзья'],['profile','Профиль']];
const rootTab=id=>navs.findIndex(([tab])=>tab===id);
const rail=$('clubNav');
rail.innerHTML='<i aria-hidden="true"></i>'+navs.map(([id,n])=>{
 const icon=ico(id==='rank'?'cup':id);
 // Keep a single accessible label, button and hit target. The highlight
 // uses the same vector path and is only painted during a crossfade or on
 // the current tab. No clones or layout reads are needed on a second tap.
 const normal='<span class="railInk">'+icon+'<span>'+n+'</span></span>';
 const active='<span class="railInk" aria-hidden="true" data-label="'+n+'">'+icon+'</span>';
 return btn('go:'+id,normal+active,'railButton')
}).join('');
const line=rail.firstElementChild,glide='cubic-bezier(.2,.8,.2,1)';
const drawer='cubic-bezier(.32,.72,0,1)', easeOut='cubic-bezier(.23,1,.32,1)';
let keyboard=false,railMotion;
const canAnimate=()=>!keyboard&&!document.hidden&&typeof app.animate==='function';
const pageTiming=()=>ClubShell.quiet()?{duration:140,easing:'linear'}:{duration:600,easing:glide};
function updateRail(){
 const parent=view==='medals'?'profile':rootTab(view)>=0?view:trail.slice().reverse().find(entry=>rootTab(entry.id)>=0)?.id||'home';
 const next=String(rootTab(parent));
 const previous=line.style.getPropertyValue('--tab');
 if(previous!==next){
  // The marker spans one tab. Read the live transform only if a tap
  // retargets a slide in progress. Percentages follow viewport changes.
  const moving=previous!==''&&canAnimate();
  const position=i=>'translateX('+(100*Number(i))+'%)';
  const from=moving&&!ClubShell.quiet()?
   (railMotion?.playState==='running'?getComputedStyle(line).transform:position(previous)):null;
  railMotion?.cancel();
  line.style.setProperty('--tab',next);
  if(moving)railMotion=line.animate(from?[{transform:from},{transform:position(next)}]:[{opacity:0},{opacity:1}],pageTiming());
 }
 for(const button of rail.querySelectorAll('button')){
  if(button.dataset.a==='go:'+parent)button.setAttribute('aria-current',view===parent?'page':'location');
  else button.removeAttribute('aria-current')
 }
}
function toast(text){$('toast').textContent=text;$('toast').className='on';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').className='',2600)}
function setOrient(){
 const orient=window.ClubScreen?.followViewport||state.orient==='auto'?'':state.orient;
 if(game.className!==orient)game.className=orient;
}
const shade=document.createElement('div');
shade.className='dialogShade';
box.before(shade);
let opener;
// Only the scrim fades. Fading the ancestor as well would square the
// opacity of the sheet and expose the underlying page on every nested step.
function moveDialog(opening,nested=false){
 const panel=box.firstElementChild,still=ClubShell.quiet();
 const sheet=!still&&panel.classList.contains('setupSheet')&&getComputedStyle(panel).alignSelf==='end';
 const duration=still?(opening?140:100):sheet?(opening?300:220):opening?220:160;
 const rest={opacity:1,transform:'none'};
 const pose=sheet?{opacity:1,transform:'translateY(100%)'}:
  {opacity:0,transform:nested?'translateX(6%)':'translateY(17px) scale(.97)'};
 const current=opening?pose:getComputedStyle(panel);
 const start={opacity:current.opacity,transform:current.transform};
 if(still){delete start.transform;delete rest.transform}
 if(!opening)panel.getAnimations().forEach(a=>a.cancel());

 return panel.animate(opening?[start,rest]:[start,still?{opacity:0}:pose],{
  duration,easing:still?'linear':sheet?drawer:easeOut,fill:opening?'none':'forwards'
 });
}
function hideModal(){
 if(!modal)return;
 modal='';shade.classList.remove('lit');app.inert=rail.inert=false;
 const panel=box.firstElementChild;
 box.inert=true;
 if(opener?.isConnected)opener.focus({preventScroll:true});
 opener=null;
 function clear(){
  if(!modal&&panel===box.firstElementChild){box.hidden=true;box.replaceChildren()}
 }
 if(canAnimate()){
  const exit=moveDialog(false);
  exit.onfinish=exit.oncancel=clear;
 }else clear()
}

const peak='<img class="peak" alt="" src="/iron-joker/mountain.svg">';
let releaseDepth=null;
function themeArt(){
 const club=state.theme==='club',trick=state.theme==='trick';
 const label=club?'Раздвинуть карты':trick?'Раскрутить Джокера':'Повторить анимацию карт';
 const scene='<button type="button" class="depthStage pending" disabled aria-label="'+label+'"'+
   (club?' aria-pressed="false"':'')+'><img alt="" src="/iron-joker/themes/'+state.theme+'-still.webp"><canvas hidden></canvas></button>';
 if(club)return '<div class="green"><div class="pack"></div>'+scene+'</div>';
 if(trick)return '<div class="black"><div class="prints"></div><div class="fall"></div>'+scene+'</div>';
 const fan=state.theme==='fan';
 const lamp=fan?'<div class="glow"></div><div class="beam"></div>':'';
 return '<div class="'+(fan?'red':'cascade')+'">'+lamp+scene+'</div>'
}

const homeSummary=active=>active?btn('go:play',ico('add')+'Новая партия','homeNew'):
   '<span>4 игрока</span><i></i><span>20 раздач</span><i></i><span>по 9 карт</span>';
const homePrimary=active=>btn(active?'resume':'go:play',ico('cards','cards')+'<span>'+(active?(state.theme==='fan'?'Вернуться':'Вернуться за стол'):'Играть')+'</span>'+ico('arrow','arrow'),'primary',active?'aria-label="Вернуться за стол"':'');
function lobby(){
 const active=hasSavedTable();
 const profile=btn('go:profile','<span class="ava">'+avatar(-1)+(myFlag()?flagIcon(myFlag()):'')+'</span><span class="homeName"><strong>'+me()+'</strong><small>'+
   (person().name?'Профиль':'Выбрать имя')+ico('chev')+'</small></span>','homeProfile','aria-label="Открыть профиль"');
 const tools='<div class="homeTools"><span id="soundSlot"></span>'+ib('book','go:rules','Правила')+ib('settings','go:settings','Настройки')+'</div>';
 const title='<div class="heading"><div class="badge"><i></i>'+peak+'<span>Горный клуб</span><i></i></div><h1>Ирон <em>Джокер</em></h1></div>';
 const summary=homeSummary(active),primary=homePrimary(active);
 const secondary=btn('launch:friends',ico('friends')+'<span>С друзьями</span>'+ico('arrow','arrow'),'invite');
 return '<div class="lobby '+state.theme+(ClubShell.quiet()?'':' live')+(active?' hasMatch':'')+'" data-theme="'+state.theme+'">'+
  '<div class="homeSafe"><header>'+profile+tools+'</header>'+
  '<div class="homeStage"><div class="homeArt">'+themeArt()+'</div>'+title+
  '<div class="summary">'+summary+'</div><div class="startButtons">'+primary+secondary+'</div></div>'+
  '</div><div class="dust" aria-hidden="true"></div></div>'
}

// Artwork and buttons share the same design coordinates. The header and navigation
// use the physical safe area, including the game's manually selected orientation.
function sizeHome(){
 const safe=homePlane?.querySelector('.homeSafe');
 if(homePlane?.hidden)return;
 if(!safe)return;
 const w=safe.clientWidth,h=safe.clientHeight;
 const wide=w>=h*1.12;
 const short=!wide&&h<1.91*w;
 const scale=wide?Math.min(w/810,h/390):Math.min(w/390,h/(short?790:844));
 const lobby=safe.parentElement;
 lobby.classList.toggle('ls',wide);
 lobby.classList.toggle('shortHome',short);
 lobby.classList.toggle('compactHome',scale<.83);
 lobby.classList.toggle('roomyHome',wide?w>875*scale:w>413*scale);
 lobby.style.setProperty('--homeScale',String(scale));
}
const homeSize=typeof ResizeObserver==='function'?new ResizeObserver(sizeHome):null;
if(!homeSize)window.addEventListener('resize',sizeHome);

function themePicker(){
 const choices=themes.map(({id,name})=>{
  const selected=id===state.theme;
  return btn('theme:'+id,'<img alt="" src="/iron-joker/themes/'+id+'-thumb.webp"><span>'+name+'</span>'+(selected?ico('check'):''),
   'themeOption'+(selected?' sel':''),'aria-pressed="'+selected+'"')
 }).join('');
 dialog('Темы','<div class="themeOptions">'+choices+'</div>'+info('Выбери тему, чтобы открыть главное меню. Оформление игрового стола останется прежним.'));
 box.querySelector('.pop').classList.add('themeDialog');
}

// Settings change from one column to two. The old scroll offset can put
// the newly selected row behind the header after the device turns.
function revealScreenChoice(){
 const panel=$('scroll');
 const choice=panel?.querySelector('[data-a="orient:'+orientations.indexOf(state.orient)+'"]');
 if(!choice||state.orient==='auto')return;
 const query=matchMedia('(orientation: landscape)');
 const target=state.orient==='landscape';
 const reveal=()=>requestAnimationFrame(()=>{
  if(!choice.isConnected||query.matches!==target)return;
  const row=choice.getBoundingClientRect(),box=panel.getBoundingClientRect();
  if(row.top<box.top||row.bottom>box.bottom)
   panel.scrollTop+=row.top-box.top-(box.height-row.height)/2;
 });
 if(query.matches===target)reveal();
 else{
  query.addEventListener?.('change',reveal,{once:true});
  setTimeout(()=>query.removeEventListener?.('change',reveal),8000);
 }
}
function remember(){
 return {id:view,scroll:$('scroll')?.scrollTop||0,
  open:Array.from(app.querySelectorAll('.rules details'),section=>section.open)}
}
function restore(saved){
 if(!saved||saved.id!==view)return;
 app.querySelectorAll('.rules details').forEach((section,i)=>section.open=saved.open[i]);
 if($('scroll'))$('scroll').scrollTop=saved.scroll
}
function refresh(){if(run){refreshPending=true;return}const saved=remember();render();restore(saved)}
function dialog(title,content,prepare){
 clearTimeout(toastTimer);$('toast').className='';
 const nested=!!modal;
 if(!nested)opener=document.activeElement;
 shade.classList.add('lit');
 box.inert=false;
 modal=title;app.inert=rail.inert=true;box.innerHTML='<section class="pop" role="dialog" aria-modal="true" aria-label="'+title+'"><div class="bar"><h2>'+title+'</h2>'+ib('x','close','Закрыть','circle')+'</div><div class="poptext">'+content+'</div></section>';box.hidden=false;
 if(box.querySelector('.gameSetup'))box.firstElementChild.classList.add('setupSheet');
 // Apply the final panel dimensions and select a single focus target
 // before any focus, scroll or animation measurement can force layout.
 const focus=prepare?.(box.firstElementChild);
 if(canAnimate())moveDialog(true,nested);
 if(focus){
  focus.focus({preventScroll:true});
  focus.scrollIntoView?.({block:'nearest'});
  return
 }
 const first=box.querySelector('input:not([readonly])');
 if(first&&first.id!=='nickname'&&(first.id!=='flagQuery'||matchMedia('(pointer:fine)').matches))first.focus();
 else box.querySelector('.sel, .bar button')?.focus({preventScroll:true})
}
function confirm(title,desc,yes,act,no='close',decline='Отмена'){dialog(title,'<p>'+desc+'</p><div class="actions">'+btn(act,yes,'goldbtn')+btn(no,decline)+'</div>')}
function segments(which,items,index){
 const row=items.map((s,i)=>btn(which+':'+i,s,i===index?'pressed':'','aria-pressed="'+(i===index)+'"')).join('');
 return '<div class="tabs segmented" style="--parts:'+items.length+';--choice:'+index+'"><i aria-hidden="true"></i>'+row+'</div>'
}
function selectSegment(root,action,index){
 const target=root.querySelector('[data-a="'+action+':'+index+'"]');
 if(!target)return;
 const row=target.parentElement;
 row.style.setProperty('--choice',index);
 for(const button of row.querySelectorAll('button')){
  button.classList.toggle('pressed',button===target);
  button.setAttribute('aria-pressed',String(button===target))
 }
}
const one=(title,desc,icon,act,extra='')=>btn(act,'<span class="symbol">'+ico(icon)+'</span><span class="desc"><strong>'+title+'</strong><small>'+desc+'</small></span>'+(extra||ico('chev')),'choice');
const master=(title,text)=>'<aside class="guide"><div class="gmsg"><div class="kicker">Мастер игры</div><h2>'+title+'</h2><p>'+text+'</p></div></aside>';
const info=s=>'<p class="hint">'+s+'</p>';
const two=(left,right)=>'<div class="split">'+left+'<div class="right">'+right+'</div></div>';
const listing=html=>'<div class="listing">'+html+'</div>';
const mode=(name,txt,icon,act)=>one(name,txt,icon,act);
const toggle=(field,label,help='')=>btn('flip:'+field,'<span>'+label+(help?'<small>'+help+'</small>':'')+'</span><span class="switch"></span>','toggleRow','role="switch" aria-checked="'+state[field]+'"');
const startBots=()=>mode('С ботами','Полная партия · 20 раздач','cards','launch:bots');
const friendsGame=()=>mode('С друзьями','Создать стол или войти по коду','friends','launch:friends');

const countries=window.clubCountries;
const flagMap=new Map(countries.map(v=>[v.code,v]));
const knownFlag=code=>flagMap.has(code)?code:'';
const myFlag=()=>knownFlag(person().flag);
let draftName='',draftFlag='',returnToEdit=false;
const flagIcon=code=>{
 const f=flagMap.get(code);
 if(!f)return ico('globe');
 return '<span class="flag" role="img" aria-label="'+esc(f.name)+'" style="--column:'+(f.index%16)+';--row:'+Math.floor(f.index/16)+'"></span>'
};
function flagButton(code,from){
 const name=code?flagMap.get(code).name:'Выбрать флаг';
 return btn('chooseFlag:'+from,flagIcon(code)+'<span>'+esc(name)+'</span>'+ico('chev'),'flagButton','aria-label="Флаг профиля. '+esc(name)+'"')
}
function settingsLanguages(){
 return '<div class="langGroup">'+segments('language',[['RU','Русский'],['GB','English'],['OS','Ирон']].map(([code,text])=>flagIcon(code)+'<span>'+text+'</span>'),0)+'</div>'
}
function flagPicker(from){
 returnToEdit=from==='edit';
 if(returnToEdit)draftName=$('nickname').value;
 const current=returnToEdit?draftFlag:myFlag();
 const top=[...new Set([current,'OS','AB','RU','GB'])].filter(Boolean);
 const base=[...top.map(code=>flagMap.get(code)),...countries.filter(f=>!top.includes(f.code))];
 const aliases={OS:'ирон алания осетия ossetia осетинский',AB:'абхазия апсны abkhazia',RU:'рф россия russia россия российская федерация',GB:'англия великобритания uk english британия',US:'сша штаты америка usa',AE:'оаэ',KR:'корея южная',GE:'грузия georgia',BY:'белоруссия беларусь',CN:'китай кнр'};
 function item(code,name){
  const active=code===current;
  return btn('pickFlag:'+code,(code?flagIcon(code):ico('x'))+'<span>'+esc(name)+'</span>'+(active?ico('check'):''),'flagChoice','aria-pressed="'+active+'"')
 }
 dialog('Флаг профиля','<div class="flagPicker"><label class="search">'+ico('search')+'<input autocomplete="off" id="flagQuery" type="search" aria-label="Найти флаг" placeholder="Поиск по названию или коду" maxlength="60"></label><div class="flagGrid" id="flagGrid"></div></div>');
 box.querySelector('.pop').classList.add('flagDialog');
 const list=$('flagGrid'),input=$('flagQuery');
 const clean=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[^a-zа-яӕæ0-9]/g,'');
 function fill(){
  const q=clean(input.value);
  const exact=q&&base.find(f=>f.code.toLowerCase()===q||clean(f.name)===q||(aliases[f.code]||"").split(" ").includes(q));
  const items=exact?[exact]:base.filter(f=>!q||clean(f.name).includes(q)||f.code.toLowerCase()===q||clean(aliases[f.code]||'').includes(q));
  list.innerHTML=(!q?item('','Без флага'):'')+items.map(f=>item(f.code,f.name)).join('') || '<p class="hint">Флаг не найден. Попробуй другое название.</p>';
  list.scrollTop=0
 }
 input.addEventListener('input',fill);
 input.addEventListener('keydown',e=>{if(!e.isComposing&&e.key==='Enter'){e.preventDefault();if(list.childElementCount===1)list.querySelector('button')?.click()}});
 fill()
}
function flagChosen(code){
 if(code&&!flagMap.has(code))return;
 if(returnToEdit){draftFlag=code;edit();return}
 person().flag=code;save();hideModal();refresh();
 app.querySelector('[data-a="chooseFlag:profile"]')?.focus({preventScroll:true})
}
function closeDialog(){
 if($('flagQuery')&&returnToEdit){edit();return}
 hideModal()
}

const stat=(value,title)=>'<div class="bigstat"><strong>'+value+'</strong><span>'+title+'</span></div>';
const mini=(s,a)=>btn(a,s,'textAction');
const pName=(t,s)=>'<div class="desc"><strong>'+t+'</strong><small>'+s+'</small></div>';
const lead=(t,s)=>'<div class="lead"><h2>'+t+'</h2>'+info(s)+'</div>';

const rules=[
['Партия','За столом четверо. Полная партия состоит из пяти пулек по четыре раздачи. В каждой раздаче у игрока девять карт. В личной игре побеждает игрок с наибольшим счётом. В парной игре партнёры сидят напротив и складывают очки.'],
['Заказ','Назови число взяток от 1 до 9 или скажи «пас» для нуля. Сдающий заказывает последним. Сумма заказов не должна равняться девяти. В «Параде слонов» у каждого автоматически заказано по три взятки.'],
['Ход и взятка','Ходи в масть первой карты. Если такой масти нет, играй козырем. Без козыря и нужной масти можно выбрать любую карту. Взятку забирает старший козырь или старшая карта масти хода. Победитель начинает следующую взятку.'],
['Джокеры','Шестёрка пик и шестёрка треф — джокеры. Их можно сыграть всегда. Открывая взятку джокером, задай масть. «Сверху» требует старшую карту этой масти, «Снизу» — любую карту масти. Второй джокер «Сверху» бьёт первого. Если ведущий джокер «Сверху» запросил некозырную масть, его можно перебить козырем.'],
['Подсчёт очков','Точный заказ приносит 50 очков плюс 50 за каждую взятку. Точный пас даёт 50, заказ и взятие всех девяти — 900. За промах получаешь по 10 за взятку. Если заказал больше нуля и ничего не взял, это «штанга» — обычно минус 500. В «Параде слонов» ровно три взятки дают 400, иначе по 20 за взятку.'],
['Пять пулек','Сначала козырь показывают, затем его выбирает по первым трём картам игрок слева от сдающего. Дальше идут «Парад слонов», игра без козыря и четыре раздачи с козырями по очереди — червы, трефы, бубны, пики.'],
['Премия','За четыре точных заказа в пульке, включая пас, полагается премия. Первый премиант по порядку колонок повторяет свою лучшую запись. Второй вычёркивает лучшую точную ненулевую запись соперников из первых трёх раздач. Если премиант один, у него оба права. Премианты и партнёр вычёркивающего защищены.']];

const awards=[
['У стола','Завершить первую раздачу'],['Точный расчёт','Выполнить один заказ'],['В яблочко','Выполнить десять заказов'],['На высоте','Взять 50 взяток'],['Знаток клуба','Завершить 50 раздач'],['Постоянный гость','Завершить 100 раздач'],
['Верное слово','Выполнить 50 заказов'],['Сотня','Взять 100 взяток'],['Без промаха','Выполнить 100 заказов'],['Над облаками','Взять 250 взяток'],['Долгий путь','Завершить 250 раздач'],['Покоритель вершин','Взять 500 взяток']
];
const goals=[['played',1],['hits',1],['hits',10],['taken',50],['played',50],['played',100],['hits',50],['taken',100],['hits',100],['taken',250],['played',250],['taken',500]];
const progress=i=>Math.min(goals[i][1],person()[goals[i][0]]);
const unlocked=i=>progress(i)===goals[i][1];
function achievements(){
 const n=awards.filter((_,i)=>unlocked(i)).length;
 const cards=awards.map(([name,req],i)=>{
  let done=unlocked(i);
  if(achieve===1&&!done||achieve===2&&done)return '';
  return '<div class="award '+(done?'done':'')+'"><div class="medal">'+ico(['medals','spark','cup','cards'][i%4])+'</div><div>'+pName(name,req)+'<div class="track"><span style="width:'+100*progress(i)/goals[i][1]+'%"></span></div></div><b>'+(done?ico('check'):progress(i)+' / '+goals[i][1])+'</b></div>'
 }).join('');
 return ['Достижения','<div class="sectionHead"><span class="count">'+ico('medals')+n+' из '+awards.length+'</span>'+segments('achieve',['Все','Получены','В процессе'],achieve)+'</div><div class="awards">'+(cards||info('Здесь появятся твои награды.'))+'</div>'+info(ClubAccount.active()?'Прогресс сохраняется в профиле.':'Прогресс сохраняется на этом устройстве.')]
}

const faceNames=['Маска','Король пик','Дама пик','Тигр','Аполлон','Кот у моря','Шлем','Силуэт','Гений','Странник','Великан','Генерал','Лев','Джокер','Ослик','Монах','Самурай','Том','Неон'];
function edit(){
 const choices=faceNames.map((name,i)=>i).map(i=>btn('face:'+i,av(i),
   i===editAvatar?'sel':'','title="'+faceNames[i]+'" aria-label="'+faceNames[i]+'" aria-pressed="'+(i===editAvatar)+'"')).join('');
 const gallery='<div class="faceGallery"><div class="kicker">Аватары</div><div class="facepick" role="group" aria-label="Аватары">'+choices+'</div></div>';
 const preview='<div class="facePreview" aria-live="polite">'+av(editAvatar)+'<strong>'+faceNames[editAvatar]+'</strong></div>';
 const fields='<label class="formfield">Никнейм<input id="nickname" placeholder="Твой никнейм" value="'+esc(draftName)+'" maxlength="16" spellcheck="false" autocomplete="off"></label>'+
   info('До 16 символов. Буквы, цифры, дефис и нижнее подчёркивание.')+
   '<div class="flagLine"><span>Флаг<span class="flagMore"> профиля</span></span>'+flagButton(draftFlag,'edit')+'</div><div role="alert" id="problem"></div>';
 dialog(nextMode?'Как тебя называть?':'Изменить профиль','<div class="editor"><div class="edDetails">'+preview+fields+'</div>'+gallery+
  btn('saveUser',nextMode?'Продолжить':'Сохранить','goldbtn wide')+'</div>');
 box.querySelector('.pop').classList.add('editProfile')
}
function selectFace(index){
 if(!faceNames[index])return;
 editAvatar=index;
 box.querySelectorAll('.facepick button').forEach(el=>{
  const on=el.dataset.a==='face:'+index;
  el.setAttribute('aria-pressed',String(on));el.classList.toggle('sel',on)
 });
 box.querySelector('.facePreview').innerHTML=av(index)+'<strong>'+faceNames[index]+'</strong>'
}

function play(){
 const saved=interruptedSolo();
 const primary=btn(saved?'launch:solo':'launch:bots',
  '<span class="symbol">'+ico('cards')+'</span><span class="desc"><strong>'+
  (saved?'Продолжить с ботами':'Начать с ботами')+'</strong><small>'+
  (saved?'Вернуться к текущей раздаче':settingsLine())+'</small></span>'+ico('arrow'),'choice startMatch');
 const configure=btn('setup',ico('settings')+'<span>Настроить партию</span>'+ico('chev'),'matchOptions','aria-haspopup="dialog"');
 const help=btn('go:rules',ico('book')+'Правила игры','readRules');
 return ['Игровой зал',two(master('Сыграем?', 'Закажи столько взяток, сколько сможешь взять. Точный заказ приносит больше очков.'),
  '<div class="playModes">'+primary+(saved?mode('Новая партия с ботами',settingsLine(),'add','launch:bots'):'')+
  configure+friendsGame()+'</div>'+help)];
}
const pages={play};
function settingsLine(){
 return (state.pairs?'Пара на пару':'Каждый за себя')+' · '+['Новичок','Любитель','Профи'][state.ai]
}

Object.assign(pages,{ rules:()=>['Правила',two(master('Слово за тобой','Закажи число взяток. За точный заказ получишь больше очков.'),'<div class="rules">'+rules.map(([n,txt],i)=>'<details '+(!i?'open':'')+'><summary>'+n+ico('chev')+'</summary><p>'+txt+'</p></details>').join('')+'</div>'+btn('launch:bots','Попробовать с ботами','goldbtn wide'))],
});
const audioParking=$('parking'), mixer=$('mixer'), speaker=$('sound-toggle');
speaker.innerHTML='<span class="soundOn">'+ico('sound')+'</span><span class="soundOff">'+ico('mute')+'</span>';
function volumeStyle(){
 for(const range of mixer.querySelectorAll('input[type=range]'))range.style.setProperty('--pct',range.value+'%');
}
mixer.addEventListener('input',volumeStyle);
mixer.addEventListener('click',volumeStyle);
document.addEventListener('DOMContentLoaded',volumeStyle);
// Keep the expensive card canvas attached. Other pages are rebuilt from the
// latest game, profile and saved-seat data whenever they become active.
let homePlane=null,homeStamp='',run=null,queued=null,refreshPending=false;
const travel='cubic-bezier(.25,.36,.33,1)';
function sizeStage(){
 const space=game.clientHeight-rail.offsetTop;
 if(space>0)game.style.setProperty('--rail-space',space+'px');
}
function homeKey(){
 return JSON.stringify([state.theme,state.nickname,state.face,state.flag,ClubShell.quiet()]);
}
function fillPlane(holdIntro=false){
 setOrient();
 ClubShell.apply(state.theme,state.reduced);
 app.className='ij-screen';
 app.pageKey=view;
 if(view==='home'){
  releaseDepth?.();releaseDepth=null;
  homeSize?.disconnect();
  homePlane=app;homeStamp=homeKey();
  app.innerHTML=lobby();
  app.querySelector('#soundSlot').replaceWith(speaker);
  const stage=app.querySelector('.depthStage');
  sizeHome();
  homeSize?.observe(app.querySelector('.homeSafe'));
  if(stage){
   if(typeof ClubDepth!=='undefined'&&!ClubShell.quiet())releaseDepth=ClubDepth.mount(stage,state.theme,holdIntro);
   else stage.classList.remove('pending')
  }
 }else{
  const [title,content]=pages[view]();
  app.innerHTML='<div class="page section v-'+view+'"><div class="panel"><div class="bar">'+ib('back','back','Назад','circle')+'<h1>'+title+'</h1>'+(view==='settings'?ib('home','go:home','На главную','circle'):ib('settings','go:settings','Настройки','circle'))+'</div><div class="scroll" id="scroll">'+content+'</div></div></div>';
  if(view==='settings'){
   window.ClubScreen?.paint();
   if($('mixerSlot')){$('mixerSlot').replaceWith(mixer);ClubMusic.tell(ClubMusic.message)}
   volumeStyle();
  }
 }
 const shade=document.createElement('div');shade.className='ij-shade';app.append(shade);
}
function deactivate(plane){
 plane.removeAttribute('id');
 plane.inert=true;
 plane.setAttribute('aria-hidden','true');
 plane.classList.add('outgoing');
 plane.ids=[...plane.querySelectorAll('[id]')].map(el=>[el,el.id]);
 for(const [el] of plane.ids)el.removeAttribute('id')
}
function restoreIds(plane){
 for(const [el,id] of plane.ids||[])el.id=id;
 plane.ids=null;
}
function activate(plane){
 app=plane;app.id='app';restoreIds(app);
 app.inert=false;app.removeAttribute('aria-hidden');app.hidden=false;
 app.classList.remove('outgoing');
 view=app.pageKey;
 game.dataset.page=view;
 updateRail();
}
function retire(plane){
 if(!plane)return;
 if(plane.contains(mixer))audioParking.append(mixer);
 restoreIds(plane);
 if(plane===homePlane){
  plane.classList.remove('outgoing');
  plane.hidden=true;
 }else plane.remove();
}
function render(){
 if(run)finishRun();
 fillPlane();
 activate(app);
 sizeStage();window.ClubVelvet?.warm(game,state.theme);
}
function makePlane(to){
 view=to;
 if(to==='home'&&homePlane&&homeStamp===homeKey()){
  activate(homePlane);
  sizeHome();updateReturnButton();
  return;
 }
 if(to==='home'&&homePlane){
  homePlane.remove();homePlane=null;
 }
 app=document.createElement('div');app.id='app';rail.before(app);
 fillPlane(to==='home');activate(app);
 window.ClubVelvet?.warm(game,state.theme);
}
function settle(r){
 if(run!==r)return;
 run=null;
 const next=queued;queued=null;
 r.cancelClock?.();
 for(const a of r.effects){a.onfinish=null;a.oncancel=null;a.cancel()}
 if(r.curtain)window.ClubVelvet.stop();
 r.a.style.zIndex=r.b.style.zIndex='';
 game.removeAttribute('data-crossing');
 retire(app===r.a?r.b:r.a);
 if(refreshPending){refreshPending=false;refresh()}
 if(next&&next[0]!==view)show(...next);
 else if(view==='settings')prepareCatalog();
 else if(view==='home'&&!ClubShell.quiet())releaseDepth?.resume?.();
}
function finishRun(){
 queued=null;
 if(run)settle(run)
}
function reverseTo(r,plane){
 queued=null;
 if(plane===app)return;
 deactivate(app);activate(plane);
 r.backwards=plane===r.a;
 if(r.curtain){r.cancelClock?.redirect?.();return}
 for(const effect of r.effects){
  if(!effect.currentTime&&r.backwards)effect.currentTime=.01;
  const rate=r.backwards?-1:1;
  if(effect.updatePlaybackRate)effect.updatePlaybackRate(rate);
  else effect.playbackRate=rate;
  if(effect.playState==='finished')effect.play();
 }
}
function sequence(a,b,dir,id){
 const folds=id===2&&!ClubShell.quiet()?window.ClubVelvet?.play():null;
 const quiet=ClubShell.quiet()||id===2&&!folds;
 const ms=quiet?140:id===0?640:id===1?780:window.ClubVelvet.duration;
 const r=run={id,a,b,effects:[],backwards:false,curtain:!!folds};
 game.dataset.crossing=folds?'velvet':'slide';
 // All tracks share one document timeline and reverse in place.
 const tracks=new Map();
 const fx=(el,attr,points)=>{
  if(!el)return;
  const frames=points.map(([offset,v,easing='linear'])=>({offset,[attr]:v,easing}));
  if(frames[0].offset>0)frames.unshift({...frames[0],offset:0,easing:'linear'});
  if(frames[frames.length-1].offset<1)frames.push({...frames[frames.length-1],offset:1});
  if(!tracks.has(el))tracks.set(el,[]);
  tracks.get(el).push(...frames);
 };
 const two=(el,attr,start,end,easing=glide,startAt=0,endAt=1)=>fx(el,attr,[[startAt,start,easing],[endAt,end]]);
 const tr=(el,...args)=>two(el,'transform',...args);
 const alpha=(el,...args)=>two(el,'opacity',...args);
 const child=(el,s)=>el.querySelector(s);
 a.style.zIndex=1;b.style.zIndex=2;
 if(quiet){
  alpha(b,0,1,'linear')
 }else if(id===0){
  // Fade the type independently from the backgrounds. Labels on the two planes
  // never occupy the same spot at a legible opacity, even at slow speed.
  const distance=Math.min(60,app.clientWidth*.125);
  const slide=(x,y=0)=>'translate3d('+x.toFixed(2)+'px,'+y+'px,0)';
  const group=el=>child(el,'.homeSafe,.panel');
  const oldContent=group(a),nextContent=group(b);
  const dx=distance*dir;
  // The panel background stays in place: translate its children, not the panel itself.
  for(const [groupEl,out] of [[oldContent,true],[nextContent,false]]){
   const targets=groupEl.matches('.panel')?[...groupEl.children]:[groupEl];
   for(const el of targets){
    if(out){
     tr(el,slide(0),slide(-dx*.87),'cubic-bezier(.28,.31,.52,1)',0,.56);
     alpha(el,1,0,'cubic-bezier(.38,.05,.62,.97)',.06,.50);
    }else{
     tr(el,slide(dx),slide(0),travel,.22,1);
     alpha(el,0,1,'ease',.195,.765);
    }
   }
  }
  alpha(b,0,1,'ease',.107,.675);
 }else if(id===1){
  // One vertically layered transition. Art, heading, then actions settle in order.
  // Transforming these groups keeps the existing transforms on the themed artwork intact.
  const drift=shift=>'translate3d(0,'+shift+'px,0)';
  const rise=Math.min(64,app.clientHeight*.079)*dir;
  const parts=(el)=>{
   const home=child(el,'.homeSafe');
   if(home)return [[child(home,'header'),.0],[child(home,'.heading'),.06],[child(home,'.homeArt'),.04],[child(home,'.summary'),.12],[child(home,'.startButtons'),.17]];
   const top=child(el,'.bar'),body=child(el,'.scroll'),hero=child(body,'.guide,.passport,.prize'),details=child(body,'.right');
   return hero&&details?[[top,0],[hero,.06],[details,.17]]:[[top,0],[body,.09]];
  };
  for(const [el,offset] of parts(a)){
   tr(el,drift(0),drift(-rise*(.6+offset)),travel,0,.54+offset*.35);
   alpha(el,1,0,'cubic-bezier(.38,.12,.58,1)',.03,.5+offset*.4);
  }
  alpha(b,0,1,'ease',.145,.735);
  for(const [el,offset] of parts(b)){
   const enter=.134+offset*.84;
   tr(el,drift(rise*(.72+offset)),drift(0),glide,enter,.81+offset);
   alpha(el,0,1,'ease',enter+.055,.74+offset);
  }
 }else{
  // The screens stay still behind the drapes. The only change between them
  // is a short dissolve entirely hidden by the overlap of the leading hems.
  alpha(b,.001,1,'linear',.463,.487);
  // Once the incoming screen is opaque the entire old scene is occluded.
  // Drop its layer at that exact instant, on the same reversible clock.
  alpha(a,1,0,'steps(1,end)',0,.487);
  alpha(child(a,'.ij-shade'),0,.46,'ease',0,.45);
  alpha(child(b,'.ij-shade'),.37,0,'ease',.485,.945);
 }
 // A single effect per element. Sparse keyframes preserve each property's
 // own easing and start/end offsets, including reversals.
 for(const [el,keys] of tracks){
  keys.sort((a,b)=>a.offset-b.offset);
  r.effects.push(el.animate(keys,{duration:ms,fill:'both',easing:'linear'}));
 }
 if(folds){
  r.effects.push(...folds);
  r.cancelClock=ClubVelvet.drive(r.effects,()=>settle(r),()=>r.backwards);
 }
 else r.effects[0].onfinish=()=>settle(r);

}
function transitionFor(to,origin,back,saved){
 if(back)return saved?.via??app.via??0;
 if(to==='friends'||to==='play')return 2;
 if(origin==='rail')return 0;
 return ['profile','rules','settings','medals'].includes(to)||origin==='top'?1:0;
}
function show(to,back=false,saved,origin='menu'){
 if(!Object.hasOwn(pages,to)&&to!=='home'||launching)return;
 hideModal();nextMode='';
 if(run){
  if(keyboard)finishRun();
  else{
   const plane=[run.a,run.b].find(el=>el.pageKey===to);
   if(plane){
    if(origin==='rail'||to==='home')trail=[];
    else if(plane!==app&&!back)trail.push({...remember(),via:run.id});
    reverseTo(run,plane);
   }else queued=[to,back,saved,origin];
   return
  }
 }
 if(to===view){
  $('scroll')?.scrollTo?.({top:0,behavior:ClubShell.quiet()?'instant':'smooth'});return
 }
 const via=transitionFor(to,origin,back,saved);
 const from=rootTab(view),dest=rootTab(to);
 if(to==='home'||origin==='rail'||to==='rank'&&!back)trail=[];
 else if(!back)trail.push({...remember(),via});
 const old=app;
 releaseDepth?.pause?.();
 deactivate(old);
 makePlane(to);
 if(!back)app.via=via;
 restore(saved);
 if(canAnimate()){
  const direction=back||to==='home'?-1:from>=0&&dest>=0?Math.sign(dest-from):1;
  sequence(old,app,direction,via);
 }else{
  retire(old);
  if(view==='home')releaseDepth?.resume?.();
  if(keyboard&&!rail.contains(document.activeElement))app.querySelector('.bar button,.homeProfile')?.focus({preventScroll:true});
 }
}
function back(){
 if(ClubAccount.back())return;
 if(modal){closeDialog();if(!modal)nextMode='';return}
 const previous=trail.pop();
 show(previous?.id||'home',true,previous)
}
function changeProfile(mode=''){
 nextMode=mode;editAvatar=state.face;draftName=state.nickname;draftFlag=myFlag();edit()
}
let launching=false;
async function launch(mode){
 if(!['friends','bots','solo','resume'].includes(mode))return;
 const code=mode==='resume'?activeSeat()?.code:null;
 if(mode==='resume'&&!code){refresh();show('friends');return}
 if(mode==='solo'&&!interruptedSolo()){refresh();return}
 if((mode==='friends'||mode==='bots')&&!state.nickname){changeProfile(mode);return}
 if(!save())return;
 if(launching)return;launching=true;
 try{
  if(!code){
   // A slow profile sync must not leave the player staring at a blank screen.
   const wait=setTimeout(()=>toast('Открываем стол…'),300);
   try{await ClubAccount.flush()}finally{clearTimeout(wait)}
  }
  if(run)finishRun();
  let curtains=false;
  if(mode==='friends'&&!ClubShell.quiet()&&window.ClubVelvet){
   releaseDepth?.pause?.();
   try{curtains=await ClubVelvet.closeRoom()}catch{ClubVelvet.clear()}
  }
  ClubShell.depart(curtains?'friends':mode==='bots'?'bots':'table');
  location.assign('/iron-joker/game/?club='+mode+(code?'&room='+code:''))
 }catch{
  launching=false;ClubShell.cancel();window.ClubVelvet?.clear();if(view==='home')releaseDepth?.resume?.();
  toast('Не удалось открыть стол. Повтори попытку.')
 }
}
// The portrait match sheet can be dragged by the header. Scrolling options
// and tapping the close button keep their native behavior.
function bindSheet(panel){
 const bar=panel.querySelector('.bar');
 let drag=null;
 bar.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||e.target.closest('button')||
     getComputedStyle(panel).alignSelf!=='end'||panel.getAnimations().length)return;
  drag={id:e.pointerId,y:e.clientY,h:panel.offsetHeight,offset:0};
  bar.setPointerCapture(e.pointerId);
 });
 bar.addEventListener('pointermove',e=>{
  if(drag?.id!==e.pointerId)return;
  drag.offset=Math.max(0,e.clientY-drag.y);
  panel.style.transform='translateY('+drag.offset+'px)';
 });
 function finish(e){
  if(drag?.id!==e.pointerId)return;
  const {offset,h}=drag;
  drag=null;
  if(e.type==='pointerup'&&offset>h*.22&&modal&&panel===box.firstElementChild){
   hideModal();return
  }
  panel.style.transform='';
  if(offset&&canAnimate()&&!ClubShell.quiet()&&modal)panel.animate([
   {transform:'translateY('+offset+'px)'},{transform:'none'}
  ],{duration:200,easing:drawer});
 }
 for(const name of ['pointerup','pointercancel','lostpointercapture'])bar.addEventListener(name,finish);
}
function setupMatch(){
 dialog('Настроить партию','<div class="gameSetup"><b>Формат</b>'+segments('pairs',['Каждый за себя','Пара на пару'],state.pairs?1:0)+
 '<b>Уровень ботов</b>'+segments('ai',['Новичок','Любитель','Профи'],state.ai)+
 '<b>Штраф за штангу</b>'+segments('penalty',penalties.map(v=>v===500?'500':v/2+' / '+v),penalties.indexOf(state.penalty))+
 info('Первое число — обычный штраф, второе — в «Параде слонов». При выборе 500 штраф всегда одинаковый.')+btn('launch:bots','Начать с ботами','goldbtn wide')+btn('close','Готово','plainbtn wide')+'</div>');
 bindSheet(box.firstElementChild)
}
const previewCards=new Map();
function deckPreview(deck){
 if(previewCards.has(deck))return previewCards.get(deck);
 if(!window.TableCards||!window.TableBack||typeof JokerGame==='undefined')return ico('cards');
 const {king,queen}=deckCatalog[deck];
 const back=TableCards.back({deck});
 const k=TableCards.create({id:'preview-king',suit:king,rank:13},{deck});
 const q=TableCards.create({id:'preview-queen',suit:queen,rank:12},{deck});
 const html='<span class="deck-preview" aria-hidden="true">'+back.outerHTML+k.outerHTML+q.outerHTML+'</span>';
 previewCards.set(deck,html);
 return html
}
// Start only after the last requested page settles. The picker already
// shows the selected edition. Never make a transition wait for artwork.
function prepareCatalog(){
 if(document.hidden||modal||navigator.connection?.saveData||!window.TableCards?.preparePreview)return;
 for(const id of decks){
  if(id===state.deckId)continue;
  const {king,queen}=deckCatalog[id];
  TableCards.preparePreview(id,king,queen)
 }
}
function deckButton(){
 const copy='<span><small>Колода</small><strong>'+deckCatalog[state.deckId].name+'</strong></span>';
 return btn('deckList',deckPreview(state.deckId)+copy,'deck-picker','aria-haspopup="dialog"')
}
function openDeckCatalog(){
 const choices=decks.map((id,i)=>{
  const {name,description}=deckCatalog[id];
  const copy='<span><strong>'+name+'</strong><small>'+description+'</small></span>';
  return btn('deck:'+i,deckPreview(id)+copy,'deck-option','data-deck-id="'+id+'" aria-pressed="'+(state.deckId===id)+'"')
 }).join('');
 dialog('Колода стола',choices+(hasSavedTable()?info('Выбранная колода появится в новой партии.'):''),panel=>{
  panel.classList.add('deckDialog');
  panel.querySelector('.poptext').id='deck-choices';
  return panel.querySelector('[aria-pressed="true"]')
 })
}
function chooseDeck(index){
 const next=decks[index];
 if(!next)return;
 const previous=state.deckId;
 state.deckId=next;
 if(!save()){state.deckId=previous;return}
 hideModal();
 refresh();
 app.querySelector('.deck-picker')?.focus({preventScroll:true})
}
const vinyl=id=>'<span class="vinyl vinyl-'+id+'" aria-hidden="true"></span>';
function musicPicker(){
 const choices=ClubMusic.playlist.map(song=>{
  const active=song===ClubMusic.current;
  return btn('track:'+song.id,vinyl(song.id)+'<span class="desc"><strong>'+esc(song.name)+'</strong><small>'+esc(song.artist)+'</small></span>'+
   '<span class="songTime">'+song.time+'</span><span class="tick">'+ico('check')+'</span>',
   'trackOption'+(active?' sel':''),'aria-pressed="'+active+'"')
 }).join('');
 const muted=speaker.dataset.muted==='true'||$('music-enabled').valueAsNumber===0;
 dialog('Фоновая музыка','<div class="trackList">'+choices+'</div>'+
  (muted?info('Сейчас музыка выключена. Выбранный трек заиграет, когда вернёшь звук.'):'')+
  '<p class="musicStatus" role="status" data-music-status hidden></p>'+btn('close','Готово','plainbtn wide'));
 box.querySelector('.pop').classList.add('musicDialog');
 ClubMusic.tell(ClubMusic.message);
 box.querySelector('.sel')?.scrollIntoView?.({block:'nearest'});
}
function musicRow(){
 const track=ClubMusic.current;
 return btn('musicList',vinyl(track.id)+'<span class="desc"><strong>Фоновая музыка</strong><small>'+esc(track.name)+'</small></span>'+ico('chev'),
   'choice musicRow','aria-haspopup="dialog"');
}
function pickTrack(id){
 ClubMusic.select(id);
 const row=app.querySelector('.musicRow');
 if(row)row.outerHTML=musicRow();
 for(const button of box.querySelectorAll('.trackOption')){
  const active=button.dataset.a==='track:'+ClubMusic.current.id;
  button.setAttribute('aria-pressed',String(active));
  button.classList.toggle('sel',active);
 }
}
function options(){
 const theme=themes.find(t=>t.id===state.theme);
 const themeRow=btn('themes','<img src="/iron-joker/themes/'+theme.id+'-thumb.webp" alt=""><span class="desc"><strong>Темы</strong><small>'+theme.name+'</small></span>'+ico('chev'),'choice themeRow','aria-haspopup="dialog"');
 return ['Настройки','<div class="settings"><section>'+themeRow+'<h2>Звук и отклик</h2><div id="mixerSlot"></div>'+musicRow()+'<div class="musicStatus" role="status" data-music-status hidden></div>'+
 toggle('vibe','Виброотклик','На поддерживаемых устройствах')+
 '<h2>Карты</h2>'+deckButton()+
 toggle('hints','Подсвечивать доступные карты')+toggle('reduced','Сократить анимации')+
 '</section><section><h2>Экран</h2>'+segments('orient',['Авто','Горизонтально','Вертикально'],orientations.indexOf(state.orient))+
 info('«Авто» следует повороту устройства.')+
 '<p class="hint orientation-note" role="status" hidden></p>'+
 '<button type="button" class="plainbtn wide orientation-full" hidden>Открыть на весь экран</button>'+
 '<h2>Язык</h2>'+settingsLanguages()+info('Сейчас доступна русская версия.')+
 one('Настроить партию',settingsLine(),'settings','setup')+one('Об игре','Горный клуб','book','about')+'</section></div>']
}
function profile(){
 const p=person();
 return ['Профиль','<div class="split"><div class="passport">'+btn('edit',av()+'<span class="editBadge">'+ico('edit')+'</span>','crest','aria-label="Изменить аватар"')+
 '<h2>'+me()+'</h2><div class="statusLine">'+flagButton(myFlag(),'profile')+'</div>'+
 btn('edit',ico('edit')+(p.name?'Изменить профиль':'Выбрать имя'),'plainbtn')+'</div><div class="right">'+lead('Мои результаты',ClubAccount.active()?'В аккаунте клуба':'На этом устройстве')+
 '<div class="data">'+stat(p.played,'Раздач')+stat(p.hits,'Точных заказов')+stat(p.taken,'Взяток')+'</div>'+
 (p.last?info('Последняя раздача · заказ '+natural(p.last[2])+', взяток '+natural(p.last[1])+'.'):'')+
 (p.matches?info('Полных партий — '+p.matches+'.'+(p.best!=null?' Лучший счёт — '+p.best+'.':'')):'')+
 listing(one('Достижения','Получено '+awards.filter((_,i)=>unlocked(i)).length+' из '+awards.length,'medals','go:medals'))+
 ClubAccount.card()+
 '</div></div>']
}
function friends(){
 return ['Друзья',two('<div class="passport"><div class="crest">'+av()+'</div><h2>'+me()+'</h2>'+
 btn('edit',ico('edit')+'Изменить профиль','plainbtn')+'</div>',
 lead('Собери друзей за столом','Открой онлайн-стол и отправь друзьям ссылку или код. Если приглашение уже есть, введи код в разделе «Войти».')+
 btn('launch:friends',ico('friends')+'Создать стол или войти','goldbtn wide')+
 (hasSavedTable()?btn('resume','Вернуться за стол','plainbtn wide'):'')+
 info(ClubAccount.active()?'Чтобы вернуться за стол на другом устройстве, войди в тот же аккаунт.':'Для возврата на место гостя открывай приглашение в этом же браузере.'))]
}
function rankings(){
 const game=json('trick-table.match.v1');
 const players=game.players;
 if(!Array.isArray(players)||players.length!==4||!players.every(p=>Number.isFinite(p?.points))||!game.history?.length){
   return ['Рейтинг',two(master('Первый результат','Заверши раздачу с ботами. Здесь появятся места игроков за твоим столом.'),lead('Места за столом','Счёт последней партии с ботами в этом браузере.')+listing((interruptedSolo()?one('Продолжить с ботами','Прерванная партия','cards','launch:solo'):'')+startBots()+one('Правила','Как начисляются очки','book','go:rules')))]
 }
 const first=Number.isInteger(game.firstDealer)&&game.firstDealer>=0&&game.firstDealer<4?game.firstDealer:0;
 const list=players.map((p,id)=>({n:esc(p.name||'Игрок'),id,sc:p.points,order:(id+4-first)%4})).sort((a,b)=>b.sc-a.sc||a.order-b.order);
 const face=u=>u.id===0?av():'<span class="letter">'+esc(Array.from(String(players[u.id].name||'И'))[0])+'</span>';
 const top=[1,0,2].map(j=>{const u=list[j];return '<div class="pod p'+j+'">'+face(u)+'<strong>'+u.n+'</strong><span>'+u.sc+'</span><b>'+(j+1)+'</b></div>'}).join('');
 return ['Рейтинг','<div class="ranking"><div class="prize"><div class="kicker">Партия с ботами</div><div class="podium">'+top+'</div></div><div class="right">'+lead('Места за столом','Личный счёт · раздач сыграно '+natural(game.history.length)+' из 20')+listing(list.map((u,j)=>'<div class="row '+(!u.id?'mine':'')+'"><em>'+(j+1)+'</em>'+face(u)+'<strong>'+u.n+'</strong><span class="count">'+u.sc+'</span></div>').join(''))+
 (game.format==='pairs'?info('Счёт пар · '+(players[0].points+players[2].points)+' и '+(players[1].points+players[3].points)):'')+
 (interruptedSolo()?btn('launch:solo','Продолжить с ботами','plainbtn wide'):startBots())+'</div></div>']
}
Object.assign(pages,{rank:rankings,medals:achievements,settings:options,profile,friends});
function saveProfile(){
 const name=$('nickname').value.trim();
 if(!/^[a-zA-Zа-яА-ЯёЁІіЎўӔӕÆæ0-9_-]{1,16}$/u.test(name)){
  $('problem').textContent='Укажи никнейм длиной от 1 до 16 символов. Используй буквы, цифры, дефис или подчёркивание.';
  $('nickname').focus();return
 }
 state.nickname=name;state.face=editAvatar;state.flag=knownFlag(draftFlag);
 if(!save())return;
 hideModal();render();
 if(nextMode){const mode=nextMode;nextMode='';launch(mode)}
 else toast('Профиль сохранён')
}
function actions(a,k){
 switch(a){
  case 'account':ClubAccount.act(k);break;
  case 'launch':launch(k);break;
  case 'resume':launch('resume');break;
  case 'back':case 'close':back();break;
  case 'edit':changeProfile();break;
  case 'saveUser':saveProfile();break;
  case 'chooseFlag':flagPicker(k);break;
  case 'pickFlag':flagChosen(k);break;
  case 'face':selectFace(+k);break;
  case 'setup':setupMatch();break;
  case 'ai':case 'penalty':case 'pairs':
   state[a]=a==='penalty'?penalties[+k]:a==='pairs'?!!+k:+k;
   save();selectSegment(box,a,k);
   for(const label of app.querySelectorAll('[data-a="setup"] small,.v-play [data-a="launch:bots"] small'))label.textContent=settingsLine();
   break;
  case 'achieve':{
   if(achieve===+k)break;
   achieve=+k;
   selectSegment(app,a,k);
   const awards=app.querySelector('.awards');
   const template=document.createElement('template');
   template.innerHTML=achievements()[1];
   const list=template.content.querySelector('.awards');
   awards.replaceChildren(...list.childNodes);
   if(canAnimate())awards.animate([{opacity:0},{opacity:1}],{duration:140});
   break;
  }
  case 'flip':
   if(['vibe','hints','reduced'].includes(k)){
    state[k]=!state[k];save();
    app.querySelector('[data-a="flip:'+k+'"]').setAttribute('aria-checked',String(state[k]));
    if(k==='reduced')ClubShell.setMotion(state.reduced);
    if(k==='vibe'&&state.vibe)navigator.vibrate?.(25)
   }
   break;
  case 'orient':state.orient=orientations[+k];window.ClubScreen?.choose(state.orient,false);save();setOrient();selectSegment(app,a,k);revealScreenChoice();break;
  case 'musicList':musicPicker();break;
  case 'track':pickTrack(k);break;
  case 'themes':themePicker();break;
  case 'theme':
   if(themes.some(t=>t.id===k)){
    state.theme=k;
    save();
    finishRun();
    // Explicit selection replays even the current theme. Ordinary tab changes
    // still reuse the paused canvas, including its interactive state.
    homeStamp='';
    show('home',false,null,'top');
    app.querySelector('[data-a="go:settings"]')?.focus({preventScroll:true})
   }
   break;
  case 'deckList':openDeckCatalog();break;
  case 'deck':chooseDeck(+k);break;
  case 'language':toast(+k?'Перевод пока в работе':'Выбран русский язык');break;
  case 'about':
   dialog('Горный клуб','<div class="brandmark">'+mark()+'</div>'+lead('Ирон Джокер','Версия 0.7.22. Для игры с друзьями и синхронизации профиля нужен интернет.')+
   info('Играй как гость или создай аккаунт в профиле. У гостя результаты хранятся только на этом устройстве. <a href="/iron-joker/club-privacy.html" target="_blank" rel="noopener noreferrer">Защита данных</a>')+
   '<div class="footlinks"><a href="/iron-joker/download/" target="_blank" rel="noopener">Скачать APK</a><a href="/iron-joker/support.html" target="_blank" rel="noopener noreferrer">Помощь</a><a href="/iron-joker/Nunito-OFL.txt" target="_blank" rel="noopener">Nunito</a><a href="/iron-joker/Lora-OFL.txt" target="_blank" rel="noopener">Lora</a><a href="/iron-joker/themes/Oswald-OFL.txt" target="_blank" rel="noopener">Oswald</a><a href="/iron-joker/game/fonts/OFL-cormorant-garamond.txt" target="_blank" rel="noopener">Cormorant</a><a href="/iron-joker/flag-icons-LICENSE.txt" target="_blank" rel="noopener">Флаги</a><a href="/iron-joker/AB-notice.txt" target="_blank" rel="noopener">Абхазия</a></div>'+btn('close','Готово','plainbtn wide'));break;
 }
}
game.addEventListener('click',e=>{
 const item=e.target.closest('[data-a]');
 if(!item||item.disabled||item.closest('[inert]'))return;
 keyboard=e.detail===0;
 try{
  const [kind,key]=item.dataset.a.split(':');
  if(kind==='go')show(key,false,null,rail.contains(item)?'rail':item.closest('.bar,header')?'top':'menu');
  else actions(kind,key)
 }finally{keyboard=false}
});
box.addEventListener('click',e=>{if(modal&&e.target===box)back()});
document.addEventListener('keydown',e=>{
 if(e.isComposing)return;
 keyboard=true;
 try{
  if(e.key==='Escape'){e.preventDefault();back()}
  if(e.key==='Enter'&&e.target.id==='nickname'){e.preventDefault();saveProfile()}
 }finally{keyboard=false}
});
window.addEventListener('tablemotionchange',()=>{
 finishRun();
 window.ClubVelvet?.warm(game,state.theme);
 for(const node of [line,box,box.firstElementChild]){
  node?.getAnimations?.().forEach(a=>a.finish())
 }
 if(view==='home')refresh()
});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
window.addEventListener('clubprogress',()=>{
 checkSeats();
 if(modal)return;
 const stats=json(statKey);
 for(const k of ['played','hits','taken','matches'])state[k]=natural(stats[k]);
 state.last=Array.isArray(stats.last)?stats.last:null;
 state.best=Number.isFinite(stats.best)?stats.best:null;
 if(view==='home'&&app.querySelector('.lobby')?.classList.contains('hasMatch')===hasSavedTable())return;
 refresh()
});
const invitation=new URLSearchParams(location.search).get('room')?.trim().toUpperCase();
if(invitation&&(invitation.startsWith("J")||["0.7.0","0.7.1","0.7.2","0.7.3","0.7.4","0.7.5","0.7.6","0.7.7","0.7.8","0.7.9","0.7.10","0.7.11","0.7.12","0.7.13","0.7.14","0.7.15","0.7.16","0.7.17","0.7.18","0.7.19","0.7.20","0.7.21","0.7.22"].includes(new URLSearchParams(location.search).get("v")))&&/^[JSR][ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/.test(invitation))location.replace('/iron-joker/game/?room='+encodeURIComponent(invitation));
else {
 render();
 if(typeof ResizeObserver==='function'){
  const observer=new ResizeObserver(sizeStage);
  observer.observe(game);observer.observe(rail);
 }else window.addEventListener('resize',sizeStage);
 window.addEventListener('online',checkSeats);
 window.addEventListener('storage',e=>{if(!e.key||e.key.includes(seatPrefix))checkSeats()});
 document.addEventListener('visibilitychange',checkSeats);
 checkSeats();
 ClubAccount.attach({btn,ico,esc,dialog,hideModal,toast,profile:()=>show('profile'),inProfile:()=>view==='profile',blocked:()=>!!modal&&!box.querySelector('.accountDialog')});
 if(location.hash==='#table'){
  history.replaceState(null,'',location.pathname+location.search);
  if(hasSavedTable())launch('resume');else show('play');
 }
}

})();
