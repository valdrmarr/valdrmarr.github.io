// The 0.6.4 and 0.7.0 clients share an origin. Keep guest and per-user
// saves distinct. Credentials and the active profile pointer are tab-local.
const ClubTab = (() => {
  const name=k=>'ij-club-070:'+k;
  return Object.freeze({
    getItem:k=>sessionStorage.getItem(name(k)),
    setItem:(k,v)=>sessionStorage.setItem(name(k),v),
    removeItem:k=>sessionStorage.removeItem(name(k))
  });
})();
const ClubStore = (() => {
  const owner='active-profile';
  let id='';
  const valid=s=>typeof s==='string' && /^[a-f0-9-]{36}$/i.test(s);
  try {
    const saved=ClubTab.getItem(owner);
    if(valid(saved))id=saved;
  }catch{}
  const prefix=()=> 'ij-club-070:'+(id||'guest')+':';
  const keys=()=>Object.keys(localStorage).filter(k=>k.startsWith(prefix()));
  return Object.freeze({
    name:k=>prefix()+k,
    getItem:k=>localStorage.getItem(prefix()+k),
    setItem:(k,v)=>localStorage.setItem(prefix()+k,v),
    removeItem:k=>localStorage.removeItem(prefix()+k),
    keys:()=>keys().map(k=>k.slice(prefix().length)),
    get length(){return keys().length},
    key:i=>keys()[i]?.slice(prefix().length)??null,
    eraseProfile(){if(id)for(const k of keys())localStorage.removeItem(k)},
    select(next){
      if(next && !valid(next))throw new Error('Проверь идентификатор профиля.');
      if(next)ClubTab.setItem(owner,next);
      else ClubTab.removeItem(owner);
      id=next||'';
    }
  });
})();
