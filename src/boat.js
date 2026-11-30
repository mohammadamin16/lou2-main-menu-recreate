import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const zBow = -2.4;
const zStern = 2.1;

// Loft stations for the pressed skiff. The floor rises steeply into the spoon bow.
const stations = [
  // z, half-beam at rail, rail height, keel height
  [-2.40, .012, .697, .604],
  [-2.36, .199, .689, .342],
  [-2.24, .351, .675, .084],
  [-2.04, .488, .651, -.100],
  [-1.72, .617, .615, -.205],
  [-1.29, .726, .579, -.248],
  [-.76, .798, .548, -.273],
  [-.12, .831, .525, -.279],
  [.65, .838, .511, -.270],
  [1.40, .818, .514, -.254],
  [2.10, .784, .532, -.226]
];
const sections = new THREE.CatmullRomCurve3(stations.map(s => V(s[1],s[2],s[0])));
const sectionCount = 82;
const sampled = Array.from({length:sectionCount}, (_,i) => sections.getPoint(i / (sectionCount-1)));

function crossSection(z) {
  let i = 1;
  while (i < sampled.length-1 && sampled[i].z < z) i++;
  const a = sampled[i-1], b = sampled[i];
  const t = THREE.MathUtils.clamp((z-a.z)/(b.z-a.z), 0, 1);
  let k = 1;
  while(k < stations.length-1 && stations[k][0] < z) k++;
  const p = stations[k-1], q = stations[k];
  return {
    beam: THREE.MathUtils.lerp(a.x,b.x,t),
    sheer: THREE.MathUtils.lerp(a.y,b.y,t),
    keel: THREE.MathUtils.lerp(p[3],q[3],THREE.MathUtils.clamp((z-p[0])/(q[0]-p[0]),0,1))
  };
}

// Fraction of full width at a given height. The rapid transitions are the
// formed chines of the aluminum, with a flatter run aft and a V forward.
const flare = [[0,0],[.10,.45],[.21,.69],[.31,.79],[.43,.85],[.62,.916],[.82,.965],[1,1]];
function skin(z, t, side, inset = 0) {
  const s = crossSection(z);
  let i = 1;
  while (i < flare.length-1 && flare[i][0] < t) i++;
  const a = flare[i-1], b=flare[i];
  const f = THREE.MathUtils.lerp(a[1],b[1],(t-a[0])/(b[0]-a[0]));
  const x = Math.max(0,s.beam*f - inset);
  return V(side*x, THREE.MathUtils.lerp(s.keel,s.sheer,t),z);
}

function buildStrip(columns,rows,point,reverse=false,uv=(u,v)=>[u,v]) {
  const positions=[], coords=[], index=[];
  for(let j=0;j<=rows;j++){
    for(let i=0;i<=columns;i++){
      const u=i/columns,v=j/rows,p=point(u,v,i,j);
      positions.push(p.x,p.y,p.z);
      coords.push(...uv(u,v));
      if (i===columns || j===rows) continue;
      const a=j*(columns+1)+i, b=a+1, d=a+columns+1,c=d+1;
      if (reverse) index.push(a,d,b, b,d,c);
      else index.push(a,b,d, b,c,d);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(coords,2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export function createBoat() {
  const group = new THREE.Group();
  group.name='Pressed aluminum skiff';
  const parts = new Map();
  const loader = new THREE.TextureLoader();
  const metal = (color, roughness=.65,metalness=.28) => new THREE.MeshStandardMaterial({color,roughness,metalness,side:THREE.DoubleSide});
  function plate(name, color, roughness, metalness, bump) {
    const map=loader.load(import.meta.env.BASE_URL+'hull-'+name+'.webp');
    map.colorSpace=THREE.SRGBColorSpace;
    map.anisotropy=8;
    const mat=metal(color,roughness,metalness);
    mat.map=map;
    mat.bumpMap=map;
    mat.bumpScale=bump;
    mat.name=name;
    return mat;
  }
  const hull = plate('plating',0xf1f8ff,.51,.32,.004);
  const wornSurface=loader.load(import.meta.env.BASE_URL+'hull-plating-surface.webp');
  wornSurface.anisotropy=8;
  hull.bumpMap=null;
  hull.normalMap=loader.load(import.meta.env.BASE_URL+'hull-plating-normal.webp');
  hull.normalMap.anisotropy=8;
  hull.normalScale.set(.76,.82);
  hull.aoMap=wornSurface;
  hull.roughnessMap=wornSurface;
  hull.metalnessMap=wornSurface;
  hull.roughness=1;
  hull.metalness=.38;
  const inside = plate('lining',0x94a5b3,.72,.16,.004);
  const rail = plate('gunwale',0xadb7be,.59,.45,.003);
  const transom = plate('stern',0xb0b5b3,.69,.22,.009);
  const wetStern=loader.load(import.meta.env.BASE_URL+'hull-stern-surface.webp');
  wetStern.anisotropy=8;
  transom.aoMap=transom.roughnessMap=transom.metalnessMap=wetStern;
  transom.roughness=1;
  transom.metalness=.32;
  const decking = plate('deck',0x78848c,.80,.13,.005);
  const recess = metal(0x202b30,.84,.10);
  const dull = metal(0x697777,.57,.53);
  const pewter = metal(0x889497,.44,.62);
  const dark = metal(0x303b3d,.64,.42);
  const rubber = metal(0x212b2b,.92,.03);
  const rope = metal(0x3e4039,.94,.045);
  const ropeTwine = metal(0x6e6f5e,.96,.01);
  const netDark = metal(0x151c1c,.99,0);
  const netLight = metal(0x2a302a,.95,.01);
  let seed=953432;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;

  // Bake hardware and fittings by material to keep the scene and its reflection inexpensive.
  function append(geo,mat) {
    if (!parts.has(mat)) parts.set(mat,[]);
    parts.get(mat).push(geo);
  }
  function box(x,y,z, w,h,l, mat, tilt=0) {
    const geo=new THREE.BoxGeometry(w,h,l);
    geo.rotateX(tilt);
    geo.translate(x,y,z);
    append(geo,mat);
  }
  function tube(points,radius,mat,segments=24,sides=7,closed=false) {
    const path = new THREE.CatmullRomCurve3(points,closed,'centripetal');
    append(new THREE.TubeGeometry(path,segments,radius,sides,closed),mat);
  }
  function stud(point,r,mat,orientation=0) {
    const geo=new THREE.SphereGeometry(r,7,4);
    // Rivets sit nearly flush with the hull.
    if(orientation===0) geo.scale(.49,1,1);
    else if(orientation===1) geo.scale(1,.42,1);
    else geo.scale(1,1,.49);
    geo.translate(point.x,point.y,point.z);
    append(geo,mat);
  }
  const Z=(u)=>THREE.MathUtils.lerp(zBow,zStern,u);
  const skinRows=[0,.10,.21,.31,.43,.62,.82,1];
  for(const side of [-1,1]) {
    append(buildStrip(sectionCount,skinRows.length-1,(u,v,i,j)=>skin(Z(u),skinRows[j],side),side===1,
      (u,v)=>[u,skinRows[Math.round(v*(skinRows.length-1))]]),hull);
    append(buildStrip(sectionCount,skinRows.length-1,(u,v,i,j)=>{
      const p=skin(Z(u),skinRows[j],side,.026);
      p.y+=.019*(1-v);
      return p;
    },side===-1,(u,v)=>[u,skinRows[Math.round(v*(skinRows.length-1))]]),inside);

    // Wide extrusion covering the cut edge. Each face gets its own normal.
    const profile=[[.014,-.063],[.032,-.053],[.033,-.015],[.018,.008],[-.037,.018],[-.058,.003],[-.053,-.042]];
    for(let k=0;k<profile.length-1;k++){
      append(buildStrip(sectionCount,1,(u,v)=>{
        const off=profile[k+Math.round(v)], p=skin(Z(u),1,side);
        p.x+=side*off[0];p.y+=off[1];return p;
      },side===1,(u,v)=>[u,(k+v)/(profile.length-1)]),rail);
    }
    const bottomOfRub=sampled.map(s=>V(side*(s.x+.019),s.y-.064,s.z));
    tube(bottomOfRub,.010,rubber,sectionCount,5);

    // Shallow rolled spray rails: narrow polished crowns over darker lower lips.
    for (const [height,width,reach] of [[.365,.020,.031],[.424,.012,.016],[.807,.008,.010]]) {
      const profile=[[-width,.002],[-width*.62,reach*.84],[width*.04,reach],[width,.002]];
      for(let k=0;k<3;k++) {
        append(buildStrip(66,1,(u,v)=>{
          const z=THREE.MathUtils.lerp(-2.32,2.085,u);
          const s=crossSection(z), offsets=profile[k+Math.round(v)];
          const p=skin(z,height+offsets[0]/(s.sheer-s.keel),side);
          p.x+=offsets[1]*side;return p;
        },side===1,(u,v)=>[u,.08+.77*((v+k)/3)]), k===0?dark:rail);
      }
    }
    // Interior transverse frames follow the shell in pairs around an open floor.
    for(const z of [-1.70,-1.05,-.29,.49,1.26,1.84]) {
      append(buildStrip(1,7,(u,v)=>{
        const p=skin(z+(u-.5)*.040,.23+v*.70,side,.035+.011*Math.sin(v*Math.PI));
        return p;
      },side===-1),inside);
      for(const t of [.34,.63,.90]) stud(skin(z,t,side,.047),.009,dark);
    }
    // Seated aluminum fasteners, individually irregular, follow the formed longitudinal seams.
    for(const h of [.378,.818,.95]) {
      for(let z=-2.22;z<2.09;z+=(h>.9?.20:.128)) {
        const p=skin(z,h,side);p.x+=side*(h>.9?.0005:.004);
        p.y+=(random()-.5)*.0025;
        stud(p,(.004+random()*.0024)*(h>.9?1.3:1),random()>.28?dull:dark);
      }
    }
  }

  // The stern is reinforced for the motor and drops at the bracket.
  const sternColumns=[[-.786,.532],[-.548,.532],[-.333,.428],[.333,.428],[.548,.532],[.786,.532]];
  for(let k=0;k<sternColumns.length-1;k++){
    const a=sternColumns[k],b=sternColumns[k+1];
    const position=(u,v)=>{
      const x=THREE.MathUtils.lerp(a[0],b[0],u);
      const rim=THREE.MathUtils.lerp(a[1],b[1],u);
      const s=crossSection(zStern), y=THREE.MathUtils.lerp(s.keel,rim,v);
      const width=skin(zStern,(y-s.keel)/(s.sheer-s.keel),1).x;
      return V(x*width/.786,y,zStern);
    };
    const sternUV=(u,v)=>[(THREE.MathUtils.lerp(a[0],b[0],u)+.786)/1.572,v];
    append(buildStrip(4,14,position,false,sternUV),transom);
    append(buildStrip(4,14,(u,v)=>position(u,v).add(V(0,0,-.040)),true,sternUV),inside);
    append(buildStrip(4,1,(u,v)=>{
      const p=position(u,1);p.y+=.005;p.z+=.012-v*.075;return p;
    },false),rail);
    append(buildStrip(4,1,(u,v)=>{
      const p=position(u,1);p.y-=v*.055;p.z+=.015;return p;
    },true),dark);
  }
  for(const side of [-1,1]){
    // Cast corner knees have a triangular flange and a recessed inner face.
    const x=side*.766;
    const sh=new THREE.Shape();
    sh.moveTo(x,2.104);sh.lineTo(x-side*.265,2.104);sh.lineTo(x-side*.22,2.015);
    sh.lineTo(x-side*.070,1.82);sh.lineTo(x,1.80);sh.closePath();
    const g=new THREE.ExtrudeGeometry(sh,{depth:.034,bevelEnabled:true,bevelSize:.006,bevelThickness:.004,bevelSegments:1});
    g.rotateX(Math.PI/2);g.translate(0,.557,0);append(g,dark);
    for(const [dx,dz] of [[.026,.033],[.18,.039],[.040,.145]]){
      stud(V(x-side*dx,.561,2.104-dz),.011,pewter,1);
    }
    for(const top of [.32,.09]) for(const xx of [.50,.63]) stud(V(side*xx,top,2.105),.006,dark,2);
    box(side*.395,.228,2.105,.014,.274,.008,recess);
  }
  box(0,.285,2.098,.52,.241,.055,transom);
  for(const x of [-.205,.205]) for(const y of [.21,.36]) stud(V(x,y,2.128),.009,dark,2);

  // The floor and boxed buoyancy seats sit well below the sheer. The light silhouette at
  // the bow comes from a shallow locker hatch with a small hardware handle.
  append(buildStrip(56,6,(u,v)=>{
    const z=THREE.MathUtils.lerp(-2.15,2.055,u),s=crossSection(z);
    const height=Math.max(-.062,s.keel+.135);
    const width=skin(z,(height-s.keel)/(s.sheer-s.keel),1,.021).x;
    return V((v*2-1)*width,height+Math.abs(2*v-1)*.013,z);
  },false),decking);
  for(const x of [-.43,-.29,-.145,0,.145,.29,.43]){
    const points=[];
    for(let i=0;i<17;i++){
      const z=-1.83+i*.237, s=crossSection(z);
      if(Math.abs(x)<s.beam*.65) points.push(V(x,Math.max(-.062,s.keel+.135)+.006+Math.abs(x)*.016,z));
    }
    tube(points,.008,recess,23,6);
  }
  function seat(z,length,y){
    const top=(u,v,drop=0)=>{
      const zz=z+length*(u-.5), s=crossSection(zz);
      const yy=y-.006*(2*v-1)**2-drop;
      const half=skin(zz,(yy-s.keel)/(s.sheer-s.keel),1,.035).x;
      return V((v*2-1)*half,yy,zz);
    };
    append(buildStrip(5,4,(u,v)=>top(u,v),false),decking);
    for(const u of [0,1]) {
      append(buildStrip(8,1,(v,h)=>{
        return top(u,v,.105*(1-h));
      },u===0),inside);
      tube([top(u,.012),top(u,.5),top(u,.988)],.009,dark,15,7);
    }
    for(const side of [-1,1]) for(const offset of [-.32,.32]){
      const p=top(.5+offset,side===-1?.05:.95);
      stud(p,.009,pewter,1);
    }
  }
  seat(-1.56,.38,.246);
  seat(1.54,.36,.179);
  append(buildStrip(30,8,(u,v)=>{
    const z=THREE.MathUtils.lerp(-2.399,-1.80,u),s=crossSection(z);
    return V((v*2-1)*Math.max(.004,s.beam-.015),s.sheer+.004+.024*(1-(v*2-1)**2),z);
  },false),decking);
  // The bow locker casts a narrow shadow into the forward well.
  append(buildStrip(18,5,(u,v)=>{
    const z=THREE.MathUtils.lerp(-2.34,-1.91,u),s=crossSection(z);
    return V((v*2-1)*s.beam*.79,s.sheer+.054-.006*(v*2-1)**2,z);
  },false),decking);
  const hatch=crossSection(-1.91);
  box(0,hatch.sheer+.031,-1.907,hatch.beam*1.58,.041,.018,recess);
  const deckWidth=crossSection(-1.80).beam-.018;
  box(0,crossSection(-1.80).sheer-.017,-1.797,deckWidth*2,.050,.026,dark);
  tube([V(-.078,.722,-2.20),V(-.072,.762,-2.20),V(-.053,.772,-2.20),V(.053,.772,-2.20),V(.072,.762,-2.20),V(.078,.722,-2.20)],.010,dull,18,7);

  // A worn painter runs along the near side through the oarlock eyes and
  // around a small stern cleat, with a sag between each attachment.
  function exteriorEye(z,side,vertical=false){
    const p=skin(z,vertical?.76:.88,side);
    const offsets=vertical?
      [V(0,.044,0),V(.019,0,.032),V(.017,-.030,.062),V(0,-.054,.025),V(-.004,-.023,-.027)]:
      [V(0,-.018,-.027),V(.015*side,.021,-.029),V(.025*side,.036,0),V(.012*side,.023,.024),V(0,-.017,.026)];
    const ring=offsets.map(o=>o.add(p));
    tube(ring,.008,dark,16,7);
    return p;
  }
  for(const side of [-1,1]){
    exteriorEye(-2.19,side,true);
    const bowEye=skin(-2.21,.79,side);
    const ringCenter=bowEye.clone().add(V(side*.04,-.059,.009));
    const ring=[];
    for(let i=0;i<16;i++){
      const a=i/16*Math.PI*2;
      ring.push(ringCenter.clone().add(V(Math.cos(a)*.030,Math.sin(a)*.038,Math.cos(a)*.012)));
    }
    tube(ring,.007,dark,22,6,true);
    const socket=skin(-.62,.999,side,.041);
    box(socket.x,socket.y-.024,socket.z,.038,.057,.10,dark);
    if(side===-1){
      const yoke=socket.clone().add(V(.011,.015,0));
      tube([yoke.clone().add(V(0,.081,-.040)),yoke.clone().add(V(0,.034,-.035)),
        yoke,yoke.clone().add(V(0,.028,.033)),yoke.clone().add(V(0,.068,.040))],.008,dark,15,7);
    }
    const loop=exteriorEye(1.20,side);
    const sideEye=[];
    for(let i=0;i<20;i++){
      const a=i/20*Math.PI*2;
      sideEye.push(loop.clone().add(V(side*(.020+.009*Math.cos(a)),.028*Math.sin(a),.035*Math.cos(a))));
    }
    tube(sideEye,.0055,dark,20,6,true);
    const p=skin(2.08,.766,side);
    const q=skin(.27,.84,side);
    const b=skin(-1.86,.864,side);
    const m=skin(-.82,.80,side);
    tube([V(side*.612,.351,2.128),V(side*.689,.341,2.126),
      p.clone().add(V(side*.018,-.003,.034)),skin(1.71,.74,side).add(V(side*.020,0,0)),
      loop.clone().add(V(side*.020,.002,0)),q.clone().add(V(side*.037,-.016,0)),m.clone().add(V(side*.029,-.016,0)),
      b.clone().add(V(side*.024,0,0))],.0056,rope,68,6);
    const cleat=V(side*.620,.352,2.112);
    tube([cleat.clone().add(V(-.065,0,.003)),cleat.clone().add(V(-.028,.012,.018)),
      cleat.clone().add(V(.029,.011,.015)),cleat.clone().add(V(.067,.030,0))],.010,dull,12,6);
    for(const dx of [-.028,.025]) box(cleat.x+dx,cleat.y-.002,cleat.z,.017,.020,.023,dark);
  }

  // Slack fishing net draped over the far rail; the hem curls into the forward seat.
  function cloth(u,t) {
    const z=-1.32+.57*u+.021*Math.sin(t*8+u*2)+.014*Math.sin(t*24+u*8);
    const s=crossSection(z);
    let x,y;
    if(t<.29){
      const v=t/.29;
      x=s.beam+.024+.018*Math.sin(v*Math.PI);
      y=s.sheer-.105*(1-v)+.028*Math.sin(v*.5*Math.PI);
    }else{
      const v=(t-.29)/.71;
      x=s.beam-.197*v-.051*Math.sin(v*Math.PI)+.034*Math.sin(u*18+v*4)*Math.sin(v*Math.PI);
      y=s.sheer+.030-.44*v**.76+.022*Math.sin(v*Math.PI*2+u*8)*v;
    }
    const fold=Math.sin(u*30+Math.cos(t*5)*1.5)+.49*Math.sin(u*61-t*4);
    return V(x+.015*fold,y+.018*fold+.010*Math.sin(u*75+t*7.1),z);
  }
  for(const direction of [-1,1]){
    for(let j=-17;j<47;j++){
      const pts=[];
      for(let p=0;p<=42;p++){
        const t=p/42, u=j/29+direction*(t-.5)*.69;
        if(u>=0 && u<=1) pts.push(cloth(u,t));
      }
      if(pts.length>1) tube(pts,.0024+random()*.0012,random()>.65?netLight:netDark,Math.max(4,pts.length-1),4);
    }
  }
  for(let j=0;j<11;j++) {
    const pts=[];
    for(let p=0;p<=44;p++){
      const u=p/44, t=.31+.14*Math.sin(u*9+j*.8)+.065*Math.sin(u*34+j*2);
      pts.push(cloth(u,t).add(V(0,.009,0)));
    }
    tube(pts,.007-j*.00028,j%2?netDark:netLight,46,6);
  }
  for(let j=0;j<15;j++){
    const u=.08+random()*.84, depth=.48+random()*.54, radius=.018+random()*.039;
    const pts=[];
    for(let i=0;i<=27;i++){
      const a=i/27*Math.PI*2;
      const h=.29+(depth-.29)*(.5-.5*Math.cos(a));
      pts.push(cloth(u+radius*Math.sin(a),h).add(V(-.012,.010,0)));
    }
    tube(pts,.003+random()*.0035,j%3?netDark:netLight,28,5,true);
  }
  tube(Array.from({length:27},(_,i)=>cloth(i/26,.995)),.009,rope,30,6);
  for(let j=0;j<8;j++){
    const u=.22+j*.068, end=cloth(u,.99);
    tube([end,end.clone().add(V(-.028,-.019,.016)),end.clone().add(V(-.043,-.028,.010+random()*.027))],.004,netDark,6,4);
  }
  for(let k=0;k<6;k++){
    const pts=[];
    const z=-1.14+k*.020;
    for(let j=0;j<=27;j++){
      const a=j/27*Math.PI*2;
      const x=.22+k*.007+Math.cos(a)*(.120-k*.008);
      const zz=z+Math.sin(a)*.085;
      const floor=Math.max(-.062,crossSection(zz).keel+.135);
      pts.push(V(x,floor+.010+k*.005+Math.sin(a*2+k)*.003,zz));
    }
    tube(pts,.007,k%3?rope:ropeTwine,28,6,true);
  }

  for (const [mat, geometries] of parts) {
    const geometriesToJoin=geometries.map(g=>g.index?g.toNonIndexed():g);
    const geometry=mergeGeometries(geometriesToJoin,false);
    for (const g of new Set([...geometries,...geometriesToJoin])) g.dispose();
    const mesh=new THREE.Mesh(geometry,mat);
    mesh.castShadow=true;
    mesh.receiveShadow=true;
    group.add(mesh);
  }
  // The water renders after this depth-only lid. The cabin floor and fittings have
  // already contributed their color, so passing wave crests stay outside the hull.
  const bilgeMask=new THREE.Mesh(buildStrip(58,2,(u,v)=>{
    const z=THREE.MathUtils.lerp(-2.378,2.084,u),s=crossSection(z);
    const h=Math.max(.30,s.keel+.025);
    const w=skin(z,(h-s.keel)/(s.sheer-s.keel),1,.027).x;
    return V((2*v-1)*w,h,z);
  }),new THREE.MeshBasicMaterial({colorWrite:false,side:THREE.FrontSide}));
  bilgeMask.name='Bilge water occlusion';
  bilgeMask.renderOrder=1;
  group.add(bilgeMask);
  return group;
}
