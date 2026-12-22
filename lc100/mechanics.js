// UZJ100, longitudinal 2UZ-FE. Metres, +Z to the front, +X to the driver's left.
// Internal stampings in the base shell originally closed off the empty engine bay.
window.fitEngineBay=function fitEngineBay(id,pos){
  if(id!==58&&id!==291)return;
  for(let i=0;i<pos.count;i++){
    const x=Math.abs(pos.getX(i)),y=pos.getY(i),z=pos.getZ(i);
    if(x>.779||y<.865||y>1.18||z<1.17||z>2.025)continue;
    if(x<.42&&z<1.39){pos.setZ(i,1.119);pos.setY(i,Math.min(y,.962))}
    else pos.setY(i,.833+(y-1)*.12);
  }
};
window.makeMechanics=function makeMechanics(THREE,add){
  'use strict';
  const T=THREE,V=(...a)=>new T.Vector3(...a),Y=V(0,1,0),pi=Math.PI,tau=pi*2,S=[-1,1],parts={};
  const paint=(color,metalness,roughness)=>new T.MeshStandardMaterial({color,metalness,roughness});
  const iron=paint(0x474e54,.64,.56),cast=paint(0x92979b,.60,.48),dark=paint(0x22282e,.38,.48),
    frame=paint(0x343b42,.58,.41),steel=paint(0xb7c0c6,.82,.29),bright=paint(0xe4e8ec,.84,.21),
    alu=paint(0xd0d1d1,.56,.34),black=paint(0x191d21,.04,.57),rubber=paint(0x111417,.02,.78),
    hose=paint(0x2d3135,.08,.54),bronze=paint(0x8c7965,.74,.43),heat=paint(0xc0ad95,.74,.37),
    red=paint(0xc52f20,.07,.39),yellow=paint(0xffbb27,.09,.38),white=paint(0xe7e6d9,.08,.49);
  let g;
  function group(id){g=parts[id]=new Map()}
  function put(geo,mat,xyz,rot,sca){
    if(!g.has(mat))g.set(mat,[]);
    if(sca)geo.scale(...sca);
    if(rot)geo.applyQuaternion(rot.isQuaternion?rot:new T.Quaternion().setFromEuler(new T.Euler(...rot)));
    if(xyz)geo.translate(...xyz);
    g.get(mat).push(geo);
  }
  // Bake all component transforms and merge by material. Every group retains
  // an identity transform and a separate hierarchy for raycasting and removal.
  function finish(){
    for(const [id,buckets] of Object.entries(parts)){
      const root=new T.Group();root.name=id;
      for(const [mat,geos] of buckets){
        let nv=0,ni=0;
        for(const geo of geos){nv+=geo.attributes.position.count;ni+=geo.index?geo.index.count:geo.attributes.position.count}
        const geo=new T.BufferGeometry(),idx=nv>65535?new Uint32Array(ni):new Uint16Array(ni);
        const xyz=new Float32Array(3*nv),nrm=new Float32Array(3*nv),uv=new Float32Array(2*nv);
        let vi=0,ii=0;
        for(const src of geos){
          const a=src.attributes;
          xyz.set(a.position.array,3*vi);nrm.set(a.normal.array,3*vi);
          if(a.uv)uv.set(a.uv.array,2*vi);
          if(src.index){const ix=src.index.array;for(let j=0;j<ix.length;j++)idx[ii++]=vi+ix[j]}
          else for(let j=0;j<a.position.count;j++)idx[ii++]=vi+j;
          vi+=a.position.count;src.dispose();
        }
        geo.setAttribute('position',new T.BufferAttribute(xyz,3));
        geo.setAttribute('normal',new T.BufferAttribute(nrm,3));
        geo.setAttribute('uv',new T.BufferAttribute(uv,2));
        geo.setIndex(new T.BufferAttribute(idx,1));
        if(id==='radiator')geo.scale(.96,.972,.86).translate(0,0,.209);
        if(id==='battery')geo.scale(.96,.786,.976).translate(-.015,.221,.039);
        if(id==='gearbox')geo.scale(.93,.88,1).rotateX(-.082).translate(0,-.045,.04);
        if(id==='transfer')geo.translate(0,-.079,0);
        if(id==='tank')geo.translate(0,-.055,0);
        geo.translate(-.009,0,.156);
        const mesh=new T.Mesh(geo,mat);mesh.castShadow=mesh.receiveShadow=true;root.add(mesh);
      }
      add(id,root);
    }
  }
  function box(mat,p,dim,r=0,rot){
    if(!r)return put(new T.BoxGeometry(...dim),mat,p,rot);
    const geo=new T.BoxGeometry(2,2,2,3,3,3);
    r=Math.min(r,Math.min(...dim)*.49);
    const h=dim.map(d=>d*.5-r),pos=geo.attributes.position,n=geo.attributes.normal;
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      const a=Math.abs(x)>.9?x:0,b=Math.abs(y)>.9?y:0,c=Math.abs(z)>.9?z:0,d=1/Math.hypot(a,b,c);
      pos.setXYZ(i,Math.sign(x)*h[0]+a*d*r,Math.sign(y)*h[1]+b*d*r,Math.sign(z)*h[2]+c*d*r);
      n.setXYZ(i,a*d,b*d,c*d);
    }
    put(geo,mat,p,rot);
  }
  function rod(mat,a,b,r,r2=r,n=16){
    const s=V(...a),e=V(...b),dir=e.clone().sub(s),len=dir.length();
    put(new T.CylinderGeometry(r2,r,len,n),mat,s.lerp(e,.5).toArray(),new T.Quaternion().setFromUnitVectors(Y,dir.normalize()));
  }
  function cyl(mat,p,r,len,ax=1,n=20,r2=r){
    const a=p.slice(),b=p.slice();a[ax]-=len/2;b[ax]+=len/2;rod(mat,a,b,r,r2,n)
  }
  const ring=(m,p,r,t,ax=1,n=28,s)=>put(new T.TorusGeometry(r,t,6,n),m,p,ax===1?[-pi/2,0,0]:ax===0?[0,pi/2,0]:null,s);
  const oval=(m,p,s)=>put(new T.SphereGeometry(1,20,12),m,p,null,s);
  function pipe(m,r,points,steps=points.length*3,n=8){
    put(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(a=>V(...a))),steps,r,n,false),m);
  }
  function label(p,w,d,draw){
    if(typeof document==='undefined')return;
    const cvs=document.createElement('canvas');
    cvs.width=512;cvs.height=Math.max(64,Math.round(cvs.width*d/w));
    const ctx=cvs.getContext('2d');if(!ctx)return;
    draw(ctx,cvs.width,cvs.height);
    const map=new T.CanvasTexture(cvs);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
    put(new T.PlaneGeometry(w,d),new T.MeshStandardMaterial({map,alphaTest:.3,roughness:.48,metalness:.18}),p,[-pi/2,0,0]);
  }
  group('frame');
  const rail=[[-2.29,.555,.516],[-1.85,.56,.516],[-1.58,.672,.483],[-1.26,.672,.475],
    [-.86,.47,.525],[.68,.47,.525],[1.11,.584,.45],[1.78,.584,.45],[2.05,.574,.492],[2.156,.574,.492]];
  for(const s of S){
    for(let i=1;i<rail.length;i++){
      const [z,y,x]=rail[i-1],[Z,H,X]=rail[i],len=Math.hypot(z-Z,H-y,X-x);
      const rot=[-Math.asin((H-y)/len),Math.atan2(s*(X-x),Z-z),0,'YXZ'];
      box(frame,[s*(x+X)/2,(y+H)/2,(z+Z)/2],[.087,.142,len+.023],.007,rot);
      box(iron,[s*(x+X)/2,(y+H)/2-.068,(z+Z)/2],[.094,.012,len+.023],0,rot);
    }
    for(const [z,y,x] of [[-2.04,.56,.516],[-1.015,.523,.48],[-.48,.47,.525],[.56,.47,.525],[.99,.556,.48],[2.08,.574,.492]]){
      box(frame,[s*(x+.085),y,z],[.175,.105,.114],.014);
      cyl(rubber,[s*(x+.128),y+.066,z],.05,.031);
      cyl(steel,[s*(x+.128),y+.085,z],.041,.007);
      cyl(iron,[s*(x+.128),y+.097,z],.017,.02,1,6);
      for(const q of S)cyl(dark,[s*(x+.045),y,z+q*.087],.019,.005,0,14);
    }
    pipe(steel,.006,rail.map(([z,y,x])=>[s*(x-.051),y+.033,z]));
    pipe(dark,.009,rail.map(([z,y,x])=>[s*(x-.055),y+.006,z]));
    ring(iron,[s*.44,.448,2.105],.043,.014,0,18,[1.34,.9,1]);
  }
  for(const [z,y,w] of [[-2.255,.554,1.19],[-1.82,.592,.998],[-1.215,.66,.934],[-.68,.536,1.03],[.3,.413,1.04],[1.154,.493,.93],[1.736,.51,.91],[2.128,.58,1.15]]){
    box(frame,[0,y,z],[w,.105,.089],.008);
    for(const s of S)for(const d of S)cyl(steel,[s*(w*.5-.077),y+.056,z+.022*d],.012,.01,1,6);
  }
  box(iron,[0,.36,1.904],[.746,.035,.61],.012,[-.39,0,0]);
  for(let i=-3;i<=3;i++)box(dark,[i*.081,.335,1.899],[.022,.025,.365],0,[-.39,0,0]);

  group('frontAxle');
  oval(iron,[-.142,.403,1.425],[.153,.143,.151]);
  cyl(cast,[-.142,.403,1.326],.123,.062,2,28);
  cyl(iron,[-.142,.403,1.258],.064,.092,2,22,.114);
  cyl(steel,[-.142,.403,1.198],.059,.029,2);
  for(let i=0;i<10;i++)cyl(steel,[-.142+.105*Math.cos(tau*i/10),.403+.105*Math.sin(tau*i/10),1.29],.011,.016,2,6);
  cyl(iron,[0,.416,1.425],.06,.813,0);
  cyl(cast,[.007,.446,1.223],.041,.765,0);
  rod(iron,[.232,.451,1.22],[.42,.797,.801],.019);
  for(const s of S){
    cyl(steel,[s*.55,.402,1.425],.025,.365,0);
    cyl(iron,[s*.393,.416,1.425],.066,.062,0);
    for(let i=0;i<5;i++){
      cyl(rubber,[s*(.431+i*.019),.41,1.425],.062-.005*i,.02,0,14,.05-.005*i);
      cyl(rubber,[s*(.698-i*.014),.397,1.425],.066-.006*i,.016,0,14,.055-.006*i);
      cyl(black,[s*(.393+i*.024),.446,1.223],.036,.022,0,12,.028);
    }
    rod(steel,[s*.49,.446,1.223],[s*.715,.405,1.293],.016);
    box(iron,[s*.717,.42,1.418],[.054,.256,.11],.026);
    cyl(frame,[s*.729,.395,1.425],.083,.062,0);
  }
  group('rearAxle');
  cyl(frame,[0,.395,-1.425],.058,1.434,0,24);
  oval(frame,[-.122,.395,-1.425],[.183,.173,.178]);
  cyl(iron,[-.122,.395,-1.342],.16,.045,2,28);
  cyl(frame,[-.122,.395,-1.267],.152,.135,2,24,.062);
  cyl(steel,[-.122,.395,-1.192],.065,.038,2,18);
  for(let i=0;i<12;i++)cyl(steel,[-.122+.141*Math.cos(tau*i/12),.395+.141*Math.sin(tau*i/12),-1.312],.009,.018,2,6);
  cyl(iron,[-.122,.401,-1.605],.021,.02,2,6);
  for(const s of S){
    cyl(iron,[s*.685,.395,-1.425],.083,.097,0);
    cyl(dark,[s*.473,.443,-1.425],.093,.031);
    box(frame,[s*.556,.341,-1.425],[.085,.134,.132],.012);
    pipe(steel,.005,[[0,.481,-1.366],[s*.251,.449,-1.404],[s*.62,.449,-1.41],[s*.71,.433,-1.44]]);
  }
  group('brakes');
  for(const side of S)for(const axle of S){
    const x=side*.755,y=.395,z=axle*1.425,R=axle>0?.155:.151;
    cyl(dark,[x,y,z],R-.006,.025,0,40);
    for(const q of S)cyl(steel,[x+side*.014*q,y,z],R,.009,0,48);
    cyl(cast,[x+side*.021,y,z],.087,.041,0,32);
    cyl(iron,[x+side*.048,y,z],.052,.036,0,24);
    for(let i=0;i<5;i++)cyl(steel,[x+side*.053,y+.069*Math.sin(tau*i/5),z+.069*Math.cos(tau*i/5)],.007,.048,0,10);
    for(const r of [.105,.147])ring(cast,[x+side*.019,y,z],r,.0015,0,36);
    const cz=z-axle*.123;
    box(iron,[x-.008*side,y+.016,cz],[.115,.174,.075],.024,[axle*.13,0,0]);
    box(cast,[x+.029*side,y+.018,cz],[.043,.139,.061],.014,[axle*.13,0,0]);
    for(const q of S){
      cyl(cast,[x-.052*side,y+.018+q*.042,cz],.031,.049,0);
      cyl(steel,[x+.046*side,y+.018+q*.052,cz],.011,.018,0,6);
    }
    pipe(black,.008,[[x-side*.04,y+.089,cz],[x-side*.075,y+.155,cz],[x-side*.128,y+.159,z],[x-side*.169,y+.099,z]]);
  }
  group('suspensionF');
  for(const s of S){
    for(const q of S){
      rod(frame,[s*.311,.331,1.425+.235*q],[s*.705,.315,1.425],.063,.037,10);
      rod(iron,[s*.443,.59,1.425+.177*q],[s*.706,.55,1.425],.028);
      cyl(iron,[s*.311,.331,1.425+.235*q],.055,.133,2);
      cyl(steel,[s*.311,.331,1.425+.302*q],.021,.016,2,6);
    }
    cyl(frame,[s*.332,.37,.584],.017,1.45,2);
    cyl(iron,[s*.332,.37,-.128],.038,.14,2);
    box(dark,[s*.412,.416,-.146],[.172,.092,.073],.013);
    rod(iron,[s*.604,.35,1.466],[s*.538,.63,1.466],.039);
    rod(bright,[s*.538,.63,1.466],[s*.51,.75,1.466],.016);
    cyl(frame,[s*.502,.729,1.466],.069,.064);
    cyl(steel,[s*.502,.765,1.466],.021,.018,1,6);
    rod(iron,[s*.629,.347,1.492],[s*.629,.491,1.6],.013);
  }
  pipe(frame,.02,[[-.629,.491,1.6],[-.592,.485,1.718],[-.477,.457,1.8],[-.306,.401,1.82],[.307,.401,1.82],[.477,.457,1.8],[.592,.485,1.718],[.629,.491,1.6]]);
  group('suspensionR');
  for(const s of S){
    const helix=[];for(let i=0;i<=80;i++)helix.push([s*.473+Math.sin(tau*5*i/80)*.074,.461+.143*i/80,-1.425+Math.cos(tau*5*i/80)*.074]);
    pipe(iron,.011,helix,82,7);
    cyl(rubber,[s*.473,.607,-1.425],.092,.024);
    rod(iron,[s*.592,.342,-1.463],[s*.564,.542,-1.614],.036);
    rod(bright,[s*.564,.542,-1.614],[s*.548,.655,-1.697],.014);
    rod(frame,[s*.558,.322,-1.425],[s*.541,.408,-.71],.032);
    rod(frame,[s*.346,.481,-1.437],[s*.434,.522,-.967],.026);
    for(const [x,y,z] of [[.558,.322,-1.425],[.541,.408,-.71],[.346,.481,-1.437],[.434,.522,-.967]]){
      cyl(iron,[s*x,y,z],.046,.094,0);cyl(steel,[s*x,y,z],.017,.106,0,6);
    }
  }
  rod(frame,[-.538,.458,-1.529],[.521,.579,-1.59],.022);
  pipe(frame,.017,[[-.56,.394,-1.35],[-.524,.413,-1.23],[-.41,.379,-1.16],[-.303,.337,-1.161],[.303,.337,-1.161],[.41,.379,-1.16],[.524,.413,-1.23],[.56,.394,-1.35]]);

  group('gearbox');
  rod(cast,[0,.472,.109],[0,.591,.992],.124,.175,30);
  rod(cast,[0,.555,.724],[0,.62,1.015],.153,.222,32);
  cyl(alu,[0,.616,1.005],.229,.028,2,36);
  for(let i=0;i<14;i++)cyl(steel,[.213*Math.cos(tau*i/14),.616+.213*Math.sin(tau*i/14),.983],.011,.023,2,6);
  for(let i=0;i<10;i++){
    const z=.166+.054*i;
    cyl(alu,[0,.456+.135*z,z],.132+.062*(z-.11),.014,2,26);
  }
  for(const s of S){
    for(let i=0;i<4;i++){
      const a=i*.45-.58;
      rod(cast,[s*.148*Math.cos(a),.548+.148*Math.sin(a),.71],[s*.218*Math.cos(a),.616+.217*Math.sin(a),.995],.012);
    }
    pipe(heat,.007,[[s*.113,.413,.225],[s*.158,.435,.242],[s*.166,.46,.701],[s*.241,.516,.98],[s*.232,.542,1.232]]);
    for(let i=0;i<6;i++)cyl(steel,[s*.126,.32,.282+.072*i],.008,.019,1,6);
  }
  box(iron,[0,.358,.472],[.275,.076,.443],.02);
  box(dark,[0,.327,.472],[.235,.046,.414],.019);
  cyl(steel,[.064,.302,.61],.011,.012,1,6);
  group('transfer');
  cyl(cast,[0,.469,.074],.128,.162,2,28);
  box(cast,[-.069,.455,-.048],[.37,.265,.255],.065);
  cyl(alu,[-.132,.444,-.123],.113,.159,2,28,.141);
  cyl(iron,[-.132,.444,-.22],.067,.066,2);
  cyl(steel,[-.132,.444,-.256],.06,.017,2,20);
  cyl(cast,[-.208,.448,.05],.073,.153,2);
  cyl(iron,[-.208,.448,.133],.058,.031,2);
  for(let i=0;i<9;i++)cyl(steel,[-.132+.094*Math.cos(tau*i/9),.444+.094*Math.sin(tau*i/9),-.21],.009,.019,2,6);
  for(let i=0;i<5;i++)box(alu,[-.07,.445,-.138+.044*i],[.376,.267,.015],.006);
  cyl(dark,[.119,.528,-.073],.04,.162,2,16);
  pipe(black,.009,[[.114,.516,-.133],[.141,.522,-.193],[.177,.504,-.14],[.174,.466,.083]]);
  group('driveshaft');
  function shaft(a,b){
    const A=V(...a),B=V(...b),pt=t=>A.clone().lerp(B,t).toArray();
    rod(iron,pt(.042),pt(.956),.035);
    rod(dark,pt(.134),pt(.311),.042);
    for(const t of [.032,.967]){
      rod(steel,pt(t-.012),pt(t+.012),.049,.049,12);
      cyl(cast,pt(t),.017,.107,0,12);cyl(cast,pt(t),.017,.107,1,12);
      for(let i=0;i<4;i++){
        const [x,y,z]=pt(t<.5?.012:.985),a=i*pi/2+pi/4;
        cyl(steel,[x+.041*Math.cos(a),y+.041*Math.sin(a),z],.008,.035,2,6);
      }
    }
  }
  shaft([-.132,.365,-.26],[-.122,.395,-1.176]);
  shaft([-.208,.369,.148],[-.142,.403,1.189]);
  group('tank');
  box(dark,[.251,.441,-.593],[.409,.255,1.016],.073);
  box(frame,[.251,.435,-.594],[.426,.037,1.025],.016);
  box(iron,[.251,.321,-.585],[.401,.048,.946],.02);
  for(let i=0;i<5;i++)box(frame,[.104+.073*i,.296,-.597],[.038,.017,.683],.007);
  for(const z of [-.284,-.886]){
    box(iron,[.251,.292,z],[.439,.017,.055],.007);
    for(const s of S){
      box(iron,[.251+s*.212,.408,z],[.013,.228,.055]);
      cyl(steel,[.251+s*.21,.289,z],.01,.021,1,6);
    }
  }
  cyl(cast,[.272,.569,-.596],.084,.014);
  pipe(black,.029,[[.369,.523,-.968],[.405,.57,-1.039],[.583,.697,-1.252],[.599,.77,-1.532],[.62,.832,-1.76],[.791,.919,-1.927]]);
  pipe(iron,.006,[[.271,.584,-.591],[.329,.584,-.544],[.339,.562,-.286],[.297,.525,.05],[.308,.526,.871]]);
  pipe(black,.007,[[.228,.584,-.59],[.226,.587,-.458],[.34,.565,-.38],[.374,.478,-.089]]);
  group('exhaust');
  for(const s of S){
    for(let i=0;i<4;i++){
      const z=1.145+i*.133;
      pipe(bronze,.023,[[s*.31,.817,z],[s*.368,.779,z],[s*(.366-i*.018),.688,z-.062],[s*.316,.607,1.112],[s*.29,.566,.945]]);
    }
    pipe(heat,.032,[[s*.29,.566,.946],[s*.285,.49,.87],[s*.274,.432,.781]]);
    cyl(bronze,[s*.274,.432,.755],.065,.056,2,16,.033);
    cyl(heat,[s*.274,.432,.647],.064,.17,2,20);
    cyl(bronze,[s*.274,.432,.541],.032,.048,2,16,.065);
    for(const z of [.575,.714])ring(steel,[s*.274,.432,z],.065,.005,2);
  }
  pipe(heat,.034,[[.274,.432,.523],[.258,.371,.4],[.213,.298,.257],[-.121,.295,.176],[-.282,.308,.038],[-.323,.369,-.12]]);
  pipe(heat,.034,[[-.274,.432,.523],[-.287,.391,.321],[-.323,.365,.155],[-.338,.387,-.18]]);
  const can=(x,y,z,l,r)=>{
    put(new T.CylinderGeometry(r,r,l,26),heat,[x,y,z],[pi/2,0,0],[1.27,1,.87]);
    for(const s of S)ring(bronze,[x,y,z+s*(l/2-.009)],r,.007,2,26,[1.27,.87,1]);
    box(bronze,[x,y+r*.87,z],[.023,.008,l]);
  };
  can(-.343,.406,-.518,.703,.102);
  pipe(heat,.034,[[-.327,.406,-.839],[-.32,.414,-1.002],[-.324,.544,-1.209],[-.354,.582,-1.437],[-.395,.537,-1.599],[-.509,.395,-1.776],[-.552,.373,-1.895]]);
  can(-.562,.372,-2.016,.299,.061);
  pipe(heat,.035,[[-.562,.371,-2.132],[-.579,.363,-2.221],[-.631,.343,-2.297],[-.641,.331,-2.402]]);
  cyl(dark,[-.641,.331,-2.403],.031,.003,2);
  ring(steel,[-.641,.331,-2.404],.034,.003,2);
  group('spare');
  {
    const p=[0,.408,-1.954];
    const profile=[[.198,.113],[.22,.128],[.277,.134],[.343,.131],[.375,.117],[.386,.09],[.386,-.09],[.375,-.117],[.343,-.131],[.277,-.134],[.22,-.128],[.198,-.113],[.198,.113]];
    put(new T.LatheGeometry(profile.reverse().map(a=>new T.Vector2(...a)),64),black,p);
    for(let i=0;i<56;i++)for(const s of S){
      const b=tau*(i+.5)/56+s*.011;
      box(rubber,[.386*Math.sin(b),p[1]+s*.054,p[2]+.386*Math.cos(b)],[.034,.099,.016],0,[0,b,.16*s,'YXZ']);
    }
    cyl(iron,p,.211,.218,1,48);
    cyl(dark,[0,.298,p[2]],.188,.013,1,40);
    cyl(steel,[0,.291,p[2]],.073,.038);
    for(const r of [.225,.234,.323,.34])ring(hose,[0,.279,p[2]],r,.003,1,52);
    for(const s of S)ring(cast,[0,p[1]+s*.11,p[2]],.211,.008,1,44);
    for(let i=0;i<5;i++){
      const a=tau*i/5;
      box(cast,[.134*Math.sin(a),.29,p[2]+.134*Math.cos(a)],[.069,.034,.14],.012,[0,a,0]);
      cyl(dark,[.055*Math.sin(a),.269,p[2]+.055*Math.cos(a)],.011,.01,1,12);
    }
    cyl(iron,[0,.265,p[2]],.038,.027);
    box(frame,[0,.259,p[2]],[.142,.026,.037],.009);
  }

  group('engine');
  box(iron,[0,.671,1.368],[.432,.328,.673],.045);
  box(cast,[0,.523,1.372],[.385,.062,.64],.025);
  box(dark,[0,.492,1.202],[.337,.103,.293],.029);
  cyl(steel,[.082,.441,1.144],.016,.016,1,6);
  cyl(cast,[0,.658,1.069],.213,.081,2,28);
  cyl(alu,[0,.697,1.697],.141,.053,2,28);
  for(const s of S){
    const r=[0,0,-s*.737];
    box(iron,[s*.173,.782,1.363],[.279,.316,.571],.033,r);
    box(cast,[s*.241,.865,1.363],[.289,.169,.619],.026,r);
    box(alu,[s*.271,.904,1.363],[.267,.101,.618],.031,r);
    box(black,[s*.275,.932,1.363],[.18,.084,.576],.022,r);
    box(iron,[s*.167,.902,1.686],[.252,.267,.119],.059,r);
    cyl(dark,[s*.198,.923,1.74],.117,.067,2,30);
    ring(iron,[s*.198,.923,1.771],.088,.009,2,24);
    for(let i=0;i<4;i++){
      const z=1.146+i*.134;
      box(hose,[s*.299,.962,z],[.089,.046,.078],.01,r);
      box(iron,[s*.337,.944,z],[.051,.045,.045],.007,r);
      cyl(steel,[s*.35,.921,z+.046],.009,.015,1,6);
      pipe(black,.008,[[s*.34,.947,z],[s*.386,.945,z],[s*.392,.913,z-.041],[s*.391,.912,z-.122]]);
      pipe(cast,.031,[[s*.193,.971,z],[s*.146,1.011,z],[s*.114,1.053,z],[s*.04,1.056,z]]);
      rod(cast,[s*.143,.645,z],[s*.298,.743,z],.05);
    }
    for(let i=0;i<8;i++)cyl(steel,[s*.186,.518,1.098+i*.077],.008,.022,1,6);
    for(let i=0;i<3;i++){
      const xx=.377+i*.014;
      pipe(i===1?black:hose,.009,[[s*xx,.874,1.056],[s*xx,.933,1.157],[s*xx,.939,1.587],[s*(xx-.048),.853,1.685],[s*(xx-.134),.796,1.75]]);
    }
    box(cast,[s*.317,.636,1.344],[.243,.07,.159],.018,[0,0,-s*.19]);
    cyl(rubber,[s*.395,.594,1.344],.059,.063);
    for(const q of S)cyl(steel,[s*.4,.66,1.344+q*.044],.013,.018,1,6);
  }
  for(const [x,y,r] of [[0,.669,.101],[-.261,.718,.066],[.263,.72,.066],[.047,.909,.063],[-.098,.829,.039],[.16,.82,.039]]){
    cyl(iron,[x,y,1.765],r,.132,2,24);
    cyl(black,[x,y,1.814],r+.003,.042,2,24);
    cyl(steel,[x,y,1.839],r*.79,.01,2,24);
    cyl(frame,[x,y,1.846],r*.55,.008,2,20);
    cyl(steel,[x,y,1.856],r*.23,.021,2,6);
  }
  for(const s of S){
    rod(black,[s*.282,.657,1.808],[s*.024,.567,1.808],.012);
    rod(black,[s*.322,.73,1.808],[.047+s*.055,.945,1.808],.012);
  }
  cyl(cast,[-.264,.72,1.671],.092,.123,2,24);
  for(let i=0;i<14;i++){
    const a=tau*i/14;
    box(alu,[-.264+.091*Math.sin(a),.72+.091*Math.cos(a),1.676],[.017,.02,.127],0,[0,0,-a]);
  }
  box(black,[0,1.04,1.35],[.521,.115,.61],.049);
  box(alu,[0,1.105,1.335],[.507,.093,.556],.043);
  for(const s of S){
    box(cast,[s*.228,1.106,1.351],[.111,.079,.563],.032,[0,0,-s*.48]);
    box(black,[s*.206,1.143,1.329],[.065,.024,.386],.012);
    for(let j=0;j<7;j++)box(iron,[s*.206,1.156,1.18+.049*j],[.054,.006,.009],.002);
    for(const z of [1.113,1.563]){
      cyl(iron,[s*.181,1.15,z],.016,.006);
      cyl(bright,[s*.181,1.155,z],.009,.006,1,6);
    }
    box(black,[s*.268,1.022,1.391],[.09,.092,.464],.022,[0,0,-s*.273]);
    for(let j=0;j<5;j++)box(hose,[s*.268,1.065,1.281+.056*j],[.074,.008,.014],0,[0,0,-s*.273]);
  }
  box(iron,[0,1.152,1.325],[.297,.012,.232],.006);
  box(black,[0,1.16,1.325],[.279,.009,.214],.004);
  label([0,1.165,1.313],.255,.122,(c,w,h)=>{
    c.textAlign='center';c.textBaseline='middle';
    c.fillStyle='#eee';c.font='italic 900 147px Arial';c.fillText('V8',w/2,h*.33);
    c.fillStyle='#d3d8dc';c.font='italic 700 76px Arial';c.fillText('4.7 L',w/2,h*.82);
  });
  ring(bright,[0,1.154,1.508],.044,.0038,1,38,[1.55,1,1]);
  ring(bright,[0,1.156,1.492],.023,.0036,1,32,[2.12,.69,1]);
  ring(bright,[0,1.157,1.509],.035,.004,1,32,[.36,1.16,1]);
  for(let i=0;i<8;i++)box(iron,[-.147+.042*i,1.093,1.655],[.012,.025,.129],.005);
  box(black,[0,1.039,1.692],[.395,.085,.168],.026);
  label([0,1.084,1.725],.187,.049,(c,w,h)=>{
    c.font='italic 800 92px Arial';c.textAlign='center';c.textBaseline='middle';
    c.fillStyle='#e2e4e6';c.fillText('32 VALVE',w/2,h*.5);
  });
  cyl(iron,[.295,1.068,1.537],.041,.033);
  cyl(black,[.295,1.091,1.537],.046,.028,1,14);
  box(hose,[.295,1.109,1.537],[.063,.014,.017],.005);
  pipe(steel,.006,[[.274,.606,1.585],[.342,.747,1.617],[.361,.911,1.64],[.372,.988,1.665]]);
  ring(yellow,[.372,1.009,1.665],.02,.006,2,16);
  for(let i=0;i<4;i++){
    const y=.869+i*.026;
    pipe(i===1?steel:hose,.009,[[.336,y,1.194],[.429,y+.023,1.193],[.454,y+.026,1.115],[.464,y+.026,1.011],[.331,y+.05,.967],[.237,y+.045,.936]]);
  }
  pipe(black,.022,[[-.348,.942,1.169],[-.398,1.009,1.088],[-.272,1.07,.983],[-.081,1.095,.967],[.273,1.07,.974],[.424,1.022,1.051]]);
  pipe(hose,.012,[[-.312,1.047,1.368],[-.349,1.053,1.397],[-.379,1.043,1.589],[-.262,.998,1.696]]);
  group('radiator');
  box(dark,[0,.81,2.054],[.942,.477,.071],.017);
  box(iron,[0,.813,2.093],[.865,.414,.021]);
  for(let j=0;j<34;j++)box(cast,[0,.617+j*.0118,2.106],[.851,.003,.006]);
  for(let i=0;i<15;i++)box(frame,[-.42+.06*i,.817,2.109],[.004,.405,.005]);
  for(const s of S){
    box(black,[s*.457,.809,2.047],[.076,.496,.102],.019);
    box(iron,[s*.445,1.037,2.053],[.147,.025,.088],.008);
    cyl(steel,[s*.47,1.057,2.055],.016,.018,1,6);
    box(frame,[s*.422,.586,2.051],[.124,.043,.125],.009);
  }
  box(hose,[0,1.047,2.051],[.858,.028,.098],.012);
  for(let j=0;j<10;j++)box(iron,[-.35+.073*j,1.062,2.045],[.017,.009,.065],.003);
  ring(black,[0,.805,1.989],.227,.019,2,44);
  cyl(iron,[0,.805,1.952],.058,.175,2,16);
  for(let j=0;j<9;j++){
    const a=tau*j/9;
    box(white,[.119*Math.cos(a),.805+.119*Math.sin(a),1.967],[.162,.063,.015],.007,[.42,0,a,'ZXY']);
  }
  cyl(alu,[0,.805,1.936],.063,.024,2,24);
  for(let j=0;j<6;j++)cyl(iron,[.044*Math.cos(tau*j/6),.805+.044*Math.sin(tau*j/6),1.922],.006,.01,2,6);
  pipe(black,.034,[[.198,.958,1.734],[.258,.973,1.832],[.336,.991,1.884],[.342,.99,2.05]]);
  pipe(black,.029,[[-.193,.68,1.766],[-.312,.607,1.826],[-.369,.637,1.901],[-.369,.647,2.056]]);
  cyl(steel,[.341,.99,1.98],.037,.018,2);
  cyl(bright,[.267,1.07,2.045],.038,.021);
  cyl(yellow,[.267,1.082,2.045],.029,.006);
  box(white,[-.43,.889,1.899],[.159,.216,.127],.033);
  box(white,[-.43,.913,1.899],[.168,.017,.131],.005);
  cyl(bright,[-.447,1.005,1.914],.034,.036);
  cyl(black,[-.447,1.026,1.914],.04,.02,1,16);
  pipe(hose,.009,[[-.412,1.001,1.92],[-.361,1.034,1.993],[-.149,1.055,1.99],[.184,1.055,1.991],[.265,1.055,2.032]]);
  label([-.12,1.068,2.053],.148,.044,(c,w,h)=>{
    c.fillStyle='#eeb329';c.fillRect(0,0,w,h);c.fillStyle='#222';c.textAlign='center';
    c.font='bold 54px Arial';c.fillText('CAUTION',w/2,h*.47);
    c.font='bold 37px Arial';c.fillText('FAN / KEEP CLEAR',w/2,h*.84);
  });
  group('airbox');
  box(black,[-.542,.917,1.421],[.298,.26,.409],.049);
  box(iron,[-.542,.982,1.421],[.308,.028,.424],.011);
  box(black,[-.542,1.034,1.421],[.289,.099,.399],.036);
  for(let i=0;i<8;i++)box(hose,[-.645+.028*i,1.086,1.427],[.009,.008,.256],.004);
  for(const s of S)for(const q of S){
    box(steel,[-.542+s*.147,.991,1.421+q*.134],[.019,.051,.035],.007);
    box(iron,[-.542+s*.152,1.004,1.421+q*.134],[.018,.021,.027],.007);
  }
  box(dark,[-.595,.938,1.771],[.17,.145,.385],.033);
  box(black,[-.597,.937,1.947],[.206,.167,.085],.021);
  box(rubber,[-.597,.938,1.99],[.178,.122,.01],.004);
  pipe(black,.064,[[-.499,.997,1.567],[-.482,.996,1.702],[-.385,.996,1.774],[-.135,.992,1.791],[-.048,.99,1.758],[0,.987,1.67]],28,18);
  for(let i=0;i<9;i++)ring(hose,[-.383+i*.024,.996,1.777+i*.0012],.064,.006,0,20);
  for(const x of [-.396,-.162])cyl(steel,[x,.996,1.784],.068,.011,0,24);
  cyl(cast,[0,.991,1.728],.075,.061,2,20);
  box(hose,[-.48,1.056,1.687],[.081,.029,.064],.011);
  pipe(black,.009,[[-.48,1.055,1.687],[-.556,1.075,1.69],[-.679,1.014,1.635],[-.677,1.031,1.212],[-.55,1.041,.979],[-.54,.9,.946]]);
  label([-.556,1.092,1.371],.151,.048,(c,w,h)=>{
    c.fillStyle='#ccc';c.fillRect(0,0,w,h);c.fillStyle='#15171a';
    for(let i=0;i<66;i++)c.fillRect(24+7*i,17,1+(i*i%5),.44*h);
    c.textAlign='center';c.font='bold 39px monospace';c.fillText('2UZ-FE / AIR',w/2,h*.88);
  });
  group('battery');
  box(dark,[.556,.718,1.807],[.319,.046,.428],.012);
  box(black,[.556,.872,1.806],[.278,.273,.377],.019);
  box(hose,[.556,1.007,1.806],[.291,.042,.394],.011);
  box(black,[.556,1.029,1.806],[.274,.019,.376],.006);
  for(const s of S){
    const z=1.806+.143*s;
    cyl(steel,[.472,1.045,z],.019,.033);
    ring(cast,[.472,1.054,z],.018,.006);
    box(cast,[.452,1.056,z],[.066,.015,.022],.005);
    cyl(steel,[.432,1.067,z],.009,.019,1,6);
    for(let i=0;i<3;i++)cyl(black,[.655,1.04,1.806+s*(.036+i*.052)],.017,.012,1,10);
    cyl(steel,[.556+s*.151,.903,1.806],.006,.309);
    cyl(steel,[.556+s*.151,1.067,1.806],.012,.025,1,6);
  }
  box(frame,[.556,1.051,1.806],[.331,.017,.041],.007);
  box(red,[.47,1.06,1.663],[.091,.055,.075],.012);
  for(const a of [0,pi/2])box(white,[.47,1.089,1.663],[.038,.003,.009],0,[0,a,0]);
  pipe(black,.014,[[.436,1.052,1.949],[.381,1.032,1.943],[.367,.945,1.923],[.368,.776,1.852],[.441,.667,1.759]]);
  pipe(black,.017,[[.438,1.054,1.667],[.381,1.026,1.641],[.361,.847,1.626],[.345,.731,1.553]]);
  label([.554,1.04,1.733],.141,.074,(c,w,h)=>{
    c.fillStyle='#ebede9';c.fillRect(0,0,w,h);
    c.fillStyle='#125593';c.fillRect(0,0,w,h*.53);
    c.fillStyle='white';c.font='italic 900 106px Arial';c.fillText('12 V',24,111);
    c.fillStyle='#24282b';c.font='bold 39px monospace';c.fillText('STARTER BATTERY',22,h*.73);
    for(let i=0;i<9;i++){c.fillStyle=i%2?'#191c24':'#e5ad33';c.fillRect(27+50*i,h*.8,41,h*.14);}
  });
  box(black,[.569,.941,1.38],[.227,.177,.334],.027);
  box(hose,[.569,1.029,1.38],[.238,.051,.345],.017);
  box(dark,[.569,1.055,1.38],[.196,.006,.287],.002);
  pipe(black,.015,[[.485,1.058,1.667],[.482,1.044,1.608],[.506,.998,1.537]]);
  label([.569,1.059,1.38],.139,.2,(c,w,h)=>{
    c.strokeStyle='#7e868a';c.lineWidth=5;c.fillStyle='#a1a5a7';c.font='bold 44px Arial';
    c.fillText('RELAY & FUSE',40,62);
    for(let i=0;i<4;i++)for(let j=0;j<7;j++){
      c.strokeRect(43+110*i,95+j*88,93,76);
      c.font='bold 26px monospace';c.fillText('F'+(1+i+4*j),62+110*i,142+88*j);
    }
  });
  finish();
};
