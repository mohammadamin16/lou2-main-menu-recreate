import * as THREE from 'three';

const tau = Math.PI * 2;
const vector = (x, y, z) => new THREE.Vector3(x, y, z);
const loader = new THREE.TextureLoader();
let palette;

function materials() {
  if (palette) return palette;
  const enamel = loader.load(`${import.meta.env.BASE_URL}fixture-enamel.webp`);
  const alloyPatina = loader.load(`${import.meta.env.BASE_URL}fixture-casting.webp`);
  const legSurface=loader.load(`${import.meta.env.BASE_URL}fixture-casting-surface.webp`);
  legSurface.anisotropy=4;
  legSurface.wrapS=THREE.RepeatWrapping;
  const timber = loader.load(`${import.meta.env.BASE_URL}fixture-timber.webp`);
  const timberRoughness=loader.load(`${import.meta.env.BASE_URL}fixture-timber-roughness.webp`);
  timberRoughness.wrapS=THREE.RepeatWrapping;
  for (const texture of [enamel, timber, alloyPatina]) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.wrapS = THREE.RepeatWrapping;
  }
  const metal = (color, roughness, metalness) => new THREE.MeshStandardMaterial({
    color, roughness, metalness, map: enamel, bumpMap: enamel, bumpScale: 0.00065,
  });
  palette = {
    blue: metal(0x587a90, 0.57, 0.27),
    lid: metal(0x4a606e, 0.40, 0.41),
    enamel: metal(0xa2b8c9, 0.47, 0.37),
    stripe: metal(0x423e4d, 0.52, 0.21),
    edge: metal(0xacbac2, 0.43, 0.70),
    alloy: metal(0x48515a, 0.31, 0.72),
    casting: metal(0x343a41, 0.41, 0.55),
    black: metal(0x11191e, 0.41, 0.51),
    rubber: new THREE.MeshStandardMaterial({color:0x181d21, roughness:0.85, metalness:0.03}),
    rearCover: metal(0x273138, .53, .36),
    rust: metal(0x403b36, 0.83, 0.34),
    leg: new THREE.MeshStandardMaterial({color:0x7c8b93,map:alloyPatina,bumpMap:alloyPatina,
      roughnessMap:legSurface,metalnessMap:legSurface,roughness:.91,metalness:.90,bumpScale:.0017}),
    timber: new THREE.MeshStandardMaterial({
      color:0xd8dfe2, map:timber, bumpMap:timber, bumpScale:0.007,
      vertexColors:true, roughness:1, roughnessMap:timberRoughness, metalness:0.025, side:THREE.DoubleSide,
    }),
  };
  const finEdge=palette.leg.clone();
  finEdge.color.setHex(0xc2cbc9);
  finEdge.roughness=.70;
  finEdge.metalness=.86;
  palette.finEdge=finEdge;
  palette.blue.envMapIntensity=.71;
  palette.enamel.envMapIntensity=.90;
  return palette;
}

function mesh(parent, geometry, material) {
  const object = new THREE.Mesh(geometry, material);
  object.castShadow = object.receiveShadow = true;
  parent.add(object);
  return object;
}

function bar(parent, from, to, radius, material, sides=12, endRadius=radius) {
  const direction = to.clone().sub(from);
  const result = mesh(parent, new THREE.CylinderGeometry(endRadius, radius, direction.length(), sides), material);
  result.position.copy(from).lerp(to, 0.5);
  result.quaternion.setFromUnitVectors(vector(0,1,0), direction.normalize());
  return result;
}

function hose(parent, points, radius, material, segments=28) {
  return mesh(parent, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), segments, radius, 7, false), material);
}

function box(parent, size, position, material) {
  const part = mesh(parent, new THREE.BoxGeometry(...size), material);
  part.position.set(...position);
  return part;
}

// Horizontal sections describe the casting and its raised edge, gasket and paint bands.
function casting(parent, rings, materialsUsed, band, exponent=0.68, count=48) {
  const pos = [], uv = [], byMaterial = materialsUsed.map(() => []);
  for (let j = 0; j < rings.length; j++) {
    const [height, width, length, z=0, slope=0, crownTilt=0] = rings[j];
    for (let i=0; i<=count; i++) {
      const theta=(i%count)/count*tau;
      const c=Math.cos(theta), s=Math.sin(theta);
      const x=Math.sign(c)*Math.abs(c)**exponent;
      const depth=Math.sign(s)*Math.abs(s)**exponent;
      pos.push(width*x, height+slope*depth+crownTilt*x, z+length*depth);
      uv.push(i/count,(height-rings[0][0])/(rings.at(-1)[0]-rings[0][0]));
      if (i===count || j===rings.length-1) continue;
      const a=j*(count+1)+i, b=a+count+1;
      byMaterial[band(j,theta+tau/count/2)].push(a,b,b+1,a,b+1,a+1);
    }
  }
  for (const [j,up] of [[0,false],[rings.length-1,true]]) {
    const at=pos.length/3;
    pos.push(0,rings[j][0],rings[j][3]??0); uv.push(.5,.5);
    for(let i=0;i<count;i++){
      const a=j*(count+1)+i;
      byMaterial[band(Math.max(0,j-1),0)].push(at,up?a+1:a,up?a:a+1);
    }
  }
  const geom = new THREE.BufferGeometry();
  const indices=[];
  byMaterial.forEach((part, id) => {
    if (part.length) geom.addGroup(indices.length,part.length,id);
    indices.push(...part);
  });
  geom.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geom.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return mesh(parent,geom,materialsUsed);
}

function propeller(parent, m) {
  const prop=new THREE.Group();
  prop.position.set(0,-.644,.136);
  prop.scale.set(.76,.92,.85);
  prop.rotation.z=.62;
  parent.add(prop);
  bar(prop,vector(0,0,-.102),vector(0,0,.095),.063,m.casting,24,.048);
  bar(prop,vector(0,0,.09),vector(0,0,.117),.032,m.alloy,6,.024);
  const bladeMaterial = m.leg.clone();
  bladeMaterial.color.setHex(0x465259);
  bladeMaterial.metalness=.68;
  bladeMaterial.roughness=.36;
  bladeMaterial.side = THREE.DoubleSide;
  for (let b=0;b<3;b++) {
    const positions=[], faces=[], uvs=[];
    const widthSteps=6, lengthSteps=12;
    for(let i=0;i<=lengthSteps;i++){
      const u=i/lengthSteps, r=.039+.146*u;
      const width=.13+.38*Math.sin(Math.PI*u**.8)**.7;
      for(let j=0;j<=widthSteps;j++){
        const v=j/widthSteps, f=(v-.5)*2;
        const angle=b*tau/3+.26+.62*u+f*width;
        const pitch=.064*f*(.24+u*.76)+.022*u+.012*(1-f*f);
        positions.push(Math.cos(angle)*r,Math.sin(angle)*r,pitch);
        uvs.push(.36+.32*u,.18+.65*v);
        if (i===lengthSteps || j===widthSteps) continue;
        const a=i*(widthSteps+1)+j, n=a+widthSteps+1;
        faces.push(a,n+1,n,a,a+1,n+1);
      }
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
    geometry.setIndex(faces); geometry.computeVertexNormals();
    mesh(prop,geometry,bladeMaterial);
  }
  return prop;
}

export function createMotor() {
  const motor = new THREE.Group(), m=materials();
  motor.name = 'Tilted outboard motor';
  motor.position.set(.035,0,2.10);
  // Twin G-clamps hook over the wooden transom. Their horizontal pin carries the tilt bracket.
  for(const sign of [-1,1]) {
    const x=sign*.125;
    hose(motor,[vector(x,.21,.09),vector(x,.36,.073),vector(x,.435,.046),vector(x,.440,-.043),vector(x,.37,-.067)],.026,m.black);
    box(motor,[.077,.192,.042],[x,.344,.069],m.casting);
    bar(motor,vector(x,.365,-.095),vector(x,.365,-.018),.013,m.alloy);
    bar(motor,vector(x-.045,.365,-.095),vector(x+.045,.365,-.095),.009,m.black);
    bar(motor,vector(x,.32,.085),vector(x,.548,.205),.030,m.black,10,.038);
    bar(motor,vector(x-.012,.548,.205),vector(x+.012,.548,.205),.039,m.edge,8);
  }
  bar(motor,vector(-.128,.54,.198),vector(.128,.54,.198),.033,m.black,20);
  for (const sign of [-1,1]) {
    // Pressed cheek plates sit between the swivel pin and transom clamp.
    const cheek=new THREE.Shape();
    cheek.moveTo(.065,.27); cheek.lineTo(.103,.29); cheek.lineTo(.225,.505);
    cheek.quadraticCurveTo(.26,.59,.187,.584); cheek.lineTo(.075,.46); cheek.closePath();
    const bracket=mesh(motor,new THREE.ExtrudeGeometry(cheek,{
      depth:.020,bevelEnabled:true,bevelSize:.004,bevelThickness:.003,bevelSegments:2,
    }),m.black);
    bracket.rotation.y=-Math.PI/2; bracket.position.x=sign*.109+.01;
  }
  const steering=new THREE.Group();
  steering.position.set(.002,.548,.186);
  steering.scale.setScalar(.70);
  steering.rotation.y=.05;
  motor.add(steering);
  const engine=new THREE.Group();
  // The swivel turns about the shaft after the engine tilts off the transom.
  // That exposes the end cover as well as the long port face of the cowling.
  engine.rotation.set(-.745,.58,0,'XYZ');
  engine.scale.set(1.22,.93,.98);
  steering.add(engine);

  // Cowling has a high aft shoulder, a long recessed side reveal and dark end covers.
  const cowl=[
    [.365,.128,.246,-.005,.006], [.382,.170,.278,0,.006],
    [.411,.182,.296,0,.009], [.430,.19,.299,0,.010],
    [.446,.194,.303,0,.011], [.518,.197,.309,0,.016],
    [.534,.198,.311,0,.018], [.542,.197,.311,0,.018],
    [.550,.197,.311,0,.018], [.582,.195,.307,0,.018],
    [.590,.194,.306,0,.020], [.677,.176,.286,.007,.025],
    [.681,.179,.286,.008,.025], [.688,.179,.286,.008,.024],
    [.693,.175,.283,.009,.023], [.709,.155,.258,.013,.021],
    [.721,.120,.210,.018,.017], [.733,.014,.040,.021,.004],
  ];
  // The pressed lid curls over a narrow rim; the aft cover breaks away more
  // steeply than the long painted sides.
  for (const ring of cowl) {
    const rise = THREE.MathUtils.smoothstep(ring[0], .54, .68);
    ring.push(-.012 * rise);
    ring[0] += .011 * rise;
  }
  const bands=[6,6,5,6,1,1,4,6,2,2,0,4,3,0,3,3,3];
  const bonnet = casting(engine,cowl,[m.blue,m.enamel,m.stripe,m.lid,m.edge,m.alloy,m.black,m.rearCover],
    (j,a)=>Math.sin(a)>.83 && j>2 && j<15 ? (j>4?7:6) : bands[j],.37,72);
  const crown = bonnet.geometry.attributes.position;
  for (let i=0;i<crown.count;i++) {
    const z = crown.getZ(i);
    const bevel = Math.max(0,z-.22)*.34 + Math.max(0,-z-.12)*.41;
    crown.setY(i,crown.getY(i)-bevel*THREE.MathUtils.smoothstep(crown.getY(i),.53,.71));
  }
  bonnet.geometry.computeVertexNormals();
  // Cast exhaust shroud tapers into the gearcase below the water pump.
  const leg = casting(engine,[
    [-.624,.052,.097,.045],[-.575,.072,.094,.045],[-.483,.078,.105,.032],
    [-.402,.085,.114,.021],[-.280,.089,.105,.010],[.154,.103,.137,-.015],
    [.26,.123,.148,-.020],[.34,.131,.156,-.026],[.375,.119,.156,-.019],
  ],[m.leg,m.black],j=>j>6?1:0,.69,40);
  leg.scale.set(.74,1,.84);
  // The two thin anti-ventilation flanges have rolled, scuffed edges.
  for (const [y,w,l] of [[-.372,.120,.195],[-.469,.141,.218]]) {
    casting(engine,[
      [y-.020,w*.80,l*.87,.055],[y-.008,w,l,.055],
      [y+.005,w,l,.055],[y+.019,w*.68,l*.77,.042],
    ],[m.black,m.finEdge],j=>j===1?1:0,.58,44);
  }
  casting(engine,[
    [-.691,.033,.067,.045],[-.674,.068,.108,.047],[-.642,.077,.156,.041],
    [-.605,.074,.151,.044],[-.574,.061,.105,.039],
  ],[m.alloy,m.casting],j=>j===2?1:0,.88,36);
  const fin=new THREE.Shape();
  fin.moveTo(-.097,-.65); fin.lineTo(.092,-.69); fin.lineTo(.118,-.816);
  fin.quadraticCurveTo(.085,-.823,-.051,-.724); fin.closePath();
  const skeg = mesh(engine,new THREE.ExtrudeGeometry(fin,{depth:.021,bevelEnabled:true,bevelSize:.006,bevelThickness:.004,bevelSegments:2}),m.casting);
  skeg.rotation.y=-Math.PI/2; skeg.position.x=.0105;
  const screw = propeller(engine,m);
  // The exposed steering swivel, grease caps and lug interrupt the main leg silhouette.
  bar(engine,vector(-.064,-.265,-.106),vector(-.064,.214,-.099),.029,m.black,16,.032);
  for(const y of [-.249,.185]) {
    bar(engine,vector(-.099,y,-.095),vector(-.064,y,-.095),.029,m.black,8);
  }
  // A rubbed alloy cap on the lower port inspection fitting catches the sky.
  const cap=box(engine,[.042,.050,.115],[-.083,-.260,-.102],m.finEdge);
  cap.rotation.x=-.22;

  // Folding tiller slopes inward across the aft bench.
  const start=vector(-.137,.364,-.120), knuckle=vector(-.188,.343,-.474);
  const gripEnd=vector(-.294,.301,-.935);
  bar(engine,start,knuckle,.030,m.alloy,12,.024);
  bar(engine,vector(-.163,.362,-.151),vector(-.191,.348,-.381),.010,m.enamel,8,.013);
  bar(engine,knuckle,gripEnd,.020,m.black,14,.022);
  const gripStart=knuckle.clone().lerp(gripEnd,.62);
  bar(engine,gripStart,gripEnd,.028,m.rubber,16,.029);
  for(let i=0;i<7;i++){
    const t=i/8;
    bar(engine,gripStart.clone().lerp(gripEnd,t),gripStart.clone().lerp(gripEnd,t+.035),.030,m.black,16);
  }
  hose(engine,[vector(-.135,.347,-.077),vector(-.179,.259,-.220),vector(-.197,.217,-.377),vector(-.190,.248,-.464),knuckle],.014,m.rubber);
  bar(engine,vector(-.164,.358,-.110),vector(-.118,.358,-.110),.033,m.alloy,10);
  for (let i=0;i<5;i++) {
    box(engine,[.152-.012*Math.abs(2-i),.006,.008],[0,.455+i*.014,.305],m.rubber);
  }
  return {
    group: motor,
    update(dt, riding, speed, helm) {
      // The tilt hinge and swivel stay on the transom as the lower unit drops.
      const blend = 1 - Math.exp(-4.5 * dt);
      engine.rotation.x = THREE.MathUtils.lerp(engine.rotation.x, riding ? -.055 : -.745, blend);
      engine.rotation.y = THREE.MathUtils.lerp(engine.rotation.y, riding ? 0 : .58, blend);
      steering.rotation.y = THREE.MathUtils.lerp(steering.rotation.y, riding ? -.46 * helm : .05, blend);
      if (riding) screw.rotation.z = (screw.rotation.z + dt * speed * 23) % tau;
      else screw.rotation.z = .62;
    },
    stow() {
      engine.rotation.set(-.745, .58, 0, 'XYZ');
      steering.rotation.y = .05;
      screw.rotation.z = .62;
    },
  };
}

function woodPile(m) {
  const rad=.105, sides=62, rows=12, bottom=-.55, positions=[], uv=[], colors=[], indices=[];
  const fractions=[0,.22,.31,.36,.43,.50,.56,.63,.74,.86,.96,1];
  function crest(a) {
    const profile=Math.cos(a+2.6)*.13+.039*Math.sin(a*3+.2)+.025*Math.cos(a*8);
    const splinters=.041*Math.max(0,Math.cos(9*a+.4))**7;
    return 1.205+profile+splinters;
  }
  for(let j=0;j<rows;j++) for(let i=0;i<=sides;i++) {
    const a=i%sides*tau/sides, f=fractions[j];
    const y=THREE.MathUtils.lerp(bottom,crest(a),f);
    const ridge=.0038*Math.sin(a*13+.3*Math.sin(y*4))+.0028*Math.sin(a*19+y*.67);
    // One long split nibbles out the rear quarter of the splintered upper end.
    const split=Math.max(0,Math.cos(a*2+.7))**25*Math.max(0,(f-.64)/.36)*.035;
    const r=rad*(1-.12*f+.028*Math.sin(3*a)+.025*Math.sin(7*a+.4))+ridge-split
      -.012*Math.max(0,Math.cos(a-2.23))**180*THREE.MathUtils.smoothstep(y,.68,.98);
    positions.push(Math.cos(a)*r+.031*y,y,Math.sin(a)*r-.013*y);
    uv.push(i/sides, (y-bottom)/1.98);
    const tide=THREE.MathUtils.smoothstep(y+.019*Math.sin(a*4.2),.01,.36);
    const silverFace=THREE.MathUtils.smoothstep(-Math.cos(a+.28),-.12,.88);
    const patina=.24+tide*(.48+.32*silverFace)+.065*Math.cos(a*7+.3);
    colors.push(patina*.96,patina,patina*.99);
    if(i===sides||j===rows-1) continue;
    const a0=j*(sides+1)+i, b=a0+sides+1;
    indices.push(a0,b,b+1,a0,b+1,a0+1);
  }
  const top=positions.length/3;
  positions.push(.019,1.118,-.012); uv.push(.5,.89);colors.push(.32,.34,.34);
  for(let i=0;i<sides;i++) {
    const a=(rows-1)*(sides+1)+i;
    indices.push(top,a+1,a);
  }
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geom.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geom.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geom.setIndex(indices); geom.computeVertexNormals();
  return new THREE.Mesh(geom,m.timber);
}

function lineMaterial(repeats) {
  const data=new Uint8Array(64*32*4);
  for(let y=0;y<32;y++)for(let x=0;x<64;x++){
    const u=x/64, v=y/32;
    const twist=u*2-v*3;
    const ridge=.5+.5*Math.cos(tau*twist);
    const fibers=.5+.5*Math.sin(tau*(u*8+v*12)+Math.sin(tau*twist));
    const base=49+24*ridge+8*fibers;
    const i=(y*64+x)*4;
    data.set([base*.89,base*.92,base*.84,255],i);
  }
  const texture=new THREE.DataTexture(data,64,32);
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping; texture.repeat.x=repeats;
  texture.magFilter=THREE.LinearFilter; texture.minFilter=THREE.LinearMipMapLinearFilter;
  texture.generateMipmaps=true; texture.needsUpdate=true; texture.colorSpace=THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({map:texture, roughness:.92,metalness:.035});
}

export function createMooring() {
  const m=materials(), group=new THREE.Group(), pile=woodPile(m);
  group.name='Broken mooring pile';
  group.position.set(1.65,0,2.60);
  group.scale.set(.70,.79,.70);
  group.add(pile); pile.castShadow=pile.receiveShadow=true;
  // Corroded spikes through opposite sides of the pile.
  bar(group,vector(-.103,.690,.028),vector(.153,.690,.028),.0075,m.rust,8);
  bar(group,vector(.145,.690,.028),vector(.157,.690,.028),.018,m.black,7);
  bar(group,vector(-.12,.936,.008),vector(-.068,.934,.004),.006,m.rust,8);
  bar(group,vector(-.122,.936,.008),vector(-.114,.936,.008),.012,m.rust,6);

  const coilPoints=[];
  for (let i=0;i<=104;i++){
    const t=i/104, a=t*tau*3.12+.52;
    const y=.425+.065*t+.010*Math.sin(a+.7);
    const r=.110+.003*Math.sin(3*a-.3);
    coilPoints.push(vector(.031*y+r*Math.cos(a),y,-.013*y+r*Math.sin(a)));
  }
  hose(group,coilPoints,.011,lineMaterial(56),170);
  const knotMaterial=lineMaterial(8);
  hose(group,[coilPoints.at(-1),vector(-.082,.503,.053),vector(-.097,.469,-.026),vector(-.090,.426,-.031),vector(-.123,.426,.004),vector(-.106,.47,.041)],.0105,knotMaterial,26);
  hose(group,[vector(-.099,.457,-.003),vector(-.110,.390,-.014),vector(-.092,.353,-.04),vector(-.084,.328,-.047)],.0075,knotMaterial,14);

  const rings=38, sides=7, stride=sides+1, pos=new Float32Array((rings+1)*stride*3);
  const normals=new Float32Array(pos.length), uv=[], indices=[];
  for(let i=0;i<=rings;i++) for(let j=0;j<=sides;j++){
    uv.push(i/rings,j/sides);
    if(i<rings&&j<sides) {
      const a=i*stride+j, b=a+stride;
      indices.push(a,b+1,b,a,a+1,b+1);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(pos,3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal',new THREE.BufferAttribute(normals,3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  const rope=mesh(group,geometry,lineMaterial(32));rope.frustumCulled=false;
  const start=new THREE.Vector3(), end=vector(-.091,.467,.038), point=new THREE.Vector3();
  const tangent=new THREE.Vector3(), side=new THREE.Vector3(), up=new THREE.Vector3(), radial=new THREE.Vector3();
  const worldUp=vector(0,1,0);
  function update(time,boat,attached = true) {
    rope.visible = attached;
    if (!attached) return;
    start.set(.620,.364,2.126);
    boat.localToWorld(start); group.worldToLocal(start);
    const sag=Math.min(.12,start.distanceTo(end)*.112);
    for(let i=0;i<=rings;i++){
      const t=i/rings, dip=4*t*(1-t);
      point.lerpVectors(start,end,t);
      point.y-=sag*dip;
      tangent.subVectors(end,start); tangent.y-=sag*4*(1-2*t); tangent.normalize();
      side.crossVectors(worldUp,tangent).normalize(); up.crossVectors(tangent,side);
      for(let j=0;j<=sides;j++){
        const angle=tau*j/sides;
        radial.copy(side).multiplyScalar(Math.cos(angle)).addScaledVector(up,Math.sin(angle));
        const at=(i*stride+j)*3;
        normals[at]=radial.x;normals[at+1]=radial.y;normals[at+2]=radial.z;
        pos[at]=point.x+radial.x*.0095;pos[at+1]=point.y+radial.y*.0095;pos[at+2]=point.z+radial.z*.0095;
      }
    }
    geometry.attributes.position.needsUpdate=geometry.attributes.normal.needsUpdate=true;
  }
  return {group, update};
}
