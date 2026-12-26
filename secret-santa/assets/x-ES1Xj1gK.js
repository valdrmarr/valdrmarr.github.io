function upgrade(){
  const page=new URL(location.href)
  if(page.searchParams.get('v')!=='local8'){
    page.searchParams.set('v','local8')
    location.replace(page.href)
  }
  return null
}
upgrade()
export {upgrade as A,upgrade as B,upgrade as C,upgrade as D,upgrade as E,upgrade as F,upgrade as G,upgrade as H,upgrade as K,upgrade as L,upgrade as M,upgrade as R,upgrade as S,upgrade as U,upgrade as W,upgrade as X,upgrade as a,upgrade as b,upgrade as c,upgrade as d,upgrade as e,upgrade as f,upgrade as g,upgrade as h,upgrade as i,upgrade as j,upgrade as k,upgrade as l,upgrade as m,upgrade as n,upgrade as o,upgrade as p,upgrade as q,upgrade as r,upgrade as s,upgrade as t,upgrade as u,upgrade as v,upgrade as w,upgrade as x,upgrade as y,upgrade as z}
