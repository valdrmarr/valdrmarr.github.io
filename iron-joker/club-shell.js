// Run before first paint in both documents, including Android's local WebView.
window.ClubShell = (() => {
 'use strict';
 const root=document.documentElement;
 if(window.Capacitor?.isNativePlatform?.())root.dataset.immersive='';
 const colors={club:'#061c16',fan:'#190610',trick:'#080605',flight:'#f0dfc0'};
 const tint=document.querySelector('meta[name=theme-color]');
 const motion=window.matchMedia?.('(prefers-reduced-motion: reduce)');
 let requested=false;
 const quiet=()=>root.dataset.motion==='reduced';
 function setMotion(reduced){
  requested=reduced;
  const before=root.dataset.motion;
  const next=requested||motion?.matches?'reduced':'full';
  if(before===next)return;
  root.dataset.motion=next;
  if(before){
   if(quiet())cancel();
   window.dispatchEvent(new Event('tablemotionchange'));
  }
 }
 // The OS can reduce motion temporarily without overwriting the player's choice.
 const systemChanged=()=>setMotion(requested);
 if(motion?.addEventListener)motion.addEventListener('change',systemChanged);
 else motion?.addListener?.(systemChanged);
 function apply(id,reduced){
  const theme=Object.prototype.hasOwnProperty.call(colors,id)?id:'club';
  if(root.dataset.theme!==theme)root.dataset.theme=theme;
  setMotion(reduced);
  if(tint&&tint.content!==colors[theme])tint.content=colors[theme];
 }
 let prefs,reduced=false;
 try{
  prefs=JSON.parse(ClubStore.getItem('iron-joker.club-settings')||'{}');
  reduced=ClubStore.getItem('iron-joker.card-motion')==='reduced';
 }catch{}
 apply(prefs?.theme,reduced);
 let cleanup=0;
 const travel='iron-joker.navigation';
 function cancel(){
  clearTimeout(cleanup);
  delete root.dataset.depart;
  delete root.dataset.velvet;
  delete root.dataset.dive;
  try{ClubTab.removeItem(travel)}catch{}
 }
 // Fire only once the controller has accepted a new match. Card motion and
 // the server clock continue independently during the entrance.
 function dive(){
  if(quiet()||document.hidden||root.hasAttribute('data-dive'))return;
  delete root.dataset.arrival;
  root.dataset.dive='';
 }
 function finishDive(event){
  if(event.animationName==='ij-dive')delete root.dataset.dive;
 }
 window.addEventListener('animationend',finishDive);
 window.addEventListener('animationcancel',finishDive);
 function depart(target){
  if(quiet())return;
  // Do not wait for an animation before starting the actual navigation.
  try{ClubTab.setItem(travel,JSON.stringify({target,at:Date.now()}))}catch{}
  if(target==='friends')root.dataset.velvet='close';
  else root.dataset.depart=target;
  cleanup=setTimeout(()=>{cancel();window.ClubVelvet?.clear()},6500);
 }
 try{
  const hop=JSON.parse(ClubTab.getItem(travel));
  ClubTab.removeItem(travel);
  if(!quiet()&&hop?.target==='friends'&&Date.now()-hop.at<9000&&new URLSearchParams(location.search).get('club')==='friends')
   root.dataset.velvet='open';
  if(!quiet()&&hop&&Date.now()-hop.at<9000&&['table','home'].includes(hop.target))
   root.dataset.arrival=hop.target;
 }catch{}
 // Let the first frame of the home scene wait for the cross-document reveal.
 // A WebView without View Transitions uses the 250 ms CSS veil instead.
 let revealHome;
 const homeReady=root.dataset.arrival==='home'?new Promise(resolve=>{revealHome=resolve}):null;
 window.addEventListener('pagereveal',event=>{
  if(!event.viewTransition)return;
  delete root.dataset.arrival;
  if(revealHome){
   const done=revealHome;
   revealHome=null;
   event.viewTransition.finished.then(done,done);
  }
 });
 window.addEventListener('pageshow',event=>{
  if(event.persisted){cancel();delete root.dataset.arrival}
 });
 window.addEventListener('DOMContentLoaded',()=>{
  if(revealHome)setTimeout(()=>{revealHome?.();revealHome=null},250);
  if(root.dataset.arrival)setTimeout(()=>{delete root.dataset.arrival},530);
 },{once:true});
 return {apply,setMotion,depart,cancel,dive,quiet,homeReady};
})();
