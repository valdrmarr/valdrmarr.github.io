// Evaluate the actual CSS flight, opacity, turn and cast-shadow keyframes.
// No frame rate or fixed time step is assumed. The worker uses the display clock.
globalThis.FlightGeometry=(()=>{
  "use strict";
  const number=/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi;
  const linear=t=>t;
  const curves=new Map();
  function easing(key) {
    if(!key || key==="linear")return linear;
    if(curves.has(key))return curves.get(key);
    const parts=key.match(number)?.map(Number);
    if(!key.startsWith("cubic-bezier(") || parts?.length!==4)throw Error("Unsupported effect timing");
    const [a,b,c,d]=parts;
    const ax=1+3*(a-c),bx=3*c-6*a,cx=3*a;
    const ay=1+3*(b-d),by=3*d-6*b,cy=3*b;
    function at(t){
      if(t<=0||t>=1)return t;
      let u=t,lo=0,hi=1;
      for(let i=0;i<15;i++){
        const err=((ax*u+bx)*u+cx)*u-t;
        if(Math.abs(err)<1e-12)break;
        if(err>0)hi=u;else lo=u;
        const step=u-err/((3*ax*u+2*bx)*u+cx);
        u=step>lo&&step<hi?step:(lo+hi)*.5;
      }
      return ((ay*u+by)*u+cy)*u;
    }
    curves.set(key,at);
    return at;
  }
  function property(keys,name,read) {
    const points=[];
    keys.forEach((k,i)=>{
      if(k[name]==null)return;
      const v=read(k[name]);
      if(!v.length||!v.every(Number.isFinite))throw Error("Invalid flight keyframe");
      points.push({t:k.offset??i/(keys.length-1),v,curve:easing(k.easing)});
    });
    return points;
  }
  const values=s=>(s.replace("translate3d","translate").match(number)||[]).map(Number);
  const scalar=n=>[Number(n)];
  function compile(spec) {
    const {duration,width,height,tile,path,shade,rotation}=spec;
    const motion=property(path,"transform",values);
    const shadow=property(shade,"transform",values);
    const turn=rotation?property(rotation,"transform",s=>[Number(s.match(/rotateX\(([-+.e\d]+)deg\)/i)?.[1])]):[];
    if(!motion.length || !shadow.length || duration<=0 ||
       motion.some(p=>p.v.length!==6) || shadow.some(p=>p.v.length!==4))
      throw Error("Incompatible flight geometry");
    return {duration,width,height,tile,curve:easing(spec.easing),motion,shadow,turn,
      alpha:property(path,"opacity",scalar),darkness:property(shade,"opacity",scalar)};
  }
  function sampleProperty(keys,t,out,names) {
    if(!keys.length)return;
    let i=1;
    while(i<keys.length-1&&keys[i].t<t)i++;
    const a=keys[i-1],b=keys[i]||a;
    const u=a===b?0:a.curve(Math.max(0,Math.min(1,(t-a.t)/(b.t-a.t))));
    for(let k=0;k<names.length;k++)if(names[k])out[names[k]]=a.v[k]+(b.v[k]-a.v[k])*u;
  }
  const positions=["x","y",null,"angle","sx","sy"],shade=["shadeX","shadeY","shadeSX","shadeSY"],
    alpha=["opacity"],turn=["turn"],dark=["shadeOpacity"];
  function sample(spec,ms,out={}) {
    if(!(ms>=0&&ms<spec.duration))return null;
    const t=ms/spec.duration,move=spec.curve(t);
    out.opacity=out.shadeOpacity=1;
    out.turn=0;
    sampleProperty(spec.motion,move,out,positions);
    sampleProperty(spec.alpha,move,out,alpha);
    sampleProperty(spec.turn,t,out,turn);
    sampleProperty(spec.shadow,t,out,shade);
    sampleProperty(spec.darkness,t,out,dark);
    return out;
  }
  return {compile,sample};
})();
