const {chromium}=require("playwright");
async function startDeal(format) {
  let seed=814;
  const rng=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  state=JokerGame.create(500,rng,format,["Влад",null,null,null],"amateur","bee");
  state.round=16+(3-state.firstDealer);
  JokerGame.next(state);
  JokerGame.takeTimeline(state);
  enterGame();
  paint(state);
  prompts();
  await TableCards.ready();
}


(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  try {
    const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:844,height:390},deviceScaleFactor:2});
    await page.addInitScript(()=>{localStorage.setItem("iron-joker.muted","1");localStorage.setItem("iron-joker.card-motion","reduced");});
    await page.goto("http://127.0.0.1:8080/");
    const snap=async(name)=>{
      await page.evaluate(()=>document.fonts.ready);
      await page.waitForTimeout(600);
      await page.screenshot({path:"shots/"+name+".png",animations:"disabled"});
      const jpg=await page.screenshot({type:'jpeg',quality:80,scale:'css'});
      for(const chunk of jpg.toString("base64").match(/.{1,4096}/g)) console.log("PROOF_"+name.replace("-","_")+"="+chunk);
    };
    await page.evaluate(startDeal,"solo");
    await snap('landscape-bid');
    await page.locator('.bid-option[data-bid="2"]').tap();
    await page.waitForFunction(()=>!playingFrames && state.phase==="play");
    await snap('landscape-table');
    await page.setViewportSize({width:390,height:844});
    await snap('portrait-table');
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});