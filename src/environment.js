import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

// Amplitude (metres), wave number in X and Z (radians/metre), angular speed, phase.
// The long swell travels across the bow; shorter cross seas break up the crests.
const waves = [
  [0.048, -0.72, 1.36, 1.03, 1.45],
  [0.034, -0.43, 2.43, 1.43, 0.11],
  [0.029, -1.85, 3.23, 1.74, 4.18],
  [0.016, 0.84, 3.66, 1.67, 2.03],
  [0.021, -1.09, 5.69, 1.53, 1.93],
  [0.014, -3.42, 6.73, 1.77, 0.47],
  [0.009, 0.45, 9.13, 1.94, 4.67],
  [0.0055, -6.34, 10.41, 2.19, 0.78],
];

export function waterHeight(x, z, timeSeconds) {
  let height = 0;
  for (const [amplitude, kx, kz, speed, phase] of waves) {
    // Intersecting wave trains slowly bend each crest along its length.
    const crossSea = .48 * (kz * x - kx * z) + phase + .18 * timeSeconds;
    height += amplitude * Math.sin(kx * x + kz * z - speed * timeSeconds + phase + .82 * Math.sin(crossSea));
  }
  return height;
}

// Use the same spectrum on the CPU for the boat and on the GPU for the water mesh.
const waveEquations = waves.map(([a, x, z, speed, phase]) => `
    wave(surface, ahead, p, outgoing, vec2(${x.toFixed(3)}, ${z.toFixed(3)}), ${a.toFixed(4)}, ${speed.toFixed(3)}, ${phase.toFixed(3)});`).join('');

const waterShader = {
  name: 'Sheltered open water',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: new THREE.Matrix4() },
    waterTime: { value: 0 },
    gridCenter: { value: new THREE.Vector2() },
    trail: { value: [] },
    trailCount: { value: 0 },
    trailPhase: { value: 0 },
    hullPose: { value: new THREE.Vector3() },
    pilePosition: { value: new THREE.Vector2() },
    ripples: { value: null },
    horizon: { value: new THREE.Color('#8297a9') },
  },
  vertexShader: /* glsl */`
    uniform float waterTime;
    uniform vec2 gridCenter;
    varying vec3 waterPosition;
    varying vec2 longSlope;
    varying float swellHorizon;

    void wave(inout vec3 surface, inout vec2 ahead, vec2 p, vec2 outgoing, vec2 k, float amplitude, float speed, float offset) {
      vec2 bend = .48 * vec2(k.y,-k.x);
      float crossSea = dot(bend,p) + offset + .18*waterTime;
      float phase = dot(k,p) - waterTime*speed + offset + .82*sin(crossSea);
      vec2 gradient = k + .82*cos(crossSea)*bend;
      surface += vec3(amplitude*sin(phase), amplitude*gradient*cos(phase));
      ahead += amplitude*sin(phase + dot(outgoing,gradient)*vec2(.52,1.61));
    }

    void main() {
      vec2 local = vec2(position.x, -position.y);
      vec2 p = local + gridCenter;
      vec3 surface = vec3(0.0);
      vec2 ahead = vec2(0.);
      vec2 outgoing = normalize(p - cameraPosition.xz);
      ${waveEquations}
      vec2 crestAngle = (ahead - surface.x) / vec2(.52,1.61);
      swellHorizon = max(0., max(crestAngle.x, crestAngle.y));
      // The far grid represents the wind-averaged surface under the mist.
      surface *= 1. - smoothstep(14.,32.,max(abs(local.x),abs(local.y)));
      vec3 displaced = vec3(position.xy, surface.x);
      waterPosition = (modelMatrix * vec4(displaced, 1.0)).xyz;
      longSlope = surface.yz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform sampler2D ripples;
    uniform mat4 textureMatrix;
    uniform vec3 hullPose;
    uniform vec2 pilePosition;
    uniform vec3 horizon;
    uniform float waterTime;
    uniform vec2 gridCenter;
    uniform vec4 trail[18];
    uniform int trailCount;
    uniform float trailPhase;
    varying vec3 waterPosition;
    varying vec2 longSlope;
    varying float swellHorizon;

    float hashCell(vec2 p) {
      vec3 h = fract(vec3(p.xyx) * .1031);
      h += dot(h,h.yzx + 33.33);
      return fract((h.x+h.y)*h.z);
    }
    float vapor(vec2 p) {
      vec2 cell = floor(p), w = fract(p);
      w = w*w*(3.-2.*w);
      return mix(mix(hashCell(cell),hashCell(cell+vec2(1.,0.)),w.x),
                 mix(hashCell(cell+vec2(0.,1.)),hashCell(cell+1.),w.x),w.y)-.5;
    }

    // Each sample is a past propeller position, heading and signed speed.
    // Prop wash spreads and dissolves where it was emitted, even in a turn.
    float propWash(vec2 p, vec2 noise) {
      float foam = 0.;
      vec2 previous = hullPose.xy + 2.20*vec2(sin(hullPose.z),cos(hullPose.z));
      for (int i = 0; i < 18; i++) {
        if (i >= trailCount) break;
        vec4 mark = trail[i];
        float age = float(i) * .20 + trailPhase;
        float strength = min(1., abs(mark.w) / 3.5);
        vec2 aft = vec2(sin(mark.z),cos(mark.z)) * sign(mark.w);
        vec2 center = mark.xy + aft*.29*age;
        vec2 segment = center - previous;
        float along = clamp(dot(p-previous,segment) / max(.0001,dot(segment,segment)),0.,1.);
        vec2 closest = previous + along*segment;
        float crossTrack = length(p - closest + .058*noise);
        float halfWidth = .13 + age*(.37 + .14*strength);
        float edge = (crossTrack - halfWidth) / (.12 + age*.10);
        float crest = max(0., 1.-edge*edge);
        float u = crossTrack / halfWidth;
        float churn = max(0.,1.-u*u);
        foam = max(foam, (crest*.44 + churn*.72) * strength * exp(-age*.82));
        previous = center;
      }
      return foam;
    }

    void main() {
      vec2 p = waterPosition.xz;
      vec3 viewRay = normalize(cameraPosition - waterPosition);
      float range = distance(waterPosition.xz, cameraPosition.xz);
      // Two wind-driven wave fields move through the swell at different speeds.
      // Use wind coordinates so the long faces lie across the camera's view.
      vec2 wind = vec2(-.40, .9165);
      vec2 crosswind = vec2(.9165, .40);
      vec2 sea = vec2(dot(p,crosswind),dot(p,wind));
      float t = waterTime;
      vec2 driftUV = vec2(sea.x * .105 - t * .003, sea.y * .12 - t * .036);
      vec2 warp = texture2D(ripples, driftUV).br - .5;
      vec2 secondary = vec2(dot(p,vec2(.995,-.10)), dot(p,vec2(.10,.995)));
      vec2 uv = sea * vec2(.126,.26) + vec2(.004,-.082) * t + .045 * warp;
      vec2 slopeA = texture2D(ripples,uv).rg * 2. - 1.;
      vec2 slopeB = texture2D(ripples,secondary * vec2(.37,.73)
                    + vec2(-.016,-.122) * t - .065 * warp).rg * 2. - 1.;
      float breeze = smoothstep(-.32,.32,warp.x + .12 * sin(sea.x * .94 + sea.y * .63 - t * .14));
      float resolved = 1. - smoothstep(4.8, 12.5, range);
      vec2 slope = longSlope
                 + mix(.07,.37,resolved) * (.68 + .75 * breeze) * (slopeA.x * crosswind + slopeA.y * wind)
                 + resolved * (.045 + .145 * breeze) * (slopeB.x * vec2(.995,-.10) + slopeB.y * vec2(.10,.995));

      // Swell hitting the hull breaks into shorter wavelets. Let its disturbance
      // decay away from the skiff, leaving the open surface quieter.
      float c = cos(hullPose.z), s = sin(hullPose.z);
      vec2 hull = mat2(c,s,-s,c) * (p - hullPose.xy);
      vec2 nearest = clamp(hull, vec2(-.42,-1.66), vec2(.42,1.71));
      vec2 outward = hull - nearest;
      float radial = max(length(outward), .001);
      vec2 wakeDir = mat2(c,-s,s,c) * (outward / radial);
      float wakeRange = max(radial - .34, 0.);
      float packet = .50 + .43 * sin(6.3 * wakeRange - 1.2 * t + 1.6 * hull.y);
      float crest = 30. * wakeRange - 3.8 * t + 1.8 * sin(hull.y * 3.4 - .83*t) + 2.3*slopeA.y;
      slope += wakeDir * (.16*cos(crest) + .055*cos(1.72*crest)) * exp(-1.7*wakeRange)*packet;

      vec2 pileOffset = p - pilePosition;
      float pileRadius = max(length(pileOffset), .001);
      slope += pileOffset / pileRadius * .09 * cos(29. * pileRadius - t * 3.8 + 1.1*slopeA.y)
               * exp(-2.9*pileRadius);

      vec3 normal = normalize(vec3(-slope.x, 1., -slope.y));
      vec3 ray = reflect(-viewRay, normal);
      // The swell sets the broad sheen. The smaller ripples mostly shape the
      // silhouettes it reflects and the narrow dark faces turned below the sky.
      vec2 sheenSlope = mix(longSlope, slope, mix(.24,.56,resolved));
      vec3 sheenNormal = normalize(vec3(-sheenSlope.x,1.,-sheenSlope.y));
      float cosView = mix(max(dot(sheenNormal,viewRay),0.), max(viewRay.y,0.), .33);
      float fresnel = .025 + .975 * pow(1. - cosView, 4.7);

      // At a grazing angle, a steep face sees the shadow of another wave. The
      // remaining faces pick up cool skylight, including the fine crests above it.
      float waterHorizon = mix(-.035,swellHorizon,.62);
      float skyVisible = smoothstep(-.09,.036,ray.y-waterHorizon);
      float broadSky = smoothstep(-.12,.07,reflect(-viewRay,sheenNormal).y-waterHorizon);
      skyVisible = mix(broadSky,skyVisible,mix(.40,.85,resolved));
      vec3 deep = vec3(.0011,.0027,.0039);
      vec3 skylight = horizon * mix(.019, .81, skyVisible) * vec3(.85,.97,1.04);
      vec3 surface = mix(deep, skylight, fresnel);

      // Intersect the reflected sightline with the boat's depth. Near the keel
      // a facet sees the hull immediately; in front of it, the same tilt sees a
      // different part of the transom several metres away.
      vec2 look = normalize(viewRay.xz);
      vec2 localLook = mat2(c,s,-s,c) * look;
      vec2 nearestHull = clamp(hull,vec2(-.48,-1.65),vec2(.48,2.05));
      float hullDepth = max(0., dot(hull - nearestHull,localLook)
                          + .43 * smoothstep(-2.3,-1.4,dot(hull,localLook)));
      float pileDepth = max(0., dot(pileOffset,look));
      vec2 crossView = vec2(look.y,-look.x);
      float pileLane = 1. - smoothstep(.22,.55,abs(dot(pileOffset,crossView)));
      float reflectedDepth = mix(hullDepth,pileDepth,pileLane);
      vec3 hit = waterPosition + ray * (reflectedDepth / max(.55, -dot(ray.xz,look)));
      vec4 projected = textureMatrix * vec4(hit.x-gridCenter.x, gridCenter.y-hit.z, hit.y, 1.);
      vec2 reflectedUV = clamp(projected.xy / projected.w, vec2(.002),vec2(.998));
      // The unresolved capillary waves widen the reflected image. The
      // footprint grows with the path length between water and reflecting object.
      float path = min(reflectedDepth,3.);
      vec2 mirrorSize = vec2(textureSize(tDiffuse,0));
      vec2 blur = vec2(.0009,.008) * path;
      float lod = log2(1. + mirrorSize.y * (.002 + .007*path));
      vec3 mirror = textureLod(tDiffuse,reflectedUV,lod).rgb * .5
                  + textureLod(tDiffuse,reflectedUV + blur,lod).rgb * .25
                  + textureLod(tDiffuse,reflectedUV - blur,lod).rgb * .25;
      vec3 reflectedLight = clamp((mirror / horizon - .012) / .988, 0., 1.02);
      surface *= reflectedLight;
      // Fog on this stretch of open water is stratified close to the surface.
      // Its near transition follows the grazing ray angle even as the camera drifts.
      float grazing = max(viewRay.y, 0.0);
      vec2 drift = vec2(.017,-.009) * waterTime;
      float lowMist = vapor(p * .19 + drift);
      float mistWisps = vapor(p * .43 - .54*drift + 17.15);
      float fogEdge = 0.024 * lowMist + 0.008 * mistWisps +
                      0.005 * sin(p.x * 0.43 + p.y * 0.18 + waterTime * 0.035);
      // The brightest sky opening is behind the boat. The fog over the
      // open water to port is in the shade of the wider cloud bank.
      float openSky = smoothstep(-.12, .54, -viewRay.x);
      float haze = 1.0 - smoothstep(0.068, 0.189, grazing + fogEdge + .011 * (1. - openSky));
      haze += .082 * (1.-haze) * (1.-smoothstep(.16,.265,grazing)) * smoothstep(.1, 1., radial);
      haze = max(haze, smoothstep(15.0, 32.0, range));
      // Objects already carry the mist along their reflected sightline.
      // At their feet they still cast a near-black reflection in the water.
      float mirrorLight = dot(reflectedLight, vec3(.21,.72,.07));
      haze *= mix(smoothstep(.008,.52,mirrorLight),1.,smoothstep(8.5,15.,range));
      float bank = smoothstep(.065,.103,grazing) * (1. - smoothstep(.13,.19,grazing));
      vec3 color = mix(surface, horizon * (1.0 + bank * (0.23 * lowMist + 0.08 * mistWisps - .035)), haze);
      // Indirect light is occluded beneath the overhanging transom.
      color *= mix(.55,1.,smoothstep(.20,.93,radial));
      if (trailCount > 0 && range < 34.) {
        float wash = propWash(p, slopeA);
        float bubbles = smoothstep(-.28,.67, slopeB.x+.53*slopeA.y + vapor(p*9.+t*.27)*.65);
        color = mix(color, vec3(.42,.53,.55), clamp(wash*(.11+.78*bubbles)*(1.-haze),0.,.8));
      }
      gl_FragColor = vec4(color, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

function waterGeometry() {
  // Fine vertex spacing near the boat, increasing out to the barely visible horizon.
  const geometry = new THREE.PlaneGeometry(2, 2, 196, 196);
  const positions = geometry.getAttribute('position');
  const spread = (v) => v * (11 + 143 * Math.pow(Math.abs(v), 6));
  for (let i = 0; i < positions.count; i++) {
    positions.setXY(i, spread(positions.getX(i)), spread(positions.getY(i)));
  }
  geometry.computeBoundingSphere();
  return geometry;
}

function reflectionLighting(renderer) {
  // A soft break in the overcast catches worn metal. The lower hemisphere is the sea.
  const width = 128;
  const height = 64;
  const pixels = new Float32Array(width * height * 4);
  const source = new THREE.Vector3(-0.52, 0.72, -0.46).normalize();
  for (let y = 0; y < height; y++) {
    const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
    const up = Math.sin(latitude);
    const sky = THREE.MathUtils.smoothstep(up, -0.12, 0.19);
    for (let x = 0; x < width; x++) {
      const phi = ((x + 0.5) / width - 0.5) * Math.PI * 2;
      const along = Math.cos(latitude);
      const dot = Math.cos(phi) * along * source.x + up * source.y + Math.sin(phi) * along * source.z;
      const silver = Math.pow(Math.max(0, dot), 6) * 1.35;
      // A low opening in the cloud is reflected along the worn side plating.
      const portOpening = Math.pow(Math.max(0, -Math.cos(phi) * .53 - Math.sin(phi) * .85), 3)
                        * Math.exp(-((up - .19) ** 2) / .026);
      const light = 0.019 + sky * (0.41 + silver + .80 * portOpening + 0.16 * Math.max(up, 0));
      const i = (y * width + x) * 4;
      pixels[i] = light * 0.85;
      pixels[i + 1] = light * 0.94;
      pixels[i + 2] = light * 1.05;
      pixels[i + 3] = 1;
    }
  }
  const sky = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.FloatType);
  sky.mapping = THREE.EquirectangularReflectionMapping;
  sky.needsUpdate = true;
  const generator = new THREE.PMREMGenerator(renderer);
  const filtered = generator.fromEquirectangular(sky);
  generator.dispose();
  sky.dispose();
  return filtered;
}

export function createEnvironment(renderer, scene, camera) {
  const textureLoader = new THREE.TextureLoader();
  const sky = textureLoader.load(`${import.meta.env.BASE_URL}water-sky.webp`);
  sky.mapping = THREE.EquirectangularReflectionMapping;
  sky.colorSpace = THREE.SRGBColorSpace;
  scene.background = sky;
  const filteredSky = reflectionLighting(renderer);
  scene.environment = filteredSky.texture;
  scene.environmentIntensity = 0.75;
  scene.fog = new THREE.Fog('#8297a9', 4, 14);

  const skylight = new THREE.HemisphereLight(0xc9d6e3, 0x1e2c35, 0.75);
  const key = new THREE.DirectionalLight(0xddedff, 1.15);
  key.position.set(-4.5, 6.8, -3.7);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -3.2, right: 3.2, top: 3.2, bottom: -3.2, near: 4, far: 15 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.009;
  key.shadow.bias = -0.00015;
  key.shadow.radius = 2.7;
  scene.add(skylight, key, key.target);

  const ripples = textureLoader.load(`${import.meta.env.BASE_URL}water-ripples.png`);
  ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping;
  ripples.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const water = new Reflector(waterGeometry(), {
    shader: waterShader,
    clipBias: 0.0001,
    multisample: 0,
    textureWidth: 768,
    textureHeight: 512,
  });
  const mirrorTexture = water.getRenderTarget().texture;
  mirrorTexture.generateMipmaps = true;
  mirrorTexture.minFilter = THREE.LinearMipmapLinearFilter;
  water.name = 'Wind ripples and reflected harbor';
  water.rotation.x = -Math.PI / 2;
  water.material.uniforms.ripples.value = ripples;
  // The hull writes its interior depth before the water reaches the open cockpit.
  water.renderOrder = 2;
  water.frustumCulled = false;
  scene.add(water);

  const uniforms = water.material.uniforms;
  const marks = Array.from({length: 18}, () => new THREE.Vector4());
  uniforms.trail.value = marks;
  let sinceMark = 0, markCount = 0;
  return {
    update(timeSeconds, boat, pile, driving, dt) {
      if (driving.active) {
        sinceMark += dt;
        if (sinceMark >= .20) {
          sinceMark %= .20;
          const mark = marks.pop();
          const heading = boat.rotation.y;
          mark.set(boat.position.x + 2.20*Math.sin(heading), boat.position.z + 2.20*Math.cos(heading), heading, driving.speed);
          marks.unshift(mark);
          markCount = Math.min(markCount + 1, marks.length);
        }
      } else {
        markCount = sinceMark = 0;
      }
      uniforms.trailCount.value = markCount;
      uniforms.trailPhase.value = sinceMark;
      const gx = driving.active ? Math.round(boat.position.x) : 0;
      const gz = driving.active ? Math.round(boat.position.z) : 0;
      uniforms.gridCenter.value.set(gx, gz);
      water.position.set(gx, 0, gz);
      const lightX = driving.active ? boat.position.x : 0;
      const lightZ = driving.active ? boat.position.z : 0;
      key.position.set(lightX - 4.5, 6.8, lightZ - 3.7);
      key.target.position.set(lightX, 0, lightZ);
      water.material.uniforms.pilePosition.value.set(pile.position.x, pile.position.z);
      water.material.uniforms.hullPose.value.set(boat.position.x, boat.position.z, boat.rotation.y);
      water.material.uniforms.waterTime.value = timeSeconds;
      scene.backgroundRotation.y = Math.sin(timeSeconds * 0.003) * 0.016;
      // The near transom is clear and the bow progressively recedes into sea mist.
      const subjectDistance = driving.active ? camera.position.distanceTo(boat.position) : camera.position.length();
      scene.fog.near = Math.max(driving.active ? 4.5 : 0.5, subjectDistance - 0.85);
      scene.fog.far = scene.fog.near + 9.85;
    },
    resize(width, height) {
      const scale = Math.min(0.75, 1024 / Math.max(width, height));
      water.getRenderTarget().setSize(Math.max(2, Math.round(width * scale)), Math.max(2, Math.round(height * scale)));
    },
  };
}
