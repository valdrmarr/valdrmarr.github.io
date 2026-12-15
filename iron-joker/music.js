// One local selection for the main menu and the table. The original masters
// are left intact. Playback trims match their measured integrated loudness.
const ClubMusic = (() => {
  'use strict';
  const playlist = [
    {id:'bistro',name:'Бистро Свинг',artist:'По умолчанию',time:'2:00',url:'/iron-joker/game/audio/bistro-swing.mp3',trim:1},
    {id:'secunda',name:'Secunda',artist:'Payu · Skyrim',time:'2:04',url:'/iron-joker/music/secunda.mp3',trim:10**(-6.5/20)},
    {id:'sea',name:'The Sea Within',artist:'SoundsOfEnigma',time:'4:49',url:'/iron-joker/music/sea-within.m4a',trim:10**(-10/20)},
    {id:'komuz',name:'Komuz',artist:'Kyrgyz instrumental',time:'4:37',url:'/iron-joker/music/komuz.mp3',trim:10**(-6.8/20)},
    {id:'itch',name:'Both of Them Itch',artist:'Superdou',time:'4:08',url:'/iron-joker/music/both-of-them-itch.m4a',trim:10**(-5.3/20)}
  ];
  const key='iron-joker.track', bookmark='iron-joker.music-position';
  const find=id=>playlist.find(t=>t.id===id);
  function saved(){
    try { return find(ClubStore.getItem(key)); } catch {}
  }
  let current=saved()||playlist[0], message='';
  function tell(text){
    message=text;
    for(const node of document.querySelectorAll('[data-music-status]')){
      if(node.textContent!==message)node.textContent=message;
      node.hidden=!message;
    }
  }
  function select(id){
    const row=find(id);
    if(!row)return;
    const changed=current!==row;
    current=row;
    try{ClubStore.setItem(key,row.id)}catch{}
    for(const menu of document.querySelectorAll('[data-club-track]'))menu.value=row.id;
    window.dispatchEvent(new CustomEvent('clubtrack',{detail:{changed}}));
  }
  for(const menu of document.querySelectorAll('[data-club-track]')){
    for(const row of playlist)menu.add(new Option(row.name,row.id));
    menu.value=current.id;
    menu.addEventListener('change',()=>select(menu.value));
  }
  // An old lobby may return from the browser's page cache after a game.
  window.addEventListener('pageshow',e=>{
    if(!e.persisted)return;
    const track=saved();
    if(track&&current!==track)select(track.id);
  });
  function remembered(){
    try{
      const data=JSON.parse(ClubTab.getItem(bookmark));
      if(data?.id===current.id&&Number.isFinite(data.time)&&data.time>=0&&Date.now()-data.at<180000)return data.time;
    }catch{}
    return 0
  }
  function remember(time){
    try{ClubTab.setItem(bookmark,JSON.stringify({id:current.id,time,at:Date.now()}))}catch{}
  }
  return {playlist,select,remember,remembered,tell,get current(){return current},get message(){return message}};
})();
