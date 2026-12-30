const {statSync} = require("fs");
const {resolve} = require("path");
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const direct = process.env.IJ_DIRECT_ROOT;
const root = resolve(direct || resolve(__dirname, "../iron-joker"));
const prefix = direct ? "/" : "/iron-joker/";
const origin = "https://table.test";
require("node:test").test("Mobile felt, insets, log and trump calls on all suits, with and without trumps",async()=>{
const browser = await chromium.launch({executablePath:process.env.CHROMIUM,args:["--disable-webgl"]});
try{
for (const [width, height, trump, theme] of [[568,260,2,"trick"], [867,390,null,"trick"], [414,921,2,"club"], [921,414,1,"club"], [360,750,0,"flight"], [740,360,3,"flight"], [320,640,null,"club"]]) {
  const page=await browser.newPage({viewport:{width,height}, serviceWorkers:"block",deviceScaleFactor:width===414||width===921?2048/921:2});
  page.setDefaultTimeout(3500);
  const errors=[];
  page.on("pageerror", e=>errors.push(e.message));
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin || !url.pathname.startsWith(prefix))return route.abort();
    const path=resolve(root,url.pathname.slice(prefix.length));
    return statSync(path,{throwIfNoEntry:false})?.isFile()?route.fulfill({path}):route.fulfill({status:404});
  });
  await page.goto(origin+prefix+"game/index.html?club=bots&motion=reduced");
  const side=width===568?null:width>height?(width>=860?'left':'right'):'top';
  await page.evaluate(edge=>{
    document.documentElement.dataset.immersive="";
    if(!edge)return;
    const root=document.documentElement.style;
    root.setProperty('--safe-'+edge,'50px');
    root.setProperty('--'+({left:'l',right:'r'}[edge]||edge),'50px');
  },side);
  const measure = ()=>page.evaluate(()=> {
    const hud=$("trump-hud");
    return {
      glowing:hud.hasAttribute("data-joker"),suit:hud.dataset.suit,
      displayed:$("trump-mark").textContent, expected:TableSuits.signs[state.trump]??"",
      shadow:getComputedStyle($("trump")).boxShadow,
      suitButtons:[...document.querySelectorAll("#decision .is-trump")].map(b=>[b.parentNode.dataset.jokerMode,b.className,b.getAttribute("aria-label"),b.querySelector(".suit-name").textContent,getComputedStyle(b).boxShadow]),
      state:[state.phase,state.turn,state.trick[0]?.suit,state.trump]
    }
  });
  await page.evaluate(async({trump,theme})=>{
    stopTableAnimations();
    await document.fonts.ready;
    for(let i=1;i<100;i++) {
      let seed=i;
      state=JokerGame.create(500,()=>(seed=seed*16807%2147483647)/2147483647,"solo",["Valdrmarr","Чико","Вазген","Цупик"],"novice","bee");
      JokerGame.next(state); JokerGame.next(state);
      if(state.turn===0 && state.players[0].hand.some(c=>c.suit===-1))break;
    }
    state.trump=trump;
    for(let i=0;i<4;i++)JokerGame.bid(state,1,state.turn);
    JokerGame.takeTimeline(state);
    state.players[0].avatar="helmet";
    enterGame(); showRoster({...state,humanSeats:[0]}); present();
    document.documentElement.dataset.theme=theme;
  },{trump,theme});
  const initial=await measure();
  assert.equal(initial.glowing,false);
  const chooseJoker = ()=>page.evaluate(()=>choose(JokerGame.legalCards(state).find(c=>c.suit===-1)));
  await chooseJoker();
  const snapshot=await measure();
  console.log(width,theme,snapshot.displayed,snapshot.glowing);
  assert.equal(snapshot.glowing,false);
  assert.equal(snapshot.shadow,initial.shadow);
  assert.equal(snapshot.displayed,snapshot.expected);
  assert.equal(snapshot.suitButtons.length,trump===null?0:2);
  for (let i=0;i<snapshot.suitButtons.length;i++) {
    const [mode,cls,aria,name,shadow]=snapshot.suitButtons[i];
    assert.equal(mode,["high","low"][i]); assert.ok(cls.includes("suit-"+trump));assert.match(aria,/козырь/i);assert.equal(name,"Козырь");assert.match(shadow,/83, 255, 220/);
  }
  await page.waitForTimeout(160);
  const fit=await page.evaluate(()=>{
    const rect=selector=>document.querySelector(selector).getBoundingClientRect();
    const dock=rect('.status-dock'),felt=rect('.felt-body'),panel=rect('#decision');
    const cards=[...document.querySelectorAll('#hand .card')].map(el=>el.getBoundingClientRect());
    const blocked=[...document.querySelectorAll('#set-help,#rules-open,#sheet-open,#decision button')].filter(el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      return width>0 && !el.contains(document.elementFromPoint(x+width/2,y+height/2));
    }).map(el=>el.id||el.className);
    const west=rect('[data-seat="1"] .avatar'), local=rect('[data-seat="0"] .avatar');
    const east=rect('[data-seat="3"] .plaque'), tools=rect('.table-tools');
    const gapRight=Math.min(dock.left-panel.right, dock.top-east.bottom, tools.top-dock.bottom, tools.left-Math.max(...cards.map(c=>c.right)));
    const corners=[west.left,local.left,west.top,felt.bottom-local.bottom];
    const hand=document.getElementById('player-hand');
    const depth=-parseFloat(getComputedStyle(hand).bottom)/document.querySelector('#hand .card').offsetHeight;
    const visible=cards.map(c=>Math.min(c.bottom,felt.bottom)-c.top);
    return {depth,corners,gapRight,visible,felt:[felt.x,felt.y,felt.width],dock:dock.top,dockLeft:dock.left,blocked,cardHeight:cards[0].width*1.46,
      gap:Math.min(...cards.map(c=>c.top))-panel.bottom,
      bottom:felt.bottom-Math.max(...cards.map(c=>c.bottom))};
  });
  assert.deepEqual(fit.felt,[0,0,width]);
  assert.deepEqual(fit.blocked,[]);
  if(width>height){
    assert.ok(fit.dock>height*.4 && fit.dockLeft>width*.68);
    assert.ok(fit.gapRight>=0,JSON.stringify(fit));
    assert.ok(fit.corners.every(n=>n>=0 && n<width*.06),JSON.stringify(fit));
    assert.ok(fit.visible.length===9 && fit.visible.every(n=>n>=44),JSON.stringify(fit));
    assert.ok(Math.abs(fit.depth-(width<=705 && height<=380 ? 0 : .30))<.005, JSON.stringify(fit));
    const contained=await page.evaluate(()=>{
      const button=document.getElementById('set-help');
      return getComputedStyle(button).position==='relative' && button.clientWidth<=44;
    });
    assert.ok(contained,'Deal focus must stay inside the small deal button');
  }
  else assert.ok(fit.dock>height/2);
  assert.ok(fit.gap>0, JSON.stringify(fit));
  if(width>height && !(width<=705 && height<=380))assert.ok(-fit.bottom>fit.cardHeight*.17 && -fit.bottom<fit.cardHeight*.34, JSON.stringify(fit));
  else assert.ok(fit.bottom>0);
  await page.locator("#decision .undo").click();
  assert.equal((await measure()).glowing,false);
  await chooseJoker();
  const called=(Number(trump)+1)%4;
  await page.locator('#decision [data-joker-mode="low"] .suit-'+called).click();
  await page.waitForFunction(()=>!playingFrames);
  const played=await measure();
  assert.equal(played.glowing,false);
  assert.equal(played.shadow,initial.shadow);
  assert.equal(played.displayed,played.expected);
  assert.equal(played.state[2],called);
  assert.equal(played.state[3],trump);
  await page.evaluate(()=>{
    while(state.phase==="play"){const card=JokerGame.legalCards(state)[0]; JokerGame.play(state,card.id,"low",null,state.turn);}
    paint(state);
  });
  assert.equal((await measure()).glowing,false);
  await page.evaluate(()=>{JokerGame.next(state);paint(state)});
  assert.equal((await measure()).glowing,false);
  const observed=await page.evaluate(()=>{
    const glow=()=>{paint(state);return $("trump-hud").hasAttribute("data-joker")};
    const first=state.turn, other=(first+1)%4;
    const joker=state.lastTrick.cards[0].card;
    for(let i=0;i<4;i++)state.players[i].hand=[state.players[i].hand.find(c=>c.suit>=0)];
    state.players[other].hand=[joker];
    const early={seat:other,card:joker,mode:"high",suit:null};
    paint({...state,earlyHigh:early});
    const announced=$("trump-hud").hasAttribute("data-joker");
    const play=c=>JokerGame.play(state,c.id,"high",null,state.turn);
    play(state.players[first].hand[0]);
    const firstNormal=glow();
    play(joker);
    const highReply=glow();
    while(state.phase==="play")play(JokerGame.legalCards(state)[0]);
    const lastTrick=glow();
    JokerGame.next(state);
    return [announced,firstNormal,highReply,lastTrick,glow(),state.phase];
  });
  assert.deepEqual(observed,[false,false,false,false,false,"round"]);
  assert.deepEqual(errors,[]);
  await page.close();
}
}finally{await browser.close();}
});
