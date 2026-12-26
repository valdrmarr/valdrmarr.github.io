function upgrade(){
  const page=new URL(location.href)
  if(page.searchParams.get('v')!=='local7'){
    page.searchParams.set('v','local7')
    location.replace(page.href)
  }
  return null
}
upgrade()
export const A={default:upgrade},g={}
export default upgrade
