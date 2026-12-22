// Locally generated studio lighting, paint, glazing, optics and contact patches.
async function studio(canvas){
'use strict';
const T=THREE,V=(...a)=>new T.Vector3(...a),pi=Math.PI,clamp=(x,l,h)=>Math.max(l,Math.min(x,h));
const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
renderer.setClearColor(0,0);renderer.outputColorSpace=T.SRGBColorSpace;
renderer.toneMapping=T.ACESFilmicToneMapping; renderer.toneMappingExposure=1.04;
const scene=new T.Scene(),camera=new T.PerspectiveCamera(26,1,.025,90),vehicle=new T.Group();
scene.add(vehicle);
const all={},paints=[],bulbs=[],wheelGround=[],groups=Object.keys(PARTS);
function add(id,object){all[id]=object;object.name=id;vehicle.add(object)}
function mesh(group,geo,mat,x=0,y=0,z=0){
 const m=new T.Mesh(geo,mat);m.position.set(x,y,z);group.add(m);return m
}
const load=async path=>{const r=await fetch(path);if(!r.ok)throw Error(path);return r.arrayBuffer()};
const data=Promise.all([load('lc100-parts.glb'),load('ao.bin').catch(()=>new ArrayBuffer(0))]);
function environment(){
 const w=1024,h=w/2,arr=new Uint16Array(w*h*4),hf=T.DataUtils.toHalfFloat;
 const smooth=(x)=>x<=0?0:x>=1?1:x*x*(3-2*x);
 // HDR softboxes, negative fill, horizon strips, and floor bounce in linear light.
 let i=0;
 for(let y=0;y<h;y++){
 const e=(y/h-.5)*pi,ce=Math.cos(e),sy=Math.sin(e);
 for(let x=0;x<w;x++){
 const a=(x/w-.5)*2*pi,sx=Math.cos(a)*ce,sz=Math.sin(a)*ce;
 let r=.032,g=.038,b=.046;
 function panel(light,cr=1,cg=1,cb=1){r+=light*cr;g+=light*cg;b+=light*cb}
 if(e<-.035)panel(.16+.22*smooth((-e-.03)*3),.99,.98,.95);
 if(e>.01)panel(.21*smooth(e*2.7),.89,.95,1);
 function softbox(x,y,l,h,c,intensity,r,g,b){
   const f=Math.min(l-Math.abs(x),h-Math.abs(y));
   if(f>-c)panel(smooth(f/c+.5)*intensity,r,g,b)
 }
 if(sy>0){const u=sx/sy,v=sz/sy;
 softbox(u+.12,v+.04,.89,1.56,.075,2.1,1,.98,.94);
 softbox(u-.34,v-.02,.34,1.53,.1,3.8,1,.97,.92);
 softbox(u+1.25,v+.28,.08,1.65,.018,8,.95,.97,1)}
 if(Math.abs(sx)>.12){const u=sz/Math.abs(sx),v=sy/Math.abs(sx);
 if(sx<0){
  softbox(u-.08,v-.56,1.85,.29,.12,3.3,.83,.92,1);
  softbox(u+.04,v-.139,2.2,.026,.008,5,.9,.96,1);
  softbox(u-.4,v+.09,2.1,.035,.01,1.65,.9,.94,1)
 }else{
  softbox(u+.5,v-.72,1.45,.31,.34,2.8,1,.98,.94);
  softbox(u+.6,v-.265,1.4,.043,.018,3.9,.94,.98,1);
  softbox(u-1.42,v-.37,.19,.63,.1,3.2,1,.99,.96);
  softbox(u+.22,v+.088,1.52,.017,.007,1.85,1,.99,.95);
  softbox(u-.15,v+.33,1.53,.16,.3,.44)
 }}
 if(Math.abs(sz)>.1){const u=sx/Math.abs(sz),v=sy/Math.abs(sz);
 if(sz<0){
 softbox(u-.3,v-.73,1.59,.48,.36,3.9,.95,.98,1);
 softbox(u+.35,v-.15,1.67,.031,.011,4);
 softbox(u-.91,v-.28,.145,.54,.06,2.6)
 }else{
 softbox(u+.72,v-.63,.72,.44,.28,2.5);
 softbox(u-.86,v-.43,.47,.21,.08,1.9,1,.97,.94);
 softbox(u+.6,v-.14,.75,.03,.01,5.1);
 softbox(u-.13,v+.14,1.3,.036,.018,1.85)
 }}
 arr[i++]=hf(r);arr[i++]=hf(g);arr[i++]=hf(b);arr[i++]=hf(1);
 }}
 const map=new T.DataTexture(arr,w,h,T.RGBAFormat,T.HalfFloatType);map.mapping=T.EquirectangularReflectionMapping;
 map.minFilter=T.LinearFilter;map.magFilter=T.LinearFilter;map.needsUpdate=true;
 const gen=new T.PMREMGenerator(renderer);scene.environment=gen.fromEquirectangular(map).texture;map.dispose();gen.dispose()
}
environment();
scene.add(new T.HemisphereLight(0xfafcff,0xd1c9bc,.4));
function sun(color,power,x,y,z){const d=new T.DirectionalLight(color,power);d.position.set(x,y,z);scene.add(d);return d}
sun(0xfff8ea,1.15,3,7,6);sun(0xcfe8ff,1.55,-3,3,-4);sun(0xffffff,.48,5,1,-2);
const [buf,ambient]=await data,ao=new Uint8Array(ambient),n=20+new DataView(buf).getUint32(12,true),doc=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,n-20)));
function attr(k){const a=doc.accessors[k],v=doc.bufferViews[a.bufferView],s=a.type==='VEC3'?3:1;
 return new T.BufferAttribute(new (s===3?Float32Array:Uint16Array)(buf,n+8+(v.byteOffset||0)+(a.byteOffset||0),a.count*s),s)}
let vertex=0;
function matFor(m,id,part){
 const p=doc.materials[m].pbrMetallicRoughness, c=p.baseColorFactor;
 let color=new T.Color(...c.slice(0,3)),roughness=p.roughnessFactor,metalness=p.metallicFactor,opacity=c[3]??1,envMapIntensity=.77;
 const paint=(m===8&&![83,85,88,92].includes(id))||[149,178].includes(id);
 const chrome=m===10||m===6||id===246||[83,85,88,92].includes(id);
 const bulb=id===273||id===285||id===17||id===8;
 if(paint){color.set(0x243f40);roughness=.205;metalness=.7;envMapIntensity=1.04}
 else if(chrome){color.set(id===246?0x999ea0:0xe9eaeb);metalness=.94;roughness=m===6?.235:.134;envMapIntensity=.99}
 else if(m===12){color.set(part==='glass'?0x19262c:0x101b22);metalness=.44;roughness=.088;opacity=part==='glass'?.76:.84;envMapIntensity=.76}
 else if(m===7){color.set(0x242529);roughness=.72;metalness=.01;envMapIntensity=.42}
 else if(m===0){color.set(0x25282b);roughness=.39;metalness=.46;envMapIntensity=.67}
 else if(m===21){color.set(0xe4f3fc);opacity=.18;metalness=.63;roughness=.13}
 else if(m===19){color.set(0xf47205);opacity=.92;roughness=.24}
 else if(m===23){color.set(0x9c0202);opacity=.96}
 else if(m===13){color.set(0x795b46);roughness=.58;envMapIntensity=.53}
 if(m===1)envMapIntensity=.35;
 if(id===291||id===292){color.set(0x16181a);envMapIntensity=.28;roughness=.78}
 if(id===250||id===253){roughness=.07;envMapIntensity=1.3}
 if(id===257||id===258){color.set(0x101318);roughness=.38;envMapIntensity=.42}
 if(bulb){color.set(0xf8f8fb);roughness=.15;opacity=1;envMapIntensity=1}
 const options={color,metalness,roughness,opacity,transparent:opacity<1,depthWrite:opacity>=1,envMapIntensity,side:T.DoubleSide,vertexColors:true};
 const mat=paint?new T.MeshPhysicalMaterial({...options,clearcoat:1,clearcoatRoughness:.076}):new T.MeshStandardMaterial(options);
 if(mat.transparent)mat.forceSinglePass=true;
 if(paint)paints.push(mat);
 if(bulb||m===23){mat.emissive.set(m===23?0xd40800:0xf9fcff);mat.emissiveIntensity=0;bulbs.push([mat,bulb]);}
 return mat;
}
for(const node of doc.nodes){
 const {part,objectId:id}=node.extras, prim=doc.meshes[node.mesh].primitives[0],m=prim.material;
 const geo=new T.BufferGeometry(),pos=attr(prim.attributes.POSITION);
 window.fitEngineBay?.(id,pos);
 geo.setAttribute('position',pos);geo.setAttribute('normal',attr(prim.attributes.NORMAL));geo.setIndex(attr(prim.indices));
 const cc=new Uint8Array(pos.count*3);
 for(let j=0;j<pos.count;j++){
   let f=(ao[vertex++]??255)/255;
   const val=Math.round(255*(1-(1-f)*(m===12?.22:m===8?.72:.87)));
   cc[3*j]=cc[3*j+1]=cc[3*j+2]=val;
 }
 geo.setAttribute('color',new T.BufferAttribute(cc,3,true));
 if(!all[part])add(part,new T.Group());
 const obj=mesh(all[part],geo,matFor(m,id,part));obj.name=node.name;obj.userData.oid=id
}
window.makeMechanics(T,add);
function plate(g,w,h,x,y,z,ry){
 const c=document.createElement('canvas');c.width=1024;c.height=210;
 const ctx=c.getContext('2d');ctx.fillStyle='#141619';ctx.fillRect(0,0,1024,210);
 ctx.strokeStyle='#666970';ctx.lineWidth=5;ctx.strokeRect(8,8,1008,194);
 ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#f9f9f7';ctx.font='italic 900 101px Arial';ctx.fillText('LAND CRUISER',512,112,886);
 const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
 const p=mesh(g,new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({map:tex,roughness:.45,metalness:.18}),x,y,z);p.rotation.y=ry
}
plate(all.bumperF,.55,.119,-.005,.688,2.508,0);
plate(all.tailgate,.49,.108,0,.91,-2.401,pi);
const muted=new T.MeshStandardMaterial({color:0x222326,roughness:.75,metalness:.1});
for(const s of [-1,1]){
 const g=s>0?all.stepL:all.stepR;
 mesh(g,new T.BoxGeometry(.172,.033,1.72),muted,s*.945,.394,-.025);
 for(let j=0;j<5;j++)mesh(g,new T.BoxGeometry(.009,.008,1.67),muted,s*(.949+.016*j),.412,-.022);
}
// Multi-band contact shadows with separate wheel footprints.
function shadowTex(w,h){
 const c=document.createElement('canvas');c.width=w;c.height=h;
 const ctx=c.getContext('2d');return [ctx,new T.CanvasTexture(c)]
}
function spot(ctx,x,y,w,h,opacity,power=2,rot=0){
 ctx.save();ctx.translate(x,y);ctx.rotate(rot);ctx.scale(w,h);
 const grad=ctx.createRadialGradient(0,0,0,0,0,1);
 for(let k=0;k<=24;k++)grad.addColorStop(k/24,'rgba(12,14,16,'+opacity*(1-(k/24)**power)**2+')');
 ctx.fillStyle=grad;ctx.fillRect(-1,-1,2,2);ctx.restore()
}
const ground=new T.Group();scene.add(ground);
function plane(t,w,h,y){
 const p=mesh(ground,new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:t,transparent:true,depthWrite:false,toneMapped:false}),0,y,0);
 p.rotation.x=-pi/2;return p
}
const [ctx,tex]=shadowTex(768,1024);ctx.translate(384,512);ctx.scale(128,128);
spot(ctx,-.20,-.26,2.68,3.89,.22,2.1,-.06);
spot(ctx,-.08,-.09,1.67,3.10,.48,2.8);
spot(ctx,0,0,1.23,2.83,.77,4.2);
spot(ctx,.01,.03,1.12,2.42,.84,4.8);
for(const s of [-1,1])for(const z of [-1.27,1.58])spot(ctx,.72*s,z,.6,.82,.59,2.5);
tex.needsUpdate=true;
const base=plane(tex,6,8,-.012);
const [wc,wt]=shadowTex(256,256);wc.translate(128,128);wc.scale(256,256);
spot(wc,0,0,.49,.48,.49);spot(wc,0,0,.26,.30,.68);spot(wc,0,0,.16,.16,1,4.2);wt.needsUpdate=true;
for(const k of ['wheelFL','wheelFR','wheelRL','wheelRR']){
 const p=plane(wt,.99,1.18,-.008);wheelGround.push([p,k])
}
const box=new T.Box3(),centers={},sizes={},meshes=[];
for(const k of groups){
 const g=all[k];if(!g)throw Error(k);
 box.setFromObject(g);centers[k]=box.getCenter(V());sizes[k]=box.getSize(V());
 g.traverse(o=>{if(o.isMesh){o.userData.key=k;o.userData.original=o.material;meshes.push(o)}})
}
const ghost=new T.MeshBasicMaterial({color:0x3f6474,transparent:true,opacity:.055,depthWrite:false,side:T.FrontSide});
const silhouette=new T.MeshBasicMaterial({color:0x436271,transparent:true,opacity:.125,depthWrite:false,side:T.FrontSide});
const shell=k=>PARTS[k].group==='Кузов'||PARTS[k].group==='Салон';
function theme(xray,focus){
 for(const obj of meshes){
 const k=obj.userData.key,back=xray&&shell(k)&&k!==focus;
 obj.material=back?(k==='body'?ghost:silhouette):obj.userData.original;
 obj.userData.ghost=back;
 }
}
function shadows(amount,solo){
 ground.visible=camera.position.y>.001&&!solo;
 base.material.opacity=amount;
 for(const [p,k] of wheelGround){const g=all[k],c=centers[k];p.visible=g.visible;p.position.x=g.position.x+c.x;p.position.z=g.position.z+c.z;p.material.opacity=Math.max(0,1-g.position.y*2)}
}
// Soft glow at the projection lenses. Keep these out of the part picker.
const flares=[];
const [lightCtx,glow]=shadowTex(256,256);
const halo=lightCtx.createRadialGradient(128,128,0,128,128,127);
for(const [p,a] of [[0,1],[.045,.92],[.13,.37],[.3,.14],[.63,.036],[1,0]])halo.addColorStop(p,'rgba(215,232,255,'+a+')');
lightCtx.fillStyle=halo;lightCtx.fillRect(0,0,256,256);glow.needsUpdate=true;
for(const sign of [-1,1]){
  const lamp=sign>0?all.lampL:all.lampR;
  for(const [parent,x,y,z,size] of [[lamp,.604,.946,2.38,.69],[lamp,.713,.952,2.35,.49],[all.bumperF,.55,.715,2.436,.43]]){
   const f=new T.Sprite(new T.SpriteMaterial({map:glow,transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false}));
   f.position.set(sign*x,y,z);f.scale.setScalar(size);f.visible=false;parent.add(f);flares.push(f)
  }
}
function color(c){for(const m of paints)m.color.set(c)}
function lights(on){for(const f of flares)f.visible=on;for(const [m,front] of bulbs)m.emissiveIntensity=on?(front?3:1.55):0}
return {renderer,scene,camera,all,centers,sizes,meshes,theme,shadows,color,lights,shell,vehicle};
}