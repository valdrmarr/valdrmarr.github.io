// Run before first paint in both documents, including Android's local WebView.
window.ClubShell = (() => {
 'use strict';
 const root=document.documentElement;
 const colors={club:'#061c16',fan:'#190610',trick:'#080605',flight:'#f0dfc0'};
 const tint=document.querySelector('meta[name=theme-color]');
 const motion=window.matchMedia?.('(prefers-reduced-motion: reduce)');
 const quiet=()=>motion?.matches||root.dataset.motion==='reduced';
 function apply(id,reduced){
  const theme=Object.prototype.hasOwnProperty.call(colors,id)?id:'club';
  root.dataset.theme=theme;
  root.dataset.motion=reduced?'reduced':'full';
  if(tint)tint.content=colors[theme];
 }
 let prefs,reduced=false;
 try{
  prefs=JSON.parse(ClubStore.getItem('iron-joker.club-settings')||'{}');
  reduced=ClubStore.getItem('iron-joker.card-motion')==='reduced';
 }catch{}
 apply(prefs?.theme,reduced);
 function enter(container,direction){
  if(quiet())return;
  const panel=container.querySelector('.panel');
  const el=panel||container.querySelector('.homeSafe');
  if(!el?.animate)return;
  // Never animate the live table's geometry. Its controller measures card
  // positions during play. Local panel transitions leave navigation stationary.
  const transform=panel?'translate3d('+direction*14+'px,0,0)':'translate3d(0,5px,0) scale(.989)';
  el.animate([{opacity:.42,transform},{opacity:1,transform:'none'}],
   {duration:panel?225:310,easing:'cubic-bezier(.2,.8,.2,1)'});
 }
 let cleanup=0;
 const travel='iron-joker.navigation';
 function cancel(){
  clearTimeout(cleanup);
  delete root.dataset.depart;
  try{ClubTab.removeItem(travel)}catch{}
 }
 function depart(target){
  if(quiet())return;
  // Do not wait for an animation before starting the actual navigation.
  try{ClubTab.setItem(travel,JSON.stringify({target,at:Date.now()}))}catch{}
  root.dataset.depart=target;
  cleanup=setTimeout(cancel,4200);
 }
 try{
  const hop=JSON.parse(ClubTab.getItem(travel));
  ClubTab.removeItem(travel);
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
 return {apply,enter,depart,cancel,quiet};
})();
