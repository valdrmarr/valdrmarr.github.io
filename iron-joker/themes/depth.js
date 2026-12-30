// Home artwork only. Units are design points, +Y up, +Z toward the viewer.
// A light-space depth pass and a perspective camera share the same meshes.
const ClubDepth=(()=>{
'use strict';
const rad=Math.PI/180, {sin,cos,pow,abs}=Math;
const clamp=t=>Math.max(0,Math.min(1,t));
const ease=t=>1-pow(1-clamp(t),3);
const mix=(a,b,t)=>a+(b-a)*t;
const camera=640;
// Independent toggles for comparing either path against the original renderer.
const instanceFan=true,receiverLast=true;
const sources={joker:'joker',king:'ks',queen:'qh',ace:'as',engraved:'engraved',foil:'foil',case:'case'};
const textureKeys=theme=>({
 club:['joker','king','case'],fan:['joker','engraved'],
 trick:['joker','engraved'],flight:['joker','king','queen','ace','engraved','foil']
})[theme];
const vertex=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec2 coord;
uniform mat4 frame;
uniform highp int kind;
#ifdef FAN_INSTANCES
uniform mat4 fanFrames[19];
uniform int edgeVertices;
flat out highp int fanPart;
#endif
uniform vec3 eye;
uniform vec2 lamp;
uniform bool depthOnly;
out vec3 p;
out vec2 uv;
void main(){
 mat4 model=frame;
#ifdef FAN_INSTANCES
 fanPart=0;
 if(kind==9){
   model=fanFrames[gl_InstanceID];
   fanPart=gl_VertexID<edgeVertices?7:(gl_InstanceID==0?2:9);
 }
#endif
 p=(model*vec4(position,1.)).xyz;
 uv=coord;
 if(depthOnly){
   gl_Position=vec4((p.xy-p.z*lamp)/305.,-p.z/320.,1.);
 }else{
   float w=1.-p.z/eye.z;
   gl_Position=vec4((p.xy-p.z*eye.xy/eye.z)/vec2(212.,192.),RECEIVER_LAST&&kind==10?w:-p.z/340.,w);
 }
}`;
const fragment=`#version 300 es
precision highp float;
precision highp sampler2D;
in vec3 p;
in vec2 uv;
uniform vec3 eye;
uniform vec2 lamp;
const bool fan=FAN, club=CLUB, trick=TRICK;
uniform highp int kind;
#ifdef FAN_INSTANCES
flat in highp int fanPart;
#endif
uniform sampler2D printMap,shadowMap;
uniform float angle, stepAngle;
uniform vec3 heroPos;
uniform vec3 shades[6];
out vec4 outColor;
// Keep the shadow plane in the canvas compositor's alpha format. A fully
// transparent sample must carry no light on a premultiplied WebGL surface.
// The fan keeps its existing straight-alpha context and output.
vec4 floorColor(vec3 rgb,float opacity){
 float a=clamp(opacity,0.,1.);
 return vec4(fan?rgb:rgb*a,a);
}
float grain(vec2 a){
 vec3 s=fract(a.xyx*vec3(.1031,.1030,.0973));
 s+=dot(s,s.yzx+33.33);
 return fract((s.x+s.y)*s.z);
}
float softRect(vec2 q,vec2 halfSize,float blur){
 vec2 edge=abs(q)-halfSize;
 float d=length(max(edge,0.))+min(max(edge.x,edge.y),0.);
 return 1.-smoothstep(-blur,blur,d);
}
vec2 rotate2(vec2 q,float a){return mat2(cos(a),sin(a),-sin(a),cos(a))*q;}
float shade(float incidence){
 vec2 at=(p.xy-p.z*lamp)/610.+.5;
 float here=.5-p.z/640.;
 float slope=max(0.,1.-incidence);
 float bias=(.36+slope*1.35)/640.;
 float gap=(here-texture(shadowMap,at).x)*640.;
 float spread=clamp(max(gap,0.)*.29,1.4,fan?13.:22.);
 if(gap<4.){
  float nearby=0.;
  for(int j=0;j<4;j++){
   vec2 stepDir=vec2((j%2==0?1.:-1.),(j>1?1.:-1.));
   nearby=max(nearby,here-texture(shadowMap,at+stepDir*.012).x);
  }
  spread=max(spread,clamp((nearby*640.-9.)*.24,0.,fan?13.:22.));
 }
 float occ=0.;
 vec2 dir=vec2(.762,.647);
 for(int j=0;j<12;j++){
   dir=mat2(-.73737,-.67549,.67549,-.73737)*dir;
   vec2 offset=dir*sqrt((float(j)+.5)/12.)*spread/610.;
   float z=texture(shadowMap,at+offset).x;
   float farGap=smoothstep(.055,.105,here-z);
   occ+=smoothstep(bias,bias+.0016,here-z-.0018*spread*slope)*(1.-.91*farGap);
 }
 return occ/12.;
}
vec3 fanEdge(float diffuse,float r){
 return (vec3(.72,.60,.47)*diffuse+r*.13)*vec3(1.12,.73,.68);
}
void main(){
 if(kind==10){
   float dark=0.;
   if(club){
     // Invert the projected card axes at the felt. A wider penumbra
     // separates the lifted Joker from the contact shadow of the king.
     float visibility=1.;
     for(int i=0;i<2;i++){
       vec3 item=shades[3*i];
       vec3 q=vec3(p.xy-item.xy,0.);
       vec2 size=i==0?vec2(71.5,104.5):vec2(66.5,97.);
       vec2 ground=vec2(dot(q.xy,shades[3*i+1].xy),dot(q.xy,shades[3*i+2].xy));
       float h=max(item.z+dot(ground,vec2(shades[3*i+1].z,shades[3*i+2].z)),1.);
       float penumbra=3.5+h*.35;
       float core=softRect(ground,size,penumbra);
       float soft=softRect(ground-h*lamp*.53,size+3.,penumbra*2.35);
       vec2 center=item.xy+item.z*lamp;
       vec2 delta=p.xy-center;
       vec2 contact=vec2(dot(delta,shades[3*i+1].xy),dot(delta,shades[3*i+2].xy));
       float ambient=softRect(contact,size+2.,6.+h*.49);
       visibility*=(1.-.64*core)*(1.-.49*soft)*(1.-.64*ambient);
     }
     vec2 fade=1.-smoothstep(vec2(176.,148.),vec2(211.,191.),abs(p.xy));
     dark=(1.-visibility)*fade.x*fade.y;
     // Match the square case photograph behind the transparent canvas.
     // Only its warm metal inlay catches the moving window reflection.
     vec3 metal=texture(printMap,vec2(uv.x,.5+(uv.y-.5)*384./424.)).rgb;
     float foil=smoothstep(.12,.43,metal.r-metal.b)*smoothstep(.19,.62,metal.r);
     float band=(p.x+.54*p.y+77.-angle*220.);
     float spark=foil*(.22*exp(-abs(band)*.035)+.49*exp(-abs(band)*.208))*fade.x*fade.y;
     float a=dark+spark*(1.-dark);
     vec3 rgb=mix(vec3(.008,.010,.005),vec3(1.,.945,.707),spark*(1.-dark)/max(.0001,a));
     outColor=floorColor(rgb,a);
     return;
   }
   if(trick){
     // Soft shadow under the hovering card on the open palm. A changing
     // projected area modulates the warm bounce light between the hands.
     float face=abs(cos(stepAngle));
     vec2 q=p.xy-vec2(heroPos.x-10.,-147.+heroPos.y*.31);
     q.y-=q.x*.22;
     vec2 spot=q/vec2(47.+face*16.,12.+face*10.);
     dark=(.18+.31*face)*exp(-dot(spot,spot));
     vec2 delta=(p.xy-heroPos.xy)/vec2(97.,121.);
     float light=(.049+.051*face)*exp(-dot(delta,delta));
     vec2 fade=1.-smoothstep(vec2(176.,160.),vec2(211.,191.),abs(p.xy));
     outColor=floorColor(vec3(.98,.108,.024)*light/(light+dark+.0001),(dark+light)*fade.x*fade.y);
     return;
   }
   if(fan){
     vec2 q=rotate2(p.xy-vec2(heroPos.x-10.,-147.),-.115);
     dark=.75*exp(-dot(q/vec2(65.,4.7),q/vec2(65.,4.7)));
     q-=vec2(-16.,-1.);
     dark+=.41*exp(-dot(q/vec2(98.,10.),q/vec2(98.,10.)));
   }else{
     for(int i=0;i<6;i++){
       vec3 item=shades[i];
       if(item.z< -400.)continue;
       float h=clamp(.65+item.z/245.,.12,1.);
       vec2 q=p.xy-item.xy-vec2(19.,-29.)*(.65+h);
       q=rotate2(q,i==0?.45:(i==3?-.3:.43));
       vec2 footprint=q/vec2(49.+18.*h,67.+16.*h);
       dark+=smoothstep(-400.,-150.,item.z)*(i==0?.28:.168-.07*h)*exp(-dot(footprint,footprint));
     }
     vec2 foot=(p.xy-vec2(-26.,-160.))/vec2(86.,11.);
     dark+=.41*exp(-dot(foot,foot));
   }
   vec2 fade=1.-smoothstep(vec2(144.,135.),vec2(211.,190.),abs(p.xy));
   outColor=floorColor(fan?vec3(.055,.001,.012):vec3(.205,.092,.03),min(.96,dark)*fade.x*(1.-smoothstep(p.y<0.?165.:135.,191.,abs(p.y))));
   return;
 }
 // The transparent receiver above has no normal or view-dependent material.
 vec3 n=normalize(cross(dFdx(p),dFdy(p)));
 vec3 v=normalize(eye-p);
 vec3 l=normalize(vec3(lamp,1.));
 float ndl=max(0.,dot(n,l));
 float sh=trick?0.:shade(ndl);
 float dz=heroPos.z-p.z;
 if(!club&&!trick&&dz>36.){
   vec2 projected=p.xy-heroPos.xy+dz*(fan?vec2(.26,.26):vec2(-.43,.49));
   float shadow=softRect(rotate2(projected,fan?-.31:.45),fan?vec2(56.,84.):vec2(50.,71.),13.+dz*.19);
   sh=min(1.,sh+shadow*(fan?.82:.61));
 }
 float diffuse=(.49+.505*ndl)*(1.-sh*(fan?.64:.43));
 if(club)diffuse=(.59+.47*ndl)*(1.-.53*sh);
 if(trick)diffuse=.47+.61*ndl;
 float r=grain(floor(uv*vec2(570.,804.)))-.5;
 vec3 halfV=normalize(l+v);
 float glint=pow(max(0.,dot(halfV,n)),24.);
 float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
 float strip=exp(-abs(dot(reflect(-v,n),vec3(.69,.31,.64))-.74)*19.);
 float printSheen=(r*.05+.124*glint+.064*strip)*(1.-sh*.8);
 vec3 c;
 if(kind==1||kind==2||kind==9||kind==11){
   // Clipped corners are geometry. Extend paper to the very edge of the print.
   // Engraved backs use the inset ink texture. Only the lacquered
   // variants also need the full-card sample for the gold highlight.
   // Derivatives and mipmapped reads must precede the per-primitive edge branch.
   vec2 weave=uv*vec2(207.,298.);
   float weaveWidth=length(fwidth(weave));
   vec4 col=vec4(0.);
   if(club||trick||kind==1||kind==11)col=texture(printMap,uv,-.25);
   vec2 border=min(uv,1.-uv)*vec2(1.,1.46);
   float edge=min(border.x,border.y);
   if(kind==2||kind==9){
     vec2 st=(uv-.5)/vec2(.919,.944)+.5;
     float ink=texture(printMap,st,-.28).r;
#ifdef FAN_INSTANCES
     if(fanPart==7){outColor=vec4(fanEdge(diffuse,r),1.);return;}
#endif
     vec3 line=fan?vec3(.99,.74,.57):vec3(.98,.78,.39);
     vec3 base=fan?vec3(.52,.018,.078):vec3(.028,.236,.193);
     if(trick){
       // Ruby lacquer with a directional gold die stamp and a fine raised lip.
       float t=dot(reflect(-v,n),vec3(.47,.78,.42))+.21*uv.x-.14*uv.y;
       float flare=pow(.5+.5*cos(t*12.),3.);
       vec2 delta=vec2(.0024,.0016);
       float lip=texture(printMap,st-delta).r-texture(printMap,st+delta).r;
       base=vec3(.39,.014,.043)*(.82+.21*cos((uv.x-.5)*4.));
       line=mix(vec3(.89,.577,.27),vec3(1.43,1.26,.81),flare)+lip*.26;
     }
     vec3 dye=mix(base,line,ink);
     float fillet=length(max(abs(uv-.5)*vec2(1.,1.46)-vec2(.438,.668),0.));
     c=mix(dye,vec3(.99,.945,.87),smoothstep(.019,.023,fillet));
   }else{
     c=mix(vec3(.992,.952,.874),col.rgb,col.a);
   }
   if(club&&kind==11){
     // Near-field ambient occlusion on the lower print, independent of
     // the directional shadow. The card frame follows the moving top card.
     vec2 local=rotate2(p.xy-heroPos.xy,-stepAngle);
     float occlusion=softRect(local,vec2(67.,98.),5.+.72*dz);
     c*=1.-.65*occlusion;
   }
   float rolloff=.974+.131*(uv.x-uv.y)-.065*length(uv-.5);
   c=c*diffuse*rolloff+printSheen*.68;
   c+=.032*vec3(1.,.945,.84)*pow(1.-uv.y,3.);
   c+=.018*vec3(.85,.96,1.)*pow(uv.y,2.);
   c+=.14*(1.-smoothstep(.0,.006,edge));
   if(club||trick){
     vec3 bounce=reflect(-v,n);
     float gold=smoothstep(.047,.208,col.r-col.b)*smoothstep(.17,.5,col.r)*col.a;
     if(kind==2)gold=col.r;
     // A broad softbox and a narrow strip at an angle reflect differently
     // from varnished stock, black ink, and metallic areas of the print.
     float d=dot(bounce,vec3(.72,.58,.13))+.08*uv.x+.045*uv.y-.14-angle*.36;
     float wide=exp(-abs(d)*6.5),fine=exp(-abs(d+.045)*48.);
     vec3 spec=vec3(1.,.925,.77)*(wide*.09+fine*.049+gold*(wide*.31+fine*.49));
     if(club){
       float bars=.5+.5*sin(.040*p.x+.063*p.y+angle*.65);
       c*=mix(vec3(.837,.808,.757),vec3(1.049,1.027,.968),smoothstep(.09,.97,bars));
       c*=1.-.075*smoothstep(-18.,132.,p.x-.45*p.y);
       c+=vec3(.028,.021,.014)+spec*(1.-.87*sh);
       c*=1.-.19*smoothstep(.72,1.,uv.y)*(1.-uv.x*.46);
       c*=1.-.24*(1.-smoothstep(.0,.009,edge))*smoothstep(.3,.7,uv.x+uv.y);
       c+=vec3(.134,.107,.079)*(1.-smoothstep(.0,.01,edge))*(1.-uv.y);
     }else{
       float lower=smoothstep(-36.,140.,-p.y+.48*p.x);
       float key=clamp(.5+.5*dot(n,normalize(vec3(-.25,.78,.52))),0.,1.);
       vec3 reflected=mix(vec3(.86,.23,.095),vec3(1.,.813,.56),key);
       c*=mix(vec3(1.066,.993,.857),vec3(1.014,.653,.475),lower);
       c+=spec+reflected*(.42*rim+.19*lower+.072*(1.-ndl));
       c+=vec3(1.,.275,.104)*.118*smoothstep(.66,.97,abs(n.y));
     }
   }else if(fan){
     float key=smoothstep(-185.,145.,p.x+p.y*.47);
     float bright=smoothstep(0.,65.,p.z);
     vec3 wash=mix(vec3(.27,.105,.112),vec3(1.,.945,.862),key);
     c*=mix(wash,vec3(1.04,1.025,1.02),bright);
     c+=vec3(.53,.012,.074)*pow(clamp((-p.y+16.)/165.,0.,1.),3.);
     if(kind==2||kind==9){
      c+=vec3(.032,.009,.006);
#ifdef FAN_INSTANCES
      if(fanPart==9){
#else
      if(kind==9){
#endif
       vec2 loc=vec2(uv.x-.5,.5-uv.y)*vec2(104.,152.);
       vec2 next=rotate2(loc+vec2(0.,103.),stepAngle)-vec2(0.,103.);
       vec2 distanceTo=abs(next)-vec2(52.,76.);
       c*=1.-.68*exp(-.30*length(max(distanceTo,0.)));
      }
      c*=1.-.52*smoothstep(-18.,13.,p.y*.36+80.-length(p.xy-vec2(-20.,-50.)));
     }
   }else{
     c*=vec3(1.,.992,.98);
     c+=.062*sh;
     c+=vec3(.012,.009,.005)*min(3.,max(0.,p.z/25.));
   }
   c+=rim*.24;
   c+=.014*sin(weave.x*6.28)*sin(weave.y*6.28)/(1.+weaveWidth);
   c-=.60*max(c-.933,vec3(0.));
 }else if(kind==3||kind==4||kind==8){
   // Metallic die stamp, adjacent dark bevel and irregular paper grain.
   float ink=0.,lip=0.;
   if(kind==3){
    ink=texture(printMap,uv,-.3).r;
    vec2 delta=vec2(.0026,.0017);
    lip=texture(printMap,uv-delta).r-texture(printMap,uv+delta).r;
   }else if(kind==4){
    vec2 m=min(uv,1.-uv);
    float d=abs(min(m.x,m.y*4.8)-.13);
    ink=1.-smoothstep(.008,.04,d);
    float x=abs(uv.x-.5)+abs(fract(uv.y*8.)-.5)*.8;
    ink=max(ink,.72*(1.-smoothstep(.012,.065,abs(x-.18))));
   }
   vec3 emerald=vec3(.008,.249,.195)*diffuse;
   emerald+=vec3(.046,.068,.071)*glint+.028*strip;
   float foilLight=pow(.5+.5*cos((uv.x-.58*uv.y+angle)*9.),2.);
   vec3 gold=mix(vec3(.77,.465,.143),vec3(1.33,1.13,.69),foilLight);
   gold+=.34*glint+strip*.34;
   c=mix(emerald,gold*(.42+.59*diffuse),ink)+lip*.095+r*.08;
   c+=rim*.095;
   vec2 b=min(uv,1.-uv);
   c+=.08*(1.-smoothstep(.0,.009,min(b.x,b.y)));
 }else if(kind==5){
   float t=uv.x*38.;
   float edges=.86+.14*cos(t*6.283)+.038*sin(t*12.);
   c=vec3(.99,.932,.821)*diffuse*(edges+r*.13);
 }else if(kind==6){
   c=vec3(.98,.934,.839)*diffuse*(.87+.13*uv.y)+r*.085;
 }else{
   c=vec3(.72,.60,.47)*diffuse+r*.13;
   if(fan)c=fanEdge(diffuse,r);
   if(trick)c=vec3(1.,.68,.37)*(.68+.33*glint+r*.085);
 }
 outColor=vec4(c,1.);
}`;
const shadowFragment=`#version 300 es
precision highp float;
void main(){}`;

function pose(x,y,z,rx=0,ry=0,rz=0,out=new Float32Array(16)){
 const a=cos(rx*rad),b=sin(rx*rad),c=cos(ry*rad),d=sin(ry*rad),e=cos(rz*rad),f=sin(rz*rad);
 out[0]=e*c-f*b*d;out[1]=f*c+e*b*d;out[2]=-a*d;out[3]=0;
 out[4]=-f*a;out[5]=e*a;out[6]=b;out[7]=0;
 out[8]=e*d+f*b*c;out[9]=f*d-e*b*c;out[10]=a*c;out[11]=0;
 out[12]=x;out[13]=y;out[14]=z;out[15]=1;
 return out;
}
const point=(m,x,y,z)=>[0,1,2].map(i=>m[i+12]+x*m[i]+y*m[i+4]+z*m[i+8]);

// Each mesh is uploaded once. Card corners and the bevel around the case
// are rounded in object space so a tilt reveals an actual cut edge.
function shapes(make,theme,batchFan=false){
 function grid(nx,ny,fn,upload=make){
  const vertices=[],indices=[];
  for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
   const u=i/nx,v=j/ny;
   vertices.push(...fn(u,v),u,v);
   if(i<nx&&j<ny){
    const a=j*(nx+1)+i,b=a+nx+1;
    indices.push(a,b,b+1,a,b+1,a+1)
   }
  }
  return upload(vertices,indices);
 }
 const quad=(tl,tr,bl,br)=>grid(1,1,(u,v)=>[0,1,2].map(i=>mix(mix(tl[i],tr[i],u),mix(bl[i],br[i],u),v)));
 function card(w,h,bend,merge=false){
  const H=h/2,W=w/2,R=w*.058;
  const ys=[-H,-H+.076*R,-H+.293*R,-H+.617*R,-H+R];
  const lines=ys.concat(Array.from({length:11},(_,i)=>(i-5)*(H-R)/6),ys.slice().reverse().map(y=>-y));
  const field=(i,j,z=0)=>{
   const y=lines[j],b=Math.max(0,abs(y)-H+R),x=(i/8-1)*(W-R+Math.sqrt(Math.max(0,R*R-b*b)));
   return [x,-y,bend*(.48*(x/W)**2+(y/H)**2+.32*x*y/(W*H))+z,x/w+.5,y/h+.5];
  };
  const top=[],ix=[],N=lines.length-1,loop=[];
  for(let j=0;j<=N;j++)for(let i=0;i<=16;i++){
   top.push(...field(i,j));
   if(i<16&&j<N){
    const k=j*17+i;ix.push(k,k+1,k+17,k+1,k+18,k+17)
   }
  }
  for(let i=0;i<16;i++)loop.push([i,0]);
  for(let j=0;j<N;j++)loop.push([16,j]);
  for(let i=16;i>0;i--)loop.push([i,N]);
  for(let j=N;j>0;j--)loop.push([0,j]);
  const edge=grid(loop.length,1,(u,v)=>{
   const [i,j]=loop[Math.round(loop.length*u)%loop.length];
   return field(i,j,-.68*v).slice(0,3)
  },merge?(vertices,indices)=>({vertices,indices}):make);
  if(merge){
   // Keep the original edge then print triangle order for each instance,
   // including coincident bevel samples on antialiased card corners.
   const edgeVertices=edge.vertices.length/5;
   const batch=make(edge.vertices.concat(top),edge.indices.concat(ix.map(i=>i+edgeVertices)));
   return {batch,edgeVertices};
  }
  return {face:make(top,ix),edge};
 }
 const floor=quad([-212,192,0],[212,192,0],[-212,-192,0],[212,-192,0]);
 if(theme==='club')return {floor,king:card(143,209,1.04),hero:card(133,194,1.38)};
 if(theme==='trick')return {floor,hero:card(148,216,1.65)};
 if(theme==='fan')return {floor,fan:card(104,152,.55,batchFan),hero:card(106,155,2.1)};
 const flying=card(91,133,2.7);
 const box=[];
 const piece=(kind,mesh)=>box.push([mesh,kind]);
 const cut=x=>Math.sqrt(Math.max(0,17*17-x*x))*.55;
 const W=50,H=71,D=15;
 // Front, die-cut thumb notch and its top edge.
 const face=[],ix=[];
 for(let i=0;i<=60;i++){
  const u=i/60,x=100*u-50,b=cut(x);
  face.push(x,H-b,D,u,b/142,x,-H,D,u,1);
  if(i<60){const k=i*2;ix.push(k,k+2,k+1,k+1,k+2,k+3)}
 }
 piece(3,make(face,ix));
 piece(7,grid(60,1,(u,v)=>[100*u-W,H-cut(100*u-W),D-1.1*v]));
 for(const s of [-1,1]){
  piece(4,grid(1,1,(u,v)=>[s*(W+.75),H-v*142,D-1-28*u]));
  piece(8,grid(8,1,(u,v)=>[s*(W-1+1.75*sin(u*Math.PI/2)),H-142*v,D-1.4+1.4*cos(u*Math.PI/2)]));
  piece(8,grid(1,5,(u,v)=>[s*(W+13.5*(1-v)),H+16*(1-v),(-13+26*u)*(.68+.32*v)]));
 }
 piece(8,quad([-W,-H,D],[W,-H,D],[-W,-H,-D],[W,-H,-D]));
 piece(6,grid(18,9,(u,v)=>{
  const x=(u-.5)*100,y=1-v;
  return [x*(1-.05*y),H+28*y-5*pow(abs(x)/W,9)*y,-14-24*y+6*y*y]
 }));
 piece(6,grid(1,1,(u,v)=>[u*94-47,H+13.5-28*v,11.8]));
 piece(5,grid(1,1,(u,v)=>[47-94*v,H+13.5,12-24*u]));
 piece(5,grid(1,1,(u,v)=>[47,H+13.5-20*v,12-24*u]));
 return {flying,box,floor}
}

// The slow pass lingers on both prints and accelerates gently through the edge.
function orbit(time){
 const t=Math.max(0,time-1.08)*2*Math.PI/10.6;
 return t-.285*sin(2*t)
}
// Scratch space belongs to a single WebGL context. Both passes consume
// every frame before its matrices and draw records can be reused.
function layout(mesh,theme,time,x,y,drift,control={},scratch={}){
 const fan=theme==='fan';
 const objects=scratch.objects??=[],entries=scratch.entries??=[],matrices=scratch.matrices??=[];
 const shades=(scratch.shades??=new Float32Array(18)).fill(-512);
 objects.length=0;
 let cursor=0;
 function nextMatrix(){
  const i=cursor++;
  return matrices[i]??=new Float32Array(16);
 }
 function matrix(x,y,z,rx,ry,rz){
  return pose(x,y,z,rx,ry,rz,nextMatrix())
 }
 function show(m,k,tex,frame){
  const item=entries[objects.length]??={};
  item.m=m;item.k=k;item.tex=tex;item.frame=frame;
  objects.push(item)
 }
 function card(mesh,art,m){
  show(mesh.face,art==='engraved'?2:1,art,m);
  show(mesh.edge,7,null,m)
 }
 const slow=drift?time:0;
 if(theme==='club'){
  const opened=control.open||0,hover=control.hover||0;
  const landing=1-ease(time/.86),deal=1-ease((time-.09)/.91);
  const raise=hover*.66+opened*.34;
  const rear=matrix(60-40*opened-22*landing,35+2*opened-15*landing,
     10+2*hover,1.5+y*1.65,-1.7+x*1.85,-3+13*opened+11*landing+x*.9);
  const front=matrix(83+5*x-2*opened-43*deal,1+3*y+2.4*sin(slow*1.18)+4*raise-13*opened-11*deal,
     25+14*raise+12*opened+deal*9,-1.1+y*(2+3*raise)+1.55*sin(slow*.87)+2.5*opened,
     2.8+x*(3.25+3*raise)+1.35*sin(slow*.61),-16+24*deal+5*opened+2.9*x+.63*sin(slow*.89));
  show(mesh.king.face,11,'king',rear);
  show(mesh.king.edge,7,null,rear);
  card(mesh.hero,'joker',front);
  for(const [i,m] of [rear,front].entries()){
   const a=m[0]+.63*m[2],b=m[4]+.63*m[6],c=m[1]-.66*m[2],d=m[5]-.66*m[6];
   const det=a*d-b*c;
   shades.set([m[12]+.63*m[14],m[13]-.66*m[14],m[14],
     d/det,-b/det,m[2],-c/det,a/det,m[6]],i*9);
  }
  return {objects,step:Math.atan2(front[1],front[0]),shades,heroPos:front.subarray(12,15)}
 }
 if(theme==='trick'){
  const entrance=1-ease(time/.83);
  const phase=(control.phase??orbit(slow))+.19*entrance;
  // Apply the decorative roll in card space, then spin about the screen's vertical Y axis.
  const roll=(-18-19*entrance+4*x+2.7*sin(slow*.88))*rad;
  const m=matrix(12*x+18*entrance+3.1*sin(slow*.89),9*y+28*entrance+6*sin(slow*1.37),
    6+5*sin(slow*.91),0,phase/rad,0);
  for(let i=0;i<3;i++){
   const h=m[i],k=m[i+4];
   m[i]=h*cos(roll)+k*sin(roll);
   m[i+4]=k*cos(roll)-h*sin(roll);
  }
  card(mesh.hero,'joker',m);
  const back=nextMatrix();back.set(m);
  back.set(point(m,0,0,-.68),12);
  show(mesh.hero.face,2,'engraved',back);
  return {objects,step:phase,shades,heroPos:m.subarray(12,15)}
 }
 if(fan){
  const spread=ease(time/1.16);
  const stack=matrix(0,-24,-53,7+y*5,-6+x*9,0);
  const batch=mesh.fan.batch;
  if(batch&&!scratch.views){
   // Instance 0 is the topmost engraved card, without a neighbour above it.
   const packed=scratch.packed=new Float32Array(19*16);
   scratch.views=Array.from({length:19},(_,i)=>packed.subarray((18-i)*16,(19-i)*16));
  }
  for(let i=0;i<19;i++){
   const a=mix(-76,101-i*10.65,spread)+x*3;
   // This rotation is around Z only. Match the Float32 rounding of
   // the original pose before applying the shared fan transform.
   const c=Math.fround(cos(a*rad)),s=Math.fround(sin(a*rad));
   const frame=batch?scratch.views[i]:nextMatrix();
   for(let j=0;j<3;j++){
    frame[j]=stack[j]*c+stack[j+4]*s;
    frame[j+4]=stack[j]*-s+stack[j+4]*c;
    frame[j+8]=stack[j+8];
    frame[j+12]=stack[j+12]+(-s*103)*stack[j]+(c*103)*stack[j+4]+(i*1.6)*stack[j+8];
   }
   frame[3]=frame[7]=frame[11]=0;frame[15]=1;
   if(!batch){
    card(mesh.fan,'engraved',frame);
    if(i<18)objects[objects.length-2].k=9;
   }
  }
  if(batch)show(batch,9,'engraved',scratch.packed);
  const jump=ease((time-.06)/1.22);
  const rise=sin(slow*.94)*4;
  const front=matrix(-3+7*x,-28+rise-34*(1-jump)+4*y,92+4*cos(slow*.71),
     -4+y*10+2*sin(slow*.72),10+x*13+2*cos(slow*.79)+67*(1-jump),mix(-5,18,jump)+x*4+1.6*sin(slow*.88));
  card(mesh.hero,'joker',front);
  return {objects,step:10.65*spread*rad,shades,heroPos:front.subarray(12,15)}
 }
 const box=matrix(-60,-62,0,22+y*4,-23+x*6,-15+x*2);
 for(const [m,k] of mesh.box)show(m,k,k===3?'foil':null,box);
 // The entire first leg is normal to the mouth. The bottom corners clear
 // the rim before the cards turn, banking out along individual paths.
 shades.set(point(box,0,0,0));
 const targets=[
  ['engraved',125,118,-139,-26,-27,-39],
  ['ace',129,-39,-70,48,3,-23],
  ['queen',-138,60,-62,1,18,18],
  ['king',-42,105,-39,21,5,-12],
  ['joker',40,37,67,-9,-14,-24]
 ];
 targets.forEach(([art,tx,ty,tz,rx,ry,rz],i)=>{
  const t=time-i*.145;
  if(t<=0)return;
  const shoot=clamp(t/.49);
  const turn=ease((t-.49)/1.19);
  const mouth=point(box,0,mix(1,134,shoot),i*1.02-2);
  // A slow-motion follow-through keeps moving along the launch vector.
  const onward=drift?1-.055*Math.exp(-Math.max(t-1.66,0)*.47):1;
  const aim=turn*onward;
  const bank=sin(Math.PI*turn);
  const center=[
   mix(mouth[0],tx,aim)+bank*tx*.04,
   mix(mouth[1],ty,aim)+bank*(i===1?52:15),
   mix(mouth[2],tz,aim)+bank*(i===2?-34:18)
  ];
  const m=matrix(...center,
    mix(22+y*4,rx+6*y+1.9*sin(slow*.49+i),turn),
    mix(-23+x*6,ry+8*x+2.7*sin(slow*.43+i*2),turn)+bank*(i%2?15:-18),
    mix(-15+x*2,rz+2*x,turn)+bank*(i%2?12:-9));
  shades.set([center[0],center[1],mix(-480,center[2],turn)],3*(i+1));
  card(mesh.flying,art,m)
 });
 return {objects,shades,heroPos:shades.subarray(15),step:0}
}

async function pipeline(gl,theme,images,quality=1,stopped){
 const fan=theme==='fan',club=theme==='club',trick=theme==='trick';
 const batch=instanceFan&&fan&&'drawElementsInstanced' in gl&&typeof gl.drawElementsInstanced==='function';
 const dispose=[];
 function release(){while(dispose.length)dispose.pop()()}
 try{
  return await build(batch);
 }catch(error){
  release();
  if(!batch||gl.isContextLost()||stopped())throw error;
  // Compatibility fallback for a driver that rejects dynamic matrix indexing.
  try{return await build(false)}catch(second){release();throw second}
 }
 async function build(batchFan){
 function own(item,kind){
  if(!item)throw Error('Out of graphics memory');
  dispose.push(()=>gl['delete'+kind](item));return item
 }
 function program(fs){
  const prog=own(gl.createProgram(),'Program');
  for(const [source,type] of [[vertex.replace('RECEIVER_LAST',String(receiverLast)),gl.VERTEX_SHADER],[fs,gl.FRAGMENT_SHADER]]){
   const shader=own(gl.createShader(type),'Shader');
   gl.shaderSource(shader,batchFan?source.replace('#version 300 es','#version 300 es\n#define FAN_INSTANCES'):source);
   gl.compileShader(shader);
   gl.attachShader(prog,shader)
  }
  gl.linkProgram(prog);
  return prog;
 }
 function uniforms(prog){
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
  const res={prog};
  for(const name of ['frame','eye','lamp','depthOnly','kind','angle','stepAngle','heroPos','shades[0]','shadowMap','printMap'])res[name]=gl.getUniformLocation(prog,name);
  if(batchFan)res.fanFrames=gl.getUniformLocation(prog,'fanFrames[0]');
  return res
 }
 const concurrent=gl.getExtension('KHR_parallel_shader_compile');
 const front=program(fragment.replace('FAN',String(fan)).replace('CLUB',String(club)).replace('TRICK',String(trick)));
 const back=trick?null:program(shadowFragment);
 // Submit both passes first. Reading the compile/link status synchronously
 // used to block the return animation on mobile GPUs.
 if(concurrent){
  while(!stopped()&&!gl.isContextLost()&&[front,back].some(program=>program&&!gl.getProgramParameter(program,concurrent.COMPLETION_STATUS_KHR))){
   await new Promise(resolve=>requestAnimationFrame(resolve));
  }
 }
 if(stopped()||gl.isContextLost()){release();return null}
 const lit=uniforms(front),shadow=back&&uniforms(back);
 const passes=shadow?[shadow,lit]:[lit],floorFrame=pose(0,0,0);
 const mesh=shapes((vertices,indices)=>{
  const vao=own(gl.createVertexArray(),'VertexArray');gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER,own(gl.createBuffer(),'Buffer'));
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,20,0);
  gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,2,gl.FLOAT,false,20,12);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,own(gl.createBuffer(),'Buffer'));
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.STATIC_DRAW);
  return {vao,count:indices.length}
 },theme,batchFan);
 const textures={},target=gl.TEXTURE_2D;
 function texture(filter){
  const tex=own(gl.createTexture(),'Texture');gl.bindTexture(target,tex);
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,filter);
  gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,filter===gl.NEAREST?filter:gl.LINEAR);
  for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(target,key,gl.CLAMP_TO_EDGE);
  return tex
 }
 for(const [key,img] of Object.entries(images)){
  textures[key]=texture(gl.LINEAR_MIPMAP_LINEAR);
  if(img.data)gl.texImage2D(target,0,gl.RGBA,img.width,img.height,0,gl.RGBA,gl.UNSIGNED_BYTE,img.data);
  else gl.texImage2D(target,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
  gl.generateMipmap(target)
 }
 const resolution=quality<1?768:1024;
 let depth=null,fbo=null;
 if(shadow){
  depth=texture(gl.NEAREST);
  gl.texImage2D(target,0,gl.DEPTH_COMPONENT24,resolution,resolution,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
  fbo=own(gl.createFramebuffer(),'Framebuffer');gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,target,depth,0);
  gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('No depth buffer');
 }
 gl.enable(gl.DEPTH_TEST);gl.clearDepth(1);gl.clearColor(0,0,0,0);
 // The light, pass selection and sampler units do not change between frames.
 for(const pass of passes){
  gl.useProgram(pass.prog);
  gl.uniform1i(pass.depthOnly,+(pass===shadow));
  if(batchFan&&pass===lit)gl.uniform1i(gl.getUniformLocation(pass.prog,'edgeVertices'),mesh.fan.edgeVertices);
  gl.uniform2f(pass.lamp,fan?.78:-.63,fan?.77:.66);
 }
 gl.uniform1i(lit.shadowMap,trick?0:1);gl.uniform1i(lit.printMap,0);
 function drawFloor(pass){
  // Blending is disabled. All solids emit alpha one and pass LESS against
  // clear depth 1. At z=w EQUAL therefore selects exactly untouched samples,
  // including the uncovered parts of MSAA edges. World-space p and UV stay
  // unchanged. Only the receiver may output a fractional alpha.
  if(receiverLast)gl.depthFunc(gl.EQUAL);
  else gl.depthMask(false);
  gl.uniform1i(pass.kind,10);
  if(club)gl.bindTexture(target,textures.case);
  gl.uniformMatrix4fv(pass.frame,false,floorFrame);
  gl.bindVertexArray(mesh.floor.vao);
  gl.drawElements(gl.TRIANGLES,mesh.floor.count,gl.UNSIGNED_SHORT,0);
  if(receiverLast)gl.depthFunc(gl.LESS);
  else gl.depthMask(true);
 }
 const scratch={};
 function render(time,x,y,drift=true,control){
  const scene=layout(mesh,theme,time,x,y,drift,control,scratch);
  for(const pass of passes){
   const cast=pass===shadow;
   gl.useProgram(pass.prog);
   if(shadow){
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(target,cast?null:depth);
   }
   gl.activeTexture(gl.TEXTURE0);
   gl.bindFramebuffer(gl.FRAMEBUFFER,cast?fbo:null);
   gl.viewport(0,0,cast?resolution:gl.drawingBufferWidth,cast?resolution:gl.drawingBufferHeight);
   gl.clear(gl.DEPTH_BUFFER_BIT|(cast?0:gl.COLOR_BUFFER_BIT));
   if(!cast){
    gl.uniform3f(pass.eye,78*x,57*y,camera);
    gl.uniform3fv(pass.heroPos,scene.heroPos);
    if(club||theme==='flight')gl.uniform3fv(pass['shades[0]'],scene.shades);
    if(theme!=='flight')gl.uniform1f(pass.stepAngle,scene.step);
    if(!fan)gl.uniform1f(pass.angle,club?.43*x+.25*y+.31*(control?.open||0)+(drift?.28*sin(time*.8):0)
     :.12*x+.09*y+(drift?.085*sin(time*.8):0))
   }
   if(!cast&&!receiverLast)drawFloor(pass);
   let bound=null;
   // Preserve front-to-back order. Each edge and face share a pose.
   let lastFrame=null,lastKind=10;
   for(let i=scene.objects.length-1;i>=0;i--){
    const {m,k,tex,frame}=scene.objects[i];
    if((!cast||batchFan)&&lastKind!==k){gl.uniform1i(pass.kind,k);lastKind=k}
    if(!cast){
     if(tex&&bound!==textures[tex]){
      bound=textures[tex];gl.bindTexture(target,bound)
     }
    }
    if(batchFan&&m===mesh.fan.batch){
     gl.uniformMatrix4fv(pass.fanFrames,false,frame);
     gl.bindVertexArray(m.vao);
     gl.drawElementsInstanced(gl.TRIANGLES,m.count,gl.UNSIGNED_SHORT,0,19);
     continue
    }
    if(frame!==lastFrame){gl.uniformMatrix4fv(pass.frame,false,frame);lastFrame=frame}
    gl.bindVertexArray(m.vao);gl.drawElements(gl.TRIANGLES,m.count,gl.UNSIGNED_SHORT,0)
   }
   if(!cast&&receiverLast)drawFloor(pass);
  }
  gl.bindVertexArray(null);
  return scene.heroPos
 }
 return {render,release}
 }
}

// Runtime. No graphics contexts, image requests or animation loops are
// created while a different menu is open or a player is at the table.
function mount(host,theme,holdIntro=false){
 const club=theme==='club',trick=theme==='trick';
 const control={open:0,hover:0,phase:0};
 let opened=false,spinTime=0,velocity=0,turn=0;
 const canvas=host.querySelector('canvas'),poster=host.querySelector('img');
 const media=window.matchMedia('(prefers-reduced-motion: reduce)');
 const listeners=[];
 function listen(node,type,callback,options){
  node.addEventListener(type,callback,options);
  listeners.push(()=>node.removeEventListener(type,callback,options));
 }
 let request=null,last=null,elapsed=0,scene=null,closed=false,gl=null;
 const reveal=window.ClubShell?.homeReady;
 let arriving=!!reveal;
 reveal?.then(()=>{arriving=false;sync()});
 // Freeze in place for the short page exit. Dispose only after the fade.
 let sleeping=false;
 exit.pause=()=>{sleeping=true;stop()};
 exit.resume=()=>{sleeping=false;holdIntro=false;sync()};
 let aimX=0,aimY=0,x=0,y=0,press=null,dragged=false,hover=false;
 let inputBox=null;
 const invalidateInputBox=()=>{inputBox=null};
 let replayAt=0,activeUntil=0;
 const wake=()=>{activeUntil=performance.now()+1250};
 const stop=()=>{
  if(request!==null)cancelAnimationFrame(request);
  request=last=null
 };
 function standby(){
  stop();
  canvas.hidden=true;poster.hidden=false;
  host.disabled=true;
  host.classList.remove('pending');
  if(!elapsed&&!media.matches&&host.closest('.live'))host.classList.add('poster-intro');
  host.classList.toggle('intro-held',holdIntro||arriving);
 }
 function exit(){
  closed=true;
  stop();
  for(const off of listeners)off();
  if(gl&&!gl.isContextLost()){
   scene?.release();
   gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
  scene=null;gl=null;
 }
 function sync(){
  if(sleeping)return;
  host.classList.toggle('intro-held',holdIntro||arriving);
  if(!scene||closed)return;
  if(media.matches||gl.isContextLost()){reset();standby();return}
  if(document.hidden){reset();stop();return}
  // Compose the opening pose while the menu slides in, without spending any
  // of the deal animation behind the transition or showing its final poster.
  if(holdIntro||arriving){
   if(canvas.hidden)presentFrame();
   return
  }
  host.disabled=false;
  if(request===null)request=requestAnimationFrame(draw)
 }
 function draw(now){
  if(closed||!scene||sleeping)return;
  invalidateInputBox();
  request=requestAnimationFrame(draw);
  // Follow the display cadence during idle drift as well as input.
  // Ignore duplicate timestamps and sub-2 ms synthetic callbacks only.
  const delta=last===null?0:now-last;
  if(last!==null&&delta<2)return;
  last=now;
  const active=elapsed<2.5||now<activeUntil||press||turn||replayAt||abs(velocity)>.1;
  // Keep the original integration limits after a long stalled frame.
  const dt=Math.min(active?.056:.067,delta*.001);
  if(replayAt){
   if(now<replayAt){canvas.style.opacity=String(clamp((replayAt-now)/155));return}
   replayAt=0;elapsed=0;canvas.style.opacity='1';
  }
  elapsed+=dt;
  const follow=1-Math.exp(-dt*8.6);
  x=mix(x,aimX,follow);y=mix(y,aimY,follow);
  const idle=hover?.075:1;
  if(club){
   control.open=mix(control.open,+opened,1-Math.exp(-dt*5.9));
   control.hover=mix(control.hover,+hover,follow)
  }
  if(trick&&!press){
   const prev=spinTime;
   spinTime+=dt*(hover?.66:1);
   control.phase+=orbit(spinTime)-orbit(prev);
   const decay=Math.exp(-dt*3.85);
   control.phase+=velocity*(1-decay)/3.85;
   velocity*=decay;
   if(turn){
    const step=Math.min(turn,dt/2.1);
    control.phase+=Math.PI*(cos((turn-step)*Math.PI)-cos(turn*Math.PI));
    turn-=step
   }
  }
  presentFrame(idle);
 }
 function presentFrame(idle=1){
  scene.render(elapsed,x+idle*.31*sin(elapsed*.67),y+idle*.23*sin(elapsed*.88+.7),true,control);
  if(canvas.hidden){
   host.classList.remove('pending');
   canvas.hidden=false;poster.hidden=true
  }
 }
 function track(e){
  if(host.disabled||!e.isPrimary)return;
  wake();
  if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>8)dragged=true;
  // Pen and touch devices can send several samples per refresh. Preserve
  // their individual timestamps for angular velocity, read geometry once.
  const box=inputBox||(inputBox=host.getBoundingClientRect());
  if(!box.width||!box.height)return;
  const bound=n=>Math.max(-1,Math.min(1,n));
  if(trick&&press&&dragged){
   const delta=(e.clientX-press.lastX)*Math.PI*2/box.width;
   const dt=Math.max(.004,(e.timeStamp-press.lastTime)*.001);
   control.phase+=delta;
   velocity=mix(velocity,Math.max(-10,Math.min(10,delta/dt)),.58);
   press.lastX=e.clientX;press.lastTime=e.timeStamp
  }
  hover=true;
  aimX=bound((e.clientX-box.left)/box.width*2-1);
  aimY=bound(1-(e.clientY-box.top)/box.height*2)
 }
 function reset(){wake();hover=false;aimX=0;aimY=0;press=null}
 if(!host.closest('.live')||!window.WebGL2RenderingContext||media.matches){
  standby();return exit
 }
 listen(host,'pointerdown',e=>{
  if(!e.isPrimary)return;
  if((club||trick)&&e.button!==0)return;
  invalidateInputBox();
  dragged=false;press={x:e.clientX,y:e.clientY,lastX:e.clientX,lastTime:e.timeStamp};
  if(club||trick){
   host.setPointerCapture?.(e.pointerId);
   if(trick){velocity=0;turn=0}
  }
  track(e)
 },{passive:true});
 listen(host,'pointermove',track,{passive:true});
 if(window.addEventListener){
  listen(window,'resize',invalidateInputBox,{passive:true});
  listen(window,'scroll',invalidateInputBox,{passive:true,capture:true});
 }
 listen(host,'pointerup',e=>{
  if(!e.isPrimary)return;
  if(trick&&press)velocity*=Math.exp(-Math.max(0,e.timeStamp-press.lastTime-45)*.014);
  press=null;
  if(e.pointerType!=='mouse')reset()
 });
 listen(host,'pointerleave',e=>{if(!press||!host.hasPointerCapture?.(e.pointerId))reset()});
 listen(host,'pointercancel',()=>{velocity=0;reset()});
 listen(host,'lostpointercapture',()=>{if(press)reset()});
 listen(host,'click',e=>{
  if(host.disabled||(e.detail&&dragged))return;
  wake();
  if(club){
   opened=!opened;
   host.setAttribute('aria-pressed',String(opened))
  }else if(trick){
   velocity=0;turn=1
  }else if(!replayAt)replayAt=performance.now()+155
 });
 listen(document,'visibilitychange',sync);
 if(media.addEventListener)listen(media,'change',sync);
 listen(canvas,'webglcontextlost',standby);
 const load=async key=>{
  const img=new Image();
  await new Promise((ok,fail)=>{
   img.onload=ok;img.onerror=fail;
   img.src='/iron-joker/themes/'+sources[key]+'.webp'
  });
  if(img.decode)await img.decode().catch(()=>{});
  return [key,img]
 };
 Promise.all(textureKeys(theme).map(load)).then(async rows=>{
  if(closed)return;
  const width=host.getBoundingClientRect().width*(window.devicePixelRatio||1);
  const scale=Math.min(2.5,Math.max(1.25,Math.round(width/212)*.5));
  canvas.width=424*scale;canvas.height=384*scale;
  gl=canvas.getContext('webgl2',{alpha:true,antialias:true,depth:true,premultipliedAlpha:theme!=='fan',powerPreference:'low-power'});
  if(!gl){standby();return}
  scene=await pipeline(gl,theme,Object.fromEntries(rows),scale/2,()=>closed);
  if(closed||!scene){if(!closed)standby();return}
  if(gl.getError()!==gl.NO_ERROR)throw Error('Graphics initialization failed');
  sync()
 }).catch(()=>{if(!closed){standby();exit()}});
 return exit
}
return {mount};
})();
