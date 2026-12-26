function upgrade(){
  const page=new URL(location.href)
  if(page.searchParams.get('v')!=='local7'){
    page.searchParams.set('v','local7')
    location.replace(page.href)
  }
  return null
}
upgrade()
export {upgrade as C,upgrade as E,upgrade as G,upgrade as K,upgrade as L,upgrade as M,upgrade as R,upgrade as S,upgrade as U,upgrade as W,upgrade as X,upgrade as a,upgrade as b,upgrade as c,upgrade as d,upgrade as e,upgrade as f,upgrade as g,upgrade as r}
