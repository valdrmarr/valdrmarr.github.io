"use strict";
importScripts("gl-geometry.js");
const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec4 pos;   // center, size in CSS pixels
layout(location=1) in vec4 pose;  // scale, z angle, x angle
layout(location=2) in vec4 projected;  // shadow translation and scale
layout(location=3) in vec4 ink;   // atlas slot, alpha, shadow alpha, two sided
uniform vec2 viewport;
out vec2 tex;
out float alpha;
const vec2 corners[4]=vec2[4](vec2(0,0),vec2(1,0),vec2(0,1),vec2(1,1));
void main(){
  bool shadow=(gl_InstanceID & 1)==0;
  vec2 uv=corners[gl_VertexID];
  vec2 q=(uv-0.5)*pos.zw*vec2(96./64.,128./94.);
  float w=1.;
  float tile=ink.x;
  alpha=ink.y;
  if(shadow){
    tile=37.;
    q=q*projected.zw+projected.xy;
    alpha*=ink.z;
  }else if(ink.w>0.5){
    float cs=cos(pose.w),sn=sin(pose.w);
    float signFace=cs<0.?-1.:1.;
    // The two original printed planes are separated by one CSS pixel.
    if(signFace<0.)tile=36.;
    float y=q.y*signFace;
    float z=signFace*0.5;
    q.y=cs*y-sn*z;
    w=1.-(sn*y+cs*z)/520.;
  }
  q*=pose.xy;
  vec2 v=mat2(cos(pose.z),sin(pose.z),-sin(pose.z),cos(pose.z))*q;
  gl_Position=vec4(((pos.xy*w+v)*2./viewport-w)*vec2(1.,-1.),0.,w);
  tex=(vec2(mod(tile,8.),floor(tile/8.))+uv)/vec2(8.,5.);
}`;
const fragment=`#version 300 es
precision highp float;
uniform sampler2D atlas;
in vec2 tex;
in float alpha;
out vec4 pixel;
void main(){ pixel=texture(atlas,tex)*alpha; }`;
let canvas,gl,program,viewport,frame=null,run=null,failed=false;
const positions=new Float32Array(36*16), scratch={},rad=Math.PI/180;
function fail(reason){
  if(failed)return;
  failed=true;
  if(frame!=null)cancelAnimationFrame(frame);
  run=null;
  self.postMessage({kind:"error",reason:String(reason?.message||reason).slice(0,180)});
}
function shader(type,text) {
  const s=gl.createShader(type);
  gl.shaderSource(s,text);
  gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
  gl.attachShader(program,s);
  gl.deleteShader(s);
}
function size(w,h,dpr){
  const x=Math.round(w*dpr),y=Math.round(h*dpr);
  if(x!==canvas.width)canvas.width=x;
  if(y!==canvas.height)canvas.height=y;
  if(x!==gl.drawingBufferWidth || y!==gl.drawingBufferHeight)throw Error("Incomplete drawing buffer");
  gl.viewport(0,0,x,y);
  gl.uniform2f(viewport,w,h);
}
async function boot(msg) {
  canvas=msg.canvas;
  if(!self.requestAnimationFrame)throw Error("No worker RAF");
  canvas.addEventListener("webglcontextlost",()=>fail("Context lost"));
  gl=canvas.getContext("webgl2",{alpha:true,premultipliedAlpha:true,antialias:true,
    depth:false,stencil:false,preserveDrawingBuffer:false});
  const scale=msg.atlasDpr;
  if(!gl || gl.getParameter(gl.MAX_TEXTURE_SIZE)<768*scale)throw Error("Insufficient WebGL texture size");
  const file=scale===4?"flight-atlas-high.png":"flight-atlas.png";
  const response=await fetch("art/"+file+"?v=0.7.21",{credentials:"omit"});
  if(!response.ok)throw Error("Atlas unavailable");
  const bmp=await createImageBitmap(await response.blob(),{premultiplyAlpha:"premultiply"});
  if(bmp.width!==768*scale||bmp.height!==640*scale)throw Error("Wrong artwork resolution");
  program=gl.createProgram();
  shader(gl.VERTEX_SHADER,vertex);
  shader(gl.FRAGMENT_SHADER,fragment);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  viewport=gl.getUniformLocation(program,"viewport");
  const texture=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bmp);
  bmp.close();
  gl.generateMipmap(gl.TEXTURE_2D);
  const aniso=gl.getExtension("EXT_texture_filter_anisotropic");
  if(aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(8,gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,positions.byteLength,gl.DYNAMIC_DRAW);
  for(let i=0;i<4;i++){
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,4,gl.FLOAT,false,64,i*16);
    // The even instance is the original projected shadow, the odd one the print.
    gl.vertexAttribDivisor(i,2);
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0,0,0,0);
  size(msg.width,msg.height,msg.dpr);
  // Exercise both paths with public samples on the detached surface.
  // Clear before the worker is ready. Never use a player's upcoming card.
  positions.set([60,80,64,94,1,1,.12,0,1,4,.98,1,36,1,.2,0,
    132,80,64,94,1,1,-.1,5.9,2,3,.98,.85,0,1,.18,1]);
  flush(2);
  flush(0);
  if(gl.getError()!==gl.NO_ERROR)throw Error("WebGL warm-up failed");
  // Sending commands is not proof that the GPU finished uploading the
  // texture or compiling the pipeline. Never wait on the game thread.
  const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  if(!fence)throw Error("No WebGL fence");
  const issued=performance.now();
  gl.flush();
  try{
    while(true){
      const status=gl.clientWaitSync(fence,0,0);
      if(status===gl.CONDITION_SATISFIED||status===gl.ALREADY_SIGNALED)break;
      if(status===gl.WAIT_FAILED||performance.now()-issued>7000)throw Error("GPU warm-up timeout");
      await new Promise(resolve=>setTimeout(resolve,12));
    }
  }finally{gl.deleteSync(fence);}
  self.postMessage({kind:"ready",antialias:gl.getContextAttributes().antialias,warm:performance.now()-issued});
}
function flush(n) {
  gl.clear(gl.COLOR_BUFFER_BIT);
  if(n){
    gl.bufferSubData(gl.ARRAY_BUFFER,0,positions,0,n*16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n*2);
  }
}
function draw(packet,ms) {
  const {gap,cards,duration}=packet;
  const begin=Math.max(0,Math.floor((ms-duration)/gap)+1);
  const last=Math.min(cards.length-1,Math.floor(ms/gap));
  let p=0;
  for(let i=begin;i<=last;i++){
    const c=cards[i],s=FlightGeometry.sample(c,ms-i*gap,scratch);
    if(!s)continue;
    positions[p++]=s.x+c.width/2;
    positions[p++]=s.y+c.height/2;
    positions[p++]=c.width;
    positions[p++]=c.height;
    positions[p++]=s.sx;positions[p++]=s.sy;
    positions[p++]=s.angle*rad;positions[p++]=s.turn*rad;
    positions[p++]=s.shadeX;positions[p++]=s.shadeY;
    positions[p++]=s.shadeSX;positions[p++]=s.shadeSY;
    positions[p++]=c.tile;
    positions[p++]=s.opacity;positions[p++]=s.shadeOpacity;
    positions[p++]=c.turn.length?1:0;
  }
  flush(p/16);
  return p/16;
}
function tick(t){
  frame=null;
  if(!run||failed)return;
  try {
    const ms=t-run.epoch;
    if(ms>=run.total){
      flush(0);
      self.postMessage({kind:"done",id:run.id,frames:run.frames,first:run.first});
      run=null;
      return;
    }
    if(ms>=0){
      const n=draw(run,ms);
      if(n){
        run.frames++;
        if(ms>=run.notify){
          self.postMessage({kind:"progress",id:run.id});
          run.notify=ms+150;
        }
        run.first??=ms;
      }
    }
    frame=requestAnimationFrame(tick);
  }catch(err){fail(err);}
}
function handle(msg) {
  if(failed)return;
  if(msg.kind==="init")return boot(msg).catch(fail);
  if(msg.kind==="cancel" && msg.id===run?.id){
    if(frame!=null)cancelAnimationFrame(frame);
    frame=run=null;
    flush(0);
    return;
  }
  if(msg.kind==="play"){
    if(frame!=null)cancelAnimationFrame(frame);
    size(msg.width,msg.height,msg.dpr);
    const cards=msg.specs.map(FlightGeometry.compile),duration=cards[0].duration;
    flush(0);
    run={cards,duration,id:msg.id,gap:msg.gap,epoch:msg.epoch-performance.timeOrigin,notify:0,
      total:(cards.length-1)*msg.gap+duration,frames:0};
    frame=requestAnimationFrame(tick);
  }
}
self.onmessage=e=>{try{handle(e.data);}catch(err){fail(err);}};
