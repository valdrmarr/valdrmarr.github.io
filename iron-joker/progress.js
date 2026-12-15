// The server stores only an authenticated, encrypted snapshot and a revision.
// The key derives from the random 160-bit club code, never the login hash.
window.ClubProgress = function({api,owner,menu,refresh,blocked}) {

 const seatPrefix='iron-joker.server-seat.v1.', soloKey='trick-table.match.v1', soloId='iron-joker.club-solo';
 const last='iron-joker.last-table', stats='iron-joker.club-stats', root='iron-joker.progress.v1.';
 const isCode=c=>/^J[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/.test(c);
 const read=k=>ClubStore.getItem(k);
 const put=(k,v)=>v==null?ClubStore.removeItem(k):ClubStore.setItem(k,v);
 const obj=k=>{try{return JSON.parse(read(k))||{}}catch{return {}}};
 const enc=s=>new TextEncoder().encode(s);
 const b64=bytes=>{
  let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
 };
 const un64=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
 const hash=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',enc(s)));
 const aes=raw=>crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt','encrypt']);
 const keyName=id=>root+'key.'+id;
 // Store a non-exportable CryptoKey when the browser supports structured
 // cloning into IndexedDB. A private window can use a tab-scoped fallback.
 function keyStore(id,key){
  if(!window.indexedDB)return Promise.reject();
  return new Promise((ok,no)=>{
   const open=indexedDB.open('iron-joker-progress',1);
   open.onupgradeneeded=()=>open.result.createObjectStore('keys');
   open.onerror=open.onblocked=()=>no();
   open.onsuccess=()=>{
    const db=open.result;
    try{
     const tx=db.transaction('keys',key===undefined?'readonly':'readwrite'), store=tx.objectStore('keys');
     const req=key===undefined?store.get(id):key===null?store.delete(id):store.put(key,id);
     tx.oncomplete=()=>{db.close();ok(req.result)};
     tx.onabort=tx.onerror=()=>{db.close();no()}
    }catch{db.close();no()}
   }
  })
 }
 let key=null,keyOwner='',issue='',conflict=null,waiting=false,timer,queue=Promise.resolve(),generation=0;
 const unavailable='Партия сохранена на устройстве. Повтори синхронизацию, когда появится связь.';
 const locked='Чтобы переносить партии, выйди и войди снова по личному ключу.';
 async function unlock(id,code){
  const normalized=String(code).toUpperCase().replace(/[-\s]/g,'').replace(/^IJ/,'');
  if(!/^[A-HJ-NP-Z2-9]{32}$/.test(normalized))throw Error(locked);
  const bytes=await hash('iron-joker/progress/v1/'+id+'/'+normalized);
  const next=await aes(bytes);
  try{await keyStore(id,next);ClubTab.removeItem(keyName(id))}
  catch{ClubTab.setItem(keyName(id),b64(bytes))}
  if(id===owner()){key=next;keyOwner=id;issue='';conflict=null}
 }
 async function forget(id,remove){
  ++generation;clearTimeout(timer);key=null;keyOwner='';issue='';conflict=null;
  try{ClubTab.removeItem(keyName(id));ClubTab.removeItem(last);
   if(remove)put(root+id,null)
  }catch{}
  await keyStore(id,null).catch(()=>{})
 }
 async function loadKey(id){
  if(keyOwner===id&&key)return key;
  const raw=ClubTab.getItem(keyName(id));
  const result=raw?await aes(un64(raw)):await keyStore(id).catch(()=>null);
  if(!result)throw Error(locked);
  if(id!==owner())throw Error(unavailable);
  keyOwner=id;key=result;return key
 }
 function params(id,nonce){return {name:'AES-GCM',iv:nonce,additionalData:enc(root+id)}}
 async function seal(id,k,data){
  const nonce=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=await crypto.subtle.encrypt(params(id,nonce),k,enc(JSON.stringify(data)));
  const out=new Uint8Array(12+ciphertext.byteLength);out.set(nonce);out.set(new Uint8Array(ciphertext),12);
  return b64(out)
 }
 async function open(id,k,blob){
  const bytes=un64(blob);
  const raw=await crypto.subtle.decrypt(params(id,bytes.slice(0,12)),k,bytes.slice(12));
  const data=JSON.parse(new TextDecoder().decode(raw));
  if(data?.schema!==1)throw Error('Обнови игру, чтобы продолжить партию.');
  return clean(data)
 }
 function clean(data){
  const seats={},credited={};
  const valid=Object.values(data.seats||{}).filter(x=>x&&isCode(x.code)&&/^[0-9a-f]{64}$/.test(x.token)
    &&Number.isSafeInteger(x.seen)&&x.seen>Date.now()-86400000&&x.seen<Date.now()+86400000);
  for(const x of valid.sort((a,b)=>b.seen-a.seen).slice(0,12).sort((a,b)=>a.code.localeCompare(b.code))){
   seats[x.code]={code:x.code,token:x.token,seen:x.seen,host:!!x.host,name:String(x.name||'').slice(0,60)}
  }
  for(const [id,n] of Object.entries(data.credited||{}).slice(-32)){
   if(/^(solo|room):[a-zA-Z0-9:_-]{1,90}$/.test(id)&&Number.isInteger(n)&&n>=0&&n<=20)credited[id]=n
  }
  let solo=null;
  if(data.solo?.raw){
   const state=JSON.parse(data.solo.raw);
   if(state.online||state.players?.length!==4||!state.phase)throw Error('Повреждено сохранение.');
   if(typeof JokerGame!=='undefined')JokerGame.restore(state);
   solo={raw:data.solo.raw,id:String(data.solo.id||'solo:previous').slice(0,96)}
  }
  return {schema:1,solo,seats,credited,last:seats[data.last]?data.last:'solo'}
 }
 function capture(id){
  const seats={};
  for(let i=0;i<ClubStore.length;i++){
   const k=ClubStore.key(i);
   if(k?.startsWith(seatPrefix)&&isCode(k.slice(seatPrefix.length))){
    const seat=obj(k);if(seat.code===k.slice(seatPrefix.length)&&seat.confirmed!==false)seats[seat.code]=seat
   }
  }
  const raw=read(soloKey),data=obj(stats);
  const preferred=ClubTab.getItem(last)||obj(root+id).last;
  return clean({solo:raw?{raw,id:read(soloId)}:null,seats,credited:data.credited,last:preferred})
 }
 function fingerprint(data){
  // Presence timestamps change on a heartbeat, not on a move.
  return JSON.stringify({...data,seats:Object.values(data.seats).map(({code,token,host})=>[code,token,host])})
 }
 const stamp=async data=>b64(await hash(fingerprint(data)));
 function apply(id,data,version,digest,changed){
  const writes=new Map();
  if(changed){
   writes.set(soloKey,data.solo?.raw);writes.set(soloId,data.solo?.id);
   writes.set(stats,JSON.stringify({...obj(stats),credited:data.credited}));
   const old=capture(id).seats;
   for(const c of Object.keys(old))if(!data.seats[c])writes.set(seatPrefix+c,null);
   for(const seat of Object.values(data.seats)){
    const prev=old[seat.code];
    if(prev?.token===seat.token)seat.seen=Math.max(seat.seen,prev.seen);
    writes.set(seatPrefix+seat.code,JSON.stringify(seat))
   }
  }
  writes.set(root+id,JSON.stringify({version,digest,last:data.last}));
  const undo=new Map();
  try{
   for(const [k,v] of writes){undo.set(k,read(k));put(k,v)}
   ClubTab.setItem(last,data.last)
  }catch(e){for(const [k,v] of undo)put(k,v);throw e}
 }
 const valid=(id,g)=>id===owner()&&generation===g;
 async function transfer(pull,choice,lobby){
  const id=owner(),g=generation;
  if(!id||(!choice&&conflict)||(!choice&&blocked()))return;
  waiting=true;
  try{
   const k=await loadKey(id);
   if(!valid(id,g))return;
   const local=capture(id),digest=await stamp(local),meta=obj(root+id);
   const empty=!local.solo&&!Object.keys(local.seats).length&&!Object.keys(local.credited).length;
   const dirty=meta.digest?meta.digest!==digest:!empty;
   if(!pull&&!dirty)return;
   // A concurrent save is never resolved by last-write-wins. Save only
   // against a revision that this device actually loaded.
   let server=pull||!meta.digest?await api('progress',{id}):{version:meta.version};
   for(let i=0;i<2;i++){
    if(!valid(id,g))return;
    if(server.version!==(meta.version||0)||choice){
     const remote=server.blob?await open(id,k,server.blob):clean({});
     const remoteHash=await stamp(remote);
     if(!valid(id,g))return;
     if(remoteHash!==digest&&dirty&&remoteHash!==meta.digest&&(!choice||conflict?.version!==server.version)){
      conflict={version:server.version,local,remote};
      issue='Партия изменилась на двух устройствах. Выбери сохранение в профиле.';return
     }
     if(choice==='cloud'||!dirty||remoteHash===digest){
      if(remoteHash!==digest&&((!menu()&&!lobby?.())||blocked()&&!choice)){
       issue='Открой профиль и обнови партии с другого устройства.';return
      }
      if(fingerprint(capture(id))!==fingerprint(local)){schedule();return}
      apply(id,remote,server.version,remoteHash,remoteHash!==digest);
      conflict=null;issue='';
      if(remoteHash!==digest)window.dispatchEvent(new Event('clubprogress'));
      return
     }
    }
    if(!dirty&&!choice){
     apply(id,local,server.version,digest,false);issue='';return
    }
    const blob=await seal(id,k,local);
    if(!valid(id,g))return;
    if(blob.length>524288)throw Error('Сохранение слишком большое для облака.');
    try{
     const saved=await api('progress',{id,version:server.version,blob});
     if(!valid(id,g))return;
     const changed=fingerprint(capture(id))!==fingerprint(local);
     put(root+id,JSON.stringify({version:saved.version,digest,last:local.last}));
     issue='';conflict=null;
     if(changed)schedule();
     return
    }catch(e){
     if(e.status!==409||!Number.isInteger(e.version))throw e;
     server={version:e.version,blob:e.blob};choice=''
    }
   }
   throw Error(unavailable)
  }catch(e){
   if(valid(id,g)){
    issue=e?.message===locked?locked:unavailable;
    if(issue!==locked){clearTimeout(timer);timer=setTimeout(()=>run(true),30000)}
   }
  }finally{waiting=false;refresh()}
 }
 function run(pull=false,choice='',lobby){
  if(!owner())return Promise.resolve();
  clearTimeout(timer);
  queue=queue.then(()=>transfer(pull,choice,lobby),()=>transfer(pull,choice,lobby));
  return queue
 }
 function schedule(){
  if(!owner())return;
  clearTimeout(timer);timer=setTimeout(()=>run(),350)
 }
 return {unlock,forget,run,schedule,problem:()=>issue,conflict:()=>conflict,busy:()=>waiting,locked:()=>issue===locked};
};
