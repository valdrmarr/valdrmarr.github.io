// Used only by ij-frame-pacing.cjs --scene=whole|deal --card-pixels=busy|free.
// A normal display trace can count other moving layers even when a card
// is stuck. Look for each face on the way down to the local player's hand.
// Trace screenshots and the deliberate main-thread stall are diagnostic.
// They must never enter the regular FPS comparison.
'use strict';
const assert = require('node:assert/strict');

function setup(mode) {
  const proof = window.ijProof = {periods:{}};
  proof.watch = (a, row) => {
    if (row.name==='trump') return;
    // Own faces clone buttons from the hand. Opponent faces and the
    // exposed indicator in the centre are non-interactive spans.
    row.own = !!a.effect.target.querySelector('button.card');
    if (mode !== 'busy' || proof.periods[row.name]) return;
    const period = proof.periods[row.name] = {};
    const offset = row.name==='whole36' ? 730 : 390;
    const busyMs = row.name==='first12' ? 840 : 1400;
    a.ready.then(()=>setTimeout(()=>{
      // Give the packet a chance to set its common epoch first. Record
      // actual times in case the browser delivered this timer late.
      const when = a.startTime + a.effect.getTiming().delay + offset;
      setTimeout(()=>{
        period.begin = performance.now();
        while (performance.now() - period.begin < busyMs) { /* busy renderer */ }
        period.end = performance.now();
      }, Math.max(0,when-performance.now()));
    },0));
  };
}

// Decode after tracing, so no per-frame pixel reads run in the game.
// In this fixed club fixture only flights to the local hand cross the bare
// felt below the pack. The green felt stays below red 48, even in JPEG.
// Two distinct downward positions rule out a single stranded card.
async function inspect(images) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  const out = [];
  for (const [timestamp,data] of images) {
    const bin = Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bin],{type:'image/jpeg'}));
    const {width:w,height:h} = bmp;
    const left = Math.floor(w*.08), top = Math.floor(h*.384);
    const width = Math.floor(w*.92)-left, height = Math.floor(h*.547)-top;
    if (canvas.width!==width || canvas.height!==height) {
      canvas.width=width;
      canvas.height=height;
    }
    ctx.drawImage(bmp,-left,-top);
    bmp.close();
    const pixels = ctx.getImageData(0,0,width,height).data;
    let count=0, total=0;
    for(let i=0;i<pixels.length;i+=4){
      if(pixels[i]<=48)continue;
      total+=Math.floor(i/(4*width));
      count++;
    }
    if(count>width*height*.004)out.push([timestamp,total/count/height]);
  }
  return out;
}

async function verify({page,tracks,shots,frames,start,mode,trace,...info}) {
  const own = tracks.filter(t=>t.own);
  assert.equal(tracks.filter(r=>r.name!=='trump').length,36);
  assert.equal(own.length,9);
  const periods = await page.evaluate(()=>ijProof.periods);
  const taken = own.filter(r=>{
    if(mode==='free')return true;
    const {begin,end} = periods[r.name];
    return r.start>=begin && r.start+240<=end;
  });
  assert.ok(taken.length>=(mode==='free'?9:3),'Busy interval missed the four-seat deal');
  // In this fixture own cards leave the deck 348 ms apart. Use disjoint
  // windows and ignore any pixels from before or after the busy interval.
  const inWindow=(t,r)=>t>=r.start && t<r.start+270 &&
    (mode==='free'||(t>=periods[r.name].begin && t<periods[r.name].end));
  const images=shots.map(([t,s])=>[t-start,s]).filter(([t])=>taken.some(r=>inWindow(t,r)));
  assert.ok(images.length>0,'No Chromium trace screenshots. This check needs Chromium screenshot tracing.');
  const poses=(await page.evaluate(inspect,images)).sort((a,b)=>a[0]-b[0]);
  const paths=taken.map(r=>{
    const seen=poses.filter(([t])=>inWindow(t,r));
    const observed=images.filter(([t])=>inWindow(t,r)).map(([t])=>t).sort((a,b)=>a-b);
    const ticks=[r.start,...observed,Math.min(r.start+270,periods[r.name]?.end ?? Infinity)];
    const worstGap=Math.max(...ticks.slice(1).map((t,i)=>t-ticks[i]));
    let low=1, travel=0;
    for(const [,y] of seen){low=Math.min(low,y);travel=Math.max(travel,y-low);}
    return {card:own.indexOf(r)+1,packet:r.name,images:observed.length,maxGapMs:+worstGap.toFixed(2),
      detections:seen.length,downward:+travel.toFixed(3),
      ...(trace?{times:observed.map(t=>+(t-r.start).toFixed(2)),path:seen.map(([t,y])=>[+(t-r.start).toFixed(1),+y.toFixed(3)])}:{})};
  });
  const passed=paths.filter(p=>p.downward>.08).length;
  const displayFrames=frames.filter(t=>taken.some(r=>inWindow(t,r))).length;
  const stalls=Object.values(periods).map(p=>+(p.end-p.begin).toFixed(1));
  console.log(JSON.stringify({...info,mode,stalls,displayFrames,screenSamples:images.length,passed,total:taken.length,paths}));
  assert.equal(passed,taken.length,'A local card failed to cross the felt in distinct frames');
}
module.exports={setup,verify};
