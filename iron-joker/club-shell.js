// Run before first paint in both documents, including Android's local WebView.
window.ClubShell = (() => {
 'use strict';
 const root=document.documentElement;
 const colors={club:'#061c16',fan:'#190610',trick:'#080605',flight:'#f0dfc0'};
 const tint=document.querySelector('meta[name=theme-color]');
 const motion=window.matchMedia?.('(prefers-reduced-motion: reduce)');
 let requested=false;
 const quiet=()=>root.dataset.motion==='reduced';
 function setMotion(reduced){
  requested=reduced;
  const before=root.dataset.motion;
  root.dataset.motion=requested||motion?.matches?'reduced':'full';
  if(before&&before!==root.dataset.motion){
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
  root.dataset.theme=theme;
  setMotion(reduced);
  if(tint)tint.content=colors[theme];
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
  try{ClubTab.removeItem(travel)}catch{}
 }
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
 // The browser handles same-origin cross-document transitions when available.
 // Older WebViews fall back to a compositor-only reveal with matching colors.
 window.addEventListener('pagereveal',event=>{
  if(event.viewTransition)delete root.dataset.arrival;
 });
 window.addEventListener('pageshow',event=>{
  if(event.persisted){cancel();delete root.dataset.arrival}
 });
 window.addEventListener('DOMContentLoaded',()=>{
  if(root.dataset.arrival)setTimeout(()=>{delete root.dataset.arrival},530);
 },{once:true});
 return {apply,setMotion,depart,cancel,quiet};
})();
