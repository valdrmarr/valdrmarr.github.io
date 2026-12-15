// The same script watches the club and the table. Send an explicit allow-list only.
// Game saves use a separate encrypted protocol and independent version checks.
(() => {
 'use strict';
 const prefix='iron-joker.', metaKey=prefix+'account.v1', headerKey=prefix+'account-tab.v1';
 const statsKey=prefix+'club-stats', clubKey=prefix+'club-settings';
 const keys=['club-settings','nickname','club-stats','club-solo','table-options','bot-difficulty',
  'orientation.v1','card-hints','card-motion','muted','volume.effects','volume.music','music','track','avatar'
 ].map(k=>prefix+k).concat('trick-table.match.v1');
 const get=(k,safe=false)=>{try{return (safe?ClubTab:ClubStore).getItem(k)}catch{return null}};
 const read=k=>get(prefix+k);
 const obj=k=>{try{return JSON.parse(get(k))||{}}catch{return {}}};
 const current=()=>obj(metaKey);
 const number=v=>Number.isSafeInteger(v)?v:0;
 const choose=(v,list,d)=>list.includes(v)?v:d;
 const vol=k=>{const v=read('volume.'+k);return v&&Number.isInteger(+v)&&+v>=0&&+v<=100?+v:100};
 function snapshot(){
  const cfg=obj(clubKey), scores=obj(statsKey), table=obj(prefix+'table-options');
  const deck=table.deckId||cfg.deckId;
  return {
   profile:{
    nick:Array.from(String(read('nickname')||cfg.nick||'').replace(/[<>\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,'').trim()).slice(0,24).join(''),
    avatar:Number.isInteger(cfg.avatar)&&cfg.avatar>=0&&cfg.avatar<19?cfg.avatar:0,
    flag:/^[A-Z]{2}$/.test(cfg.flag||'')?cfg.flag:''
   },
   settings:{
    theme:choose(cfg.theme,['club','fan','trick','flight'],'club'),
    difficulty:choose(read('bot-difficulty')||cfg.difficulty,['novice','amateur','pro'],'amateur'),
    format:cfg.format==='pairs'?'pairs':'solo',penalty:choose(table.penalty??cfg.penalty,[400,500,800,1000],500),
    deckId:choose(deck==='standard'?'bee':deck,['default','bee','atlas','russian'],'default'),vibe:cfg.vibe!==false,
    orient:choose(read('orientation.v1'),['portrait','landscape','auto'],'auto'),
    hints:read('card-hints')==='1',reduced:read('card-motion')==='reduced',
    track:choose(read('track'),['bistro','secunda','sea','komuz','itch'],'bistro'),
    music:read('music')==='0'?0:vol('music'),effects:vol('effects'),muted:read('muted')==='1'
   },
   stats:{
    played:number(scores.played),hits:number(scores.hits),taken:number(scores.taken),matches:number(scores.matches),
    points:number(scores.points),best:Number.isSafeInteger(scores.best)?scores.best:null,
    last:Array.isArray(scores.last)?[!!scores.last[0],number(scores.last[1]),number(scores.last[2])]:null
   }
  };
 }
 function put(k,v){if(v==null)ClubStore.removeItem(k);else ClubStore.setItem(k,v)}
 const capture=()=>Object.fromEntries(keys.map(k=>[k,get(k)]));
 function restore(raw){for(const k of keys)put(k,raw?.[k])}
 function write(a){
  const {profile:{nick,avatar,flag},settings:s,stats}=a;
  const {theme,difficulty,format,penalty,deckId,vibe,track,music,effects}=s;
  put(clubKey,JSON.stringify({nick,avatar,flag,theme,difficulty,format,penalty,deckId,vibe}));
  put(statsKey,JSON.stringify({...stats,credited:obj(statsKey).credited||{}}));
  const patch={'nickname':nick||null,'table-options':JSON.stringify({deckId,penalty}),'bot-difficulty':difficulty,
   'orientation.v1':s.orient,'card-hints':+s.hints,'card-motion':s.reduced?'reduced':'full',
   'track':track,'volume.music':music,'volume.effects':effects,'music':+(music>0),'muted':+s.muted};
  for(const [k,v] of Object.entries(patch))put(prefix+k,v)
 }
 // Compare field values independently of JSON property order.
 function same(a,b){
  return !!a&&!!b&&['profile','settings','stats'].every(group=>a[group]&&b[group]&&
   Object.keys(a[group]).every(k=>JSON.stringify(a[group][k])===JSON.stringify(b[group][k])));
 }
 const base=a=>({id:a.id,version:a.version,updatedAt:a.updatedAt,profile:a.profile,settings:a.settings,stats:a.stats});
 let meta=current(), conflict=null, ui=null, saving=null, queued=false, busy=false, pendingKey=false;
 let waiting=false, stopped=false, transferring=false, delay, retry, error='', step='', deep=false;
 const active=()=>Boolean(meta.id);
 const ownersMatch=()=>current().id===meta.id;
 const report=msg=>{throw new Error(msg)};
 const offline='Нет связи с клубом. Проверь интернет и попробуй снова.';
 const storageError='Не удалось сохранить данные. Разреши хранение данных сайта и проверь свободное место.';
 function access(){
  try{
   const item=JSON.parse(get(headerKey,true));
   if(item?.until>Date.now())return item.token;
   if(item)ClubTab.removeItem(headerKey)
  }catch{}
  return ''
 }
 function setToken(token){
  try{
   if(token)ClubTab.setItem(headerKey,JSON.stringify({token,until:Date.now()+43200000}));
   else ClubTab.removeItem(headerKey)
  }catch{if(token)report(storageError)}
 }
 async function api(op,body={}){
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),9000);
  try{
   const token=access(),headers={'Content-Type':'application/json'};
   if(token)headers.Authorization='Bearer '+token;
   const response=await fetch('https://iron-joker.youngcarp32.chatgpt.site/api/account/'+op,{method:'POST',headers,body:JSON.stringify(body),
    credentials:'omit',mode:'cors',cache:'no-store',redirect:'error',referrerPolicy:'strict-origin',
    signal:abort.signal,keepalive:op==='save'||(op==='progress'&&!!body.blob&&body.blob.length<55000)});
   const reply=await response.json();
   if(!response.ok){
    const failure=new Error(reply?.error||'Не удалось выполнить запрос.');
    failure.status=response.status;failure.account=reply?.account;
    if(op==='progress'){failure.version=reply?.version;failure.blob=reply?.blob}throw failure;
   }
   return reply
  }catch(e){if(e.status)throw e;report(offline)}finally{clearTimeout(timer)}
 }
 function checkStorage(tab=false){
  try{
   const store=tab?ClubTab:ClubStore,k=prefix+'storage-test';
   store.setItem(k,'1');store.removeItem(k)
  }catch{report(storageError)}
 }
 function mark(a){
  const next=base(a);
  try{put(metaKey,JSON.stringify(next));meta=next}catch{report(storageError)}
  conflict=null;error=''
 }
 // Room credentials are isolated between profiles. Only on initial creation
 // does a player copy their existing confirmed club places into the account.
 function guestPlaces(){
  const seats=[];
  for(let i=0;i<ClubStore.length;i++){
   const k=ClubStore.key(i);
   if(!/^iron-joker\.server-seat\.v1\.J[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/.test(k))continue;
   const seat=obj(k);
   if(k===prefix+'server-seat.v1.'+seat.code&&seat.confirmed!==false&&seat.seen>Date.now()-86400000&&/^[a-f0-9]{64}$/.test(seat.token))seats.push([k,get(k)])
  }
  return seats
 }
 // A fresh tab uses the guest namespace until it authenticates independently.
 function switchProfile(a,mode){
  if(!ownersMatch())report('Профиль изменён в другой вкладке. Обнови страницу.');
  const before=capture(), old=meta;
  try{
   if(a){
    ClubStore.select(a.id);
    const previous=current();
    if(mode==='create')restore(before);
    if(previous.id===a.id&&!same(snapshot(),previous)&&!same(snapshot(),a))mark(previous);
    else{write(a);mark(a)}
   }else{
    if(mode==='delete')ClubStore.eraseProfile();
    ClubStore.select('');
    meta={};conflict=null;setToken('');
   }
  }catch{
   try{ClubStore.select(old.id);if(a)setToken('')}catch{}
   report(storageError)
  }
 }
 function reload(message='',target=true){
  stopped=true;
  try{if(target)ClubTab.setItem(prefix+'account-return',message||' ')}catch{}
  location.reload()
 }
 function refresh(){
  const card=document.getElementById('clubAccount');
  if(ui&&card)card.innerHTML=cardBody()
 }
 const progress=window.ClubProgress?.({api,refresh,owner:()=>!stopped&&active()&&ownersMatch()?meta.id:'',
  menu:()=>!!ui,blocked:()=>!!ui?.blocked()});
 const pushProgress=()=>progress?.run(false);
 async function pull(){
  if(!active()||transferring||stopped||pendingKey)return;
  await progress?.run(true);
  await synchronize(true)
 }
 function endExpired(){
  if(!active()||!ownersMatch())return;
  if(!ui){stopped=true;return}
  progress?.forget(meta.id,false);switchProfile(null,'expired');
  reload('Сеанс завершён. Войти снова можно по ключу.')
 }
 async function synchronize(pull=false){
  if(!active()||stopped||transferring||pendingKey||conflict||!ownersMatch())return;
  if(saving){queued=true;return saving}
  saving=(async()=>{
   try{
    const live=current(),local=snapshot();
    if(live.version!==meta.version)meta=live;
    const dirty=!same(local,meta);
    if(!dirty&&!pull)return;
    waiting=true;refresh();
    let result;
    try{
     result=dirty?await api('save',{id:meta.id,version:meta.version,...local}):await api('me');
    }catch(e){
     if(e.status===401)return endExpired();
     if(e.status!==409||!e.account)throw e;
     result={account:e.account};
    }
    const a=result.account;
    if(stopped||!ownersMatch())return;
    if(!a||a.id!==meta.id)return endExpired();
    if(current().version>a.version)return;
    const fresh=snapshot();
    if(same(fresh,a)||dirty&&a.version>meta.version&&same(local,a)){
     mark(a);queued=!same(fresh,a);
    }else if(!same(fresh,meta)&&a.version!==meta.version){
     conflict=a;error='';
    }else if(a.version!==meta.version){
     // An active table never swaps account settings under a running deal.
     if(!ui||ui.blocked()){error='На другом устройстве есть изменения. Открой профиль для обновления.';return}
     if(!same(fresh,a)){
      const old=capture();
      try{write(a);mark(a)}catch(e){restore(old);throw e}
      reload('Профиль обновлён',ui.inProfile())
     }else mark(a)
    }else error='';
    clearTimeout(retry)
   }catch(e){
    error=e.message;
    clearTimeout(retry);retry=setTimeout(()=>synchronize(true),30000)
   }finally{waiting=false;refresh()}
  })();
  try{await saving}finally{saving=null;if(queued){queued=false;schedule()}}
 }
 function schedule(){
  if(!active()||stopped||transferring||conflict)return;
  clearTimeout(delay);delay=setTimeout(()=>synchronize(),500)
 }
 async function flush(){
  if(!active())return;
  clearTimeout(delay);
  await Promise.race([Promise.all([pushProgress(),(async()=>{if(saving)await saving;await synchronize()})()]),new Promise(resolve=>setTimeout(resolve,1300))])
 }
 // Read the table's existing store rather than replacing ClubStore methods.
 if(active()){
  let seen=get(statsKey);
  setInterval(()=>{
   if(stopped||document.hidden)return;
   const next=get(statsKey);
   if(next!==seen){seen=next;schedule()}
  },1500)
 }
 for(const evt of ['change','input','clubtrack','click'])document.addEventListener(evt,schedule,{passive:true});
 window.addEventListener('clubtrack',schedule);
 window.addEventListener('online',pull);
 window.addEventListener('pagehide',()=>{synchronize();pushProgress()});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&ui)pull();else{synchronize();pushProgress()}});
 window.addEventListener('storage',e=>{
  if(e.key!==ClubStore.name(metaKey)&&e.key!==null)return;
  if(!ownersMatch()){
   stopped=true;setToken('');
   if(ui)location.reload();else location.replace('/iron-joker/');
  }else if(active()&&current().version>meta.version){
   meta=current();if(ui&&!ui.blocked()&&same(snapshot(),meta))reload('',ui.inProfile())
  }
 });
 function button(action,label,style='plainbtn',more=''){
  return ui.btn('account:'+action,label,style,more)
 }
 const icon=name=>ui.ico(name);
 const date=ms=>new Date(ms).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
 function cardBody(){
  const signed=active();
  let label='Гостевой профиль', detail='Сохрани профиль и партии для игры на других устройствах.';
  if(signed){
   label='Аккаунт клуба';
   detail=conflict?'Выбери, какую версию профиля сохранить.':error?'Изменения на устройстве. Проверь синхронизацию.':
    progress?.problem()||(waiting||progress?.busy()?'Синхронизация…':same(snapshot(),meta)?'Сохранено в облаке · '+date(meta.updatedAt):'Есть изменения на устройстве');
  }
  const opts=signed?button('manage',icon('settings')+'Управление')+button('sync',conflict||progress?.conflict()?'Выбрать версию':'Обновить','plainbtn','aria-label="Синхронизировать профиль"'):
   button('new',icon('add')+'Создать аккаунт','goldbtn')+button('login','Войти по ключу');
  return '<div class="acLead"><span class="acBadge">'+icon(signed?'check':'profile')+'</span><div><h3>'+label+'</h3><p role="status">'+detail+'</p></div></div><div class="acPair">'+opts+'</div>'
 }
 const card=()=>'<section id="clubAccount" aria-label="Аккаунт клуба">'+cardBody()+'</section>';
 function present(id,title,html){
  step=id;
  ui.dialog(title,'<div class="acDialog">'+html+'<p class="acError" id="acError" role="alert"></p></div>');
  document.querySelector('#overlay .pop').classList.add('accountDialog')
 }
 const privacy='<a class="acPolicy" href="/iron-joker/club-privacy.html" target="_blank" rel="noopener noreferrer">Как мы храним данные</a>';
 const input='<label class="formfield">Ключ аккаунта<input id="acKey" type="password" maxlength="96" placeholder="IJ-…" autocomplete="off" spellcheck="false" autocapitalize="off" autocorrect="off"></label>';
 const details='<p>Между браузером и приложением переносятся профиль, настройки, результаты, партия с ботами и места за новыми столами. Сохранения партий шифруются на устройстве.</p>';
 function creation(){
  present('new','Создать аккаунт',details+
   '<p>В аккаунт скопируются твой профиль, партия с ботами и места за новыми столами клуба. После выхода вернутся прежние гостевые данные.</p>'+
   '<p>Покажем личный ключ один раз. Он понадобится для входа на другом устройстве и удаления аккаунта.</p>'+
   privacy+button('create','Создать и получить ключ','goldbtn'))
 }
 function login(){
  present('login',deep?'Вход для удаления':'Войти в клуб',
   '<p>'+(deep?'Сначала войди с ключом аккаунта. Затем подтверди удаление отдельной кнопкой.':'Вставь ключ, который ты сохранил при создании аккаунта.')+'</p>'+
   input+'<p>Гостевые данные останутся на этом устройстве отдельно. Они вернутся после выхода из аккаунта.</p>'+
   button('enter','Войти по ключу','goldbtn')+privacy)
 }
 function showKey(code){
  pendingKey=true;
  present('key','Сохрани ключ',
   '<p>Запиши ключ в менеджер паролей. Он открывает доступ к аккаунту. Мы показываем его только сейчас.</p>'+
   '<textarea id="acSecret" aria-label="Ключ аккаунта" readonly rows="2" autocomplete="off" spellcheck="false"></textarea>'+
   button('copy',icon('copy')+'Скопировать ключ')+
   '<p>Никому не передавай ключ. Если его потерять, восстановить доступ будет невозможно.</p>'+
   button('done','Я сохранил ключ','goldbtn'));
  document.getElementById('acSecret').value=code;
  const close=document.querySelector('#overlay .bar button');close.hidden=true;
  document.querySelector('[data-a="account:copy"]').focus()
 }
 async function copy(){
  const field=document.getElementById('acSecret');
  if(!field)return;
  try{await navigator.clipboard.writeText(field.value)}
  catch{
   if(!field.isConnected)return;
   field.focus();field.select();field.setSelectionRange(0,field.value.length);
   if(!document.execCommand?.('copy'))report('Ключ выделен. Выбери «Скопировать» в меню устройства.')
  }
  const b=document.querySelector('[data-a="account:copy"]');
  if(b)b.textContent='Ключ скопирован'
 }
 function manage(){
  present('manage','Аккаунт клуба',details+
   '<p>'+(error?ui.esc(error):conflict?'Есть две версии профиля. Выбери нужную перед выходом.':'Последнее сохранение · '+date(meta.updatedAt))+'</p>'+
   (access()?'<p>На этом сайте вход действует в пределах вкладки до 12 часов.</p>':'')+
   button('sync',conflict||progress?.conflict()?'Выбрать версию':'Синхронизировать','goldbtn')+
   button('sessions',icon('device')+'Другие устройства')+
   button('out','Выйти на этом устройстве')+privacy+button('remove','Удалить аккаунт','acDanger'))
 }
 function deletion(){
  present('remove','Удалить аккаунт?',
   '<p>Введи личный ключ, чтобы навсегда удалить облачный профиль, настройки, результаты и сохранения. Все устройства выйдут из аккаунта.</p>'+
   '<p>Восстановить аккаунт будет невозможно. Гостевой профиль на этом устройстве останется.</p>'+
   input+button('delete','Удалить безвозвратно','plainbtn acDestroy')+button('cancel','Отмена'))
 }
 async function devices(){
  const {sessions}=await api('sessions',{id:meta.id});
  if(!active()||!ownersMatch())return;
  const others=sessions.filter(s=>!s.current);
  present('sessions','Другие устройства',
   (others.length?'<p>Входы на других устройствах</p>'+others.map(s=>'<p class="acDevice">'+icon('device')+'Вход · '+date(s.createdAt)+'</p>').join('')+
    button('revoke','Выйти на других устройствах','goldbtn'):'<p>Сейчас ты вошёл только на этом устройстве.</p>')+
   button('manage','Назад'))
 }
 function gameVersions(){
  const {local,remote}=progress.conflict();
  const summary=x=>{
   const round=x.solo?.raw?JSON.parse(x.solo.raw).round:null;
   return (Number.isInteger(round)?'Раздача '+(round+1):'Нет партии с ботами')+' · Онлайн-столов '+Object.keys(x.seats).length
  };
  present('saves','Два сохранения','<p>Партии менялись на обоих устройствах. Выбранная копия заменит другую, включая места за столами.</p>'+
    '<p>Здесь · '+summary(local)+'</p>'+button('localGame','Оставить партии устройства')+
    '<p>Облако · '+summary(remote)+'</p>'+button('cloudGame','Взять партии из облака')+button('cancel','Решить позже','acText'))
 }
 function versions(){
  const a=conflict, b=snapshot();
  const summary=x=>ui.esc(x.profile.nick||'Гость')+' · раздач '+Number(x.stats.played)+' · точных заказов '+Number(x.stats.hits);
  present('versions','Две версии профиля','<p>Изменения есть и здесь, и в облаке. Выбери, какая версия заменит другую, включая настройки и результаты.</p>'+
   '<p>Это устройство<br><strong>'+summary(b)+'</strong></p>'+button('local','Оставить данные устройства')+
   '<p>Облако · '+date(a.updatedAt)+'<br><strong>'+summary(a)+'</strong></p>'+button('cloud','Взять данные из облака')+button('cancel','Решить позже','acText'))
 }
 async function enter(create){
  if(active()||!ownersMatch())report('Сначала выйди из текущего аккаунта.');
  const field=document.getElementById('acKey');
  const code=field?.value.trim();
  if(!create&&!code)report('Вставь ключ аккаунта.');
  checkStorage();
  const probe=access()?await api('me'):{account:null};
  if(!ownersMatch())report('Обнови страницу. Профиль изменён в другой вкладке.');
  if(probe.account)return present('existing','Есть действующий сеанс',
   '<p>На этом устройстве уже вошли в клуб. Продолжить в том же аккаунте или сначала выйти?</p>'+
   button('continue','Продолжить в аккаунте','goldbtn')+button('reset','Выйти из сеанса')+button('cancel','Отмена','acText'));
  setToken('');
  const body=create?snapshot():{code};
  checkStorage(true);body.transport='header';
  const result=await api(create?'create':'login',body);
  if(field)field.value='';
  if(!result.account||!result.access||create&&!result.code)report(offline);
  if(create)showKey(result.code);
  setToken(result.access);
  const places=create?guestPlaces():[];
  switchProfile(result.account,create?'create':'login');
  if(!create)ClubTab.removeItem(prefix+'last-table');
  for(const [k,v] of places)put(k,v);
  try{
   await progress?.unlock(result.account.id,create?result.code:code);
   await progress?.run(true)
  }catch{ /* Keep the key dialog available even if this device lacks Web Crypto. */ }
  if(!create)reload(progress?.problem()||'Профиль и партии восстановлены');
 }
 async function leave(remove){
  const field=document.getElementById('acKey');
  if(remove&&!field.value.trim())report('Для удаления введи свой ключ.');
  if(saving)await saving;
  if(!active()||!ownersMatch())return;
  if(!remove&&(!same(snapshot(),meta)||conflict))report('Есть несохранённые изменения. Сначала синхронизируй профиль.');
  if(!remove){
   await progress?.run(false);
   if(progress?.problem()&&!progress?.locked())report(progress.problem())
  }
  await api(remove?'delete':'logout',remove?{id:meta.id,code:field.value.trim()}:{id:meta.id});
  if(field)field.value='';
  await progress?.forget(meta.id,remove);
  switchProfile(null,remove?'delete':'logout');
  clearLink();reload(remove?'Аккаунт удалён':'Ты вышел из аккаунта')
 }
 function clearLink(){
  if(!deep)return;
  deep=false;
  const u=new URL(location.href);u.searchParams.delete('account');
  history.replaceState(history.state,'',u.pathname+u.search+u.hash)
 }
 function close(){
  clearLink();step='';ui.hideModal();refresh();
  document.querySelector('#clubAccount button')?.focus({preventScroll:true})
 }
 function lockButtons(value){
  for(const node of document.querySelectorAll('#overlay .accountDialog button,#clubAccount button'))node.disabled=value
 }
 function announce(message){
  const err=document.getElementById('acError');
  if(err){err.textContent=message;err.scrollIntoView?.({block:'nearest'})}
  else ui.toast(message)
 }
 async function act(action){
  if(busy||stopped||pendingKey&&!['copy','done'].includes(action))return;
  if(!ownersMatch())return reload('Профиль изменён в другой вкладке');
  busy=true;
  const alert=document.getElementById('acError');
  if(alert)alert.textContent='';
  transferring=['create','enter','delete','logout','cloud','local'].includes(action);
  lockButtons(true);
  try{
   switch(action){
    case 'new':creation();break;
    case 'login':login();break;
    case 'enter':case 'create':await enter(action==='create');break;
    case 'continue':{
     const {account}=await api('me');
     if(!account)return login();
     switchProfile(account,'login');reload('Сеанс восстановлен');break
    }
    case 'reset':await api('logout');setToken('');login();break;
    case 'copy':await copy();break;
    case 'done':
     document.getElementById('acSecret').value='';pendingKey=false;close();
     reload('Аккаунт создан');break;
    case 'manage':manage();break;
    case 'sessions':await devices();break;
    case 'revoke':await api('revoke',{others:true});await devices();break;
    case 'out':present('out','Выйти из аккаунта?','<p>Вернётся гостевой профиль. Чтобы войти снова, понадобится личный ключ.</p>'+
     button('logout','Выйти','goldbtn')+button('cancel','Остаться'));break;
    case 'logout':case 'delete':await leave(action==='delete');break;
    case 'remove':active()?deletion():login();break;
    case 'cancel':close();break;
    case 'sync':
     if(saving)await saving;
     await progress?.run(true);
     await synchronize(true);
     if(stopped)return;
     if(conflict)versions();
     else if(progress?.conflict())gameVersions();
     else if(error||progress?.problem())announce(error||progress.problem());
     else{if(step)close();ui.toast('Профиль синхронизирован')}
     break;
    case 'localGame':case 'cloudGame':
     await progress.run(true,action==='cloudGame'?'cloud':'local');
     if(progress.problem())announce(progress.problem());else{close();reload('Партии синхронизированы')}
     break;
    case 'cloud':{
     if(!conflict||conflict.id!==meta.id)return;
     const old=capture();
     try{write(conflict);mark(conflict)}catch(e){restore(old);throw e}
     close();reload('Загружена облачная версия');break
    }
    case 'local':
     if(!conflict||conflict.id!==meta.id)return;
     mark(conflict);transferring=false;await synchronize();
     if(conflict)versions();else if(error)announce(error);else{close();ui.toast('Изменения сохранены')}
     break;
   }
  }catch(e){
   if(e.status===401&&active())endExpired();
   else announce(e.message||offline)
  }finally{busy=false;transferring=false;lockButtons(false);refresh()}
 }
 function back(){
  if(!step)return false;
  if(pendingKey){announce('Сначала сохрани личный ключ.');return true}
  if(!busy)close();
  return true
 }
 function attach(hooks){
  ui=hooks;
  const message=get(prefix+'account-return',true);
  try{ClubTab.removeItem(prefix+'account-return')}catch{}
  deep=new URLSearchParams(location.search).get('account')==='delete';
  if(deep||message)ui.profile();
  if(message?.trim()&&!deep)ui.toast(message);
  if(deep)act('remove');
  window.addEventListener('beforeunload',event=>{
   if(pendingKey){event.preventDefault();event.returnValue=true}
  });
  document.addEventListener('keydown',e=>{
   if(!e.isComposing&&e.key==='Enter'&&e.target.id==='acKey'&&step==='login'){e.preventDefault();act('enter')}
  });
  if(active()){pull();setInterval(()=>{if(!document.hidden&&!busy&&!ui.blocked())pull()},30000)}
 }
 window.ClubAccount={attach,card,act,back,active,schedule,flush,saveGame:()=>progress?.schedule(),checkLobby:stillOpen=>progress?.run(true,'',stillOpen)};
})();
