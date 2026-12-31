// Follow the upper edge during an upward drag or check the takeoff after a tap.
// Count a reversal even when it spans several tiny steps.
// Only the fixed 320x568 club hand has this clear lane above the ten.
'use strict';
const assert = require('node:assert/strict');

// Run after tracing. No timers, pixel reads or polling in the animation.
async function inspect({images,drag=false}) {
  const canvas = document.createElement('canvas');
  canvas.width=282; canvas.height=500;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const poses=[];
  for (const [at,jpeg] of images) {
    const bytes=Uint8Array.from(atob(jpeg),ch=>ch.charCodeAt(0));
    const image=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
    if (image.width!==282 || image.height!==500) throw Error('Unexpected trace screenshot size');
    ctx.drawImage(image,0,0);
    image.close();
    // Before take-off avoid the neighbouring cards. Widen the search
    // toward the middle as the ten moves up and across the table.
    const left=drag || at<0 ? 186 : 112, width=254-left;
    const {data}=ctx.getImageData(left,178,width,184);
    let edge=null;
    for (let y=0;y<184 && edge===null;y++) {
      let white=0;
      for (let x=0;x<width;x++) {
        const i=4*(y*width+x);
        if (data[i]>176 && data[i+1]>163 && data[i+2]>142) white++;
      }
      if (white>=9) edge=178+y;
    }
    poses.push([at,edge]);
  }
  return poses;
}

async function verify({page,tracks,shots,start,scene,mode,trace,version,chromium,size,cpu}) {
  if (scene==='drag') {
    const [grip,play]=tracks;
    assert.equal(play.id,'0-10');
    assert.equal(grip.name,'finger');
    const {contacts,inputs,interpolated,duration}=grip;
    // Use the same active window as the timing trace. Exclude the idle
    // press, touch release, subsequent flight and other moving cards.
    const images=shots.map(([t,jpeg])=>[t-start-grip.start,jpeg])
      .filter(([t])=>t>=0 && t<=duration).sort((a,b)=>a[0]-b[0]);
    const path=await page.evaluate(inspect,{images,drag:true});
    assert.ok(path.length>=6 && path.every(p=>p[1]!=null),'Insufficient grab samples');
    const changes=[path[0]];
    for (const p of path) if (p[1]<changes.at(-1)[1]) changes.push(p);
    const rise=changes[0][1]-changes.at(-1)[1];
    assert.ok(rise>=45,'Card did not follow the upward stroke');
    assert.equal(contacts.length,inputs);
    const count=changes.length-1;
    const visible=path.at(-1)[0]-path[0][0];
    console.log(JSON.stringify({scene,mode,version,chromium,size,cpu,card:play.id,duration,
      images:path.length,rise,count,visible,inputs,interpolated,
      ...(trace?{path,contacts:contacts.map(([t,y])=>[t-grip.start,y])}:{})}));
    return;
  }
  const own=tracks[0];
  assert.equal(own.name,'own');
  assert.equal(own.id,'0-10');
  assert.equal(own.duration,375);
  const first=own.pressed-own.start-70;
  const images=shots.map(([t,image])=>[t-start-own.start,image])
    .filter(([at])=>at>=first && at<=140).sort((a,b)=>a[0]-b[0]);
  const path=await page.evaluate(inspect,{images});
  assert.ok(path.some(([t])=>t<0) && path.some(([t])=>t>=0 && t<=55) &&
    path.some(([t])=>t>55),'Missing frames around the lift');
  let top=Infinity, rebound=0;
  for (const [,y] of path) {
    assert.notEqual(y,null,'Lost the white edge of the ten');
    top=Math.min(top,y);
    rebound=Math.max(rebound,y-top);
  }
  const raised=Math.min(...path.filter(([t])=>t<0).map(([,y])=>y));
  // Coordinates are in trace pixels, not CSS pixels. Tolerate a single
  // pixel of edge quantisation and require the original visible lift.
  const passed=raised<=337 && rebound<=1 && top<305;
  console.log(JSON.stringify({scene,mode,version,chromium,size,cpu,card:own.id,heldMs:own.heldMs,
    duration:own.duration,images:path.length,raised,rebound,passed,
    ...(trace?{path:path.map(([t,y])=>[+t.toFixed(2),y])}:{})}));
  assert.ok(passed,'Missing lift or visible reversal at take-off');
}

module.exports={setup:()=>{},verify};
