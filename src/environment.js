import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

// Amplitude (metres), wave number in X and Z (radians/metre), angular speed, phase.
// The long swell travels across the bow; shorter cross seas break up the crests.
const waves = [
  [0.062, -0.59, 1.21, 0.91, 1.45],
  [0.048, -0.71, 2.08, 1.06, 0.11],
  [0.026, -1.36, 2.98, 1.39, 4.18],
  [0.012, 1.97, 2.28, 1.34, 2.03],
  [0.012, -1.09, 5.69, 1.53, 1.93],
  [0.009, -3.42, 6.73, 1.77, 0.47],
  [0.006, 2.08, 9.13, 1.94, 4.67],
  [0.0035, -6.34, 10.41, 2.19, 0.78],
];

export function waterHeight(x, z, timeSeconds) {
  let height = 0;
  for (const [amplitude, kx, kz, speed, phase] of waves) {
    height += amplitude * Math.sin(kx * x + kz * z - speed * timeSeconds + phase);
  }
  return height;
}

// Use the same spectrum on the CPU for the boat and on the GPU for the water mesh.
const waveEquations = waves.map(([a, x, z, speed, phase]) => `
    wave(surface, p, vec2(${x.toFixed(3)}, ${z.toFixed(3)}), ${a.toFixed(4)}, ${speed.toFixed(3)}, ${phase.toFixed(3)});`).join('');

const waterShader = {
  name: 'Sheltered open water',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: new THREE.Matrix4() },
    waterTime: { value: 0 },
    hullPose: { value: new THREE.Vector3() },
    ripples: { value: null },
    horizon: { value: new THREE.Color('#8297a9') },
  },
  vertexShader: /* glsl */`
    uniform mat4 textureMatrix;
    uniform float waterTime;
    varying vec4 mirrorCoord;
    varying vec3 waterPosition;
    varying vec2 longSlope;

    void wave(inout vec3 surface, vec2 p, vec2 k, float amplitude, float speed, float offset) {
      float phase = dot(k, p) - waterTime * speed + offset;
      surface += vec3(amplitude * sin(phase), amplitude * k * cos(phase));
    }

    void main() {
      vec2 p = vec2(position.x, -position.y);
      vec3 surface = vec3(0.0);
      ${waveEquations}
      vec3 displaced = vec3(position.xy, surface.x);
      waterPosition = (modelMatrix * vec4(displaced, 1.0)).xyz;
      longSlope = surface.yz;
      mirrorCoord = textureMatrix * vec4(displaced, 1.0);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform sampler2D ripples;
    uniform vec3 hullPose;
    uniform vec3 horizon;
    uniform float waterTime;
    varying vec4 mirrorCoord;
    varying vec3 waterPosition;
    varying vec2 longSlope;

    void main() {
      vec2 p = waterPosition.xz;
      vec3 viewRay = normalize(cameraPosition - waterPosition);
      float range = distance(waterPosition.xz, cameraPosition.xz);
      vec2 stretch = p + vec2(sin(p.y * 1.3 + waterTime * 0.17), cos(p.x * 0.7)) * 0.065;
      vec2 fine = texture2D(ripples, stretch * 0.21 + vec2(0.004,-0.018) * waterTime).rg * 2.0 - 1.0;
      vec2 capillary = texture2D(ripples, stretch * 0.75 + vec2(-0.012,0.037) * waterTime).rg * 2.0 - 1.0;
      float resolved = 1.0 - smoothstep(6.0, 15.0, range);
      // Wind passes in patches, leaving smooth slicks between bands of fine chop.
      float breeze = smoothstep(-0.55, 0.68, sin(p.x * 1.93 + p.y * 0.62 + waterTime * .18)
                    * .55 + sin(p.x * .74 - p.y * 1.55 - waterTime * .11) * .45);
      vec2 slope = longSlope + mix(0.075, 0.17, resolved) * mix(.42, 1.15, breeze) * fine
                   + .075 * resolved * breeze * capillary;
      // Small wind waves ride over the long swell. Their changing phases bend
      // individual crests and scatter skylight across the foreground.
      vec2 wind = vec2(-.38,.925);
      vec2 crosswind = vec2(.925,.38);
      float along = dot(wind, p), acrossWind = dot(crosswind, p);
      vec4 angles = along * vec4(10.1,16.9,24.7,43.8)
                  + acrossWind * vec4(2.8,-3.3,9.2,-7.5)
                  - waterTime * vec4(1.6,2.5,3.3,4.6);
      angles += sin(acrossWind * vec4(1.6,2.1,2.6,3.2)
                    + along * vec4(.62,-.5,.94,.43) + waterTime * .39) * 1.42;
      float chop = dot(cos(angles), vec4(.056,.049,.038,.027));
      slope += (wind * chop + crosswind * .31 * dot(sin(angles), vec4(.055,.038,.024,.01)))
                * mix(.5,1.22,breeze) * mix(.28,1.,resolved);
      // The hull interrupts passing swells. Short diffraction ripples break
      // its reflection close to the chines and in the lee of the transom.
      float c = cos(hullPose.z), s = sin(hullPose.z);
      vec2 hull = mat2(c,s,-s,c) * (p - hullPose.xy);
      vec2 nearest = clamp(hull, vec2(-.46,-1.75), vec2(.46,1.80));
      vec2 outward = hull - nearest;
      float radial = max(length(outward), .001);
      vec2 localDir = outward / radial;
      vec2 wakeDir = mat2(c,-s,s,c) * localDir;
      float wakeRange = max(radial - .25, 0.);
      float phase = wakeRange * 27. - waterTime * 3.4
          + 1.9 * sin(hull.y * 3.6 + hull.x * 1.5 - waterTime * .8) + 2. * fine.r;
      float packet = .55 + .45 * sin(wakeRange * 5.8 - waterTime * .83 + hull.y * 1.4);
      slope += wakeDir * (.135 * cos(phase) + .069 * sin(phase * 1.63 - .6 * waterTime))
                  * exp(-wakeRange * 1.35) * packet;
      vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));
      vec3 reflectedRay = reflect(-viewRay, normal);
      float cosView = max(dot(normal, viewRay), 0.0);

      // A facet reflecting another swell sees dark water below the misty skylight.
      float skyVisible = smoothstep(-0.046, 0.102, reflectedRay.y);
      float fresnel = 0.030 + 0.970 * pow(1.0 - cosView, 4.55);
      vec3 deep = vec3(0.0016, 0.0032, 0.0044);
      vec3 reflectionLight = horizon * mix(0.013, 0.76, skyVisible);
      vec3 surface = mix(deep, reflectionLight, fresnel);

      // The mirrored camera captures the transom and mooring pile. Along-sight
      // slope stretches their reflections into strips between the small waves.
      vec2 look = normalize(viewRay.xz);
      vec2 across = vec2(look.y, -look.x);
      vec2 distortion = vec2(dot(slope, across) * 0.090, dot(slope, look) * 0.205);
      vec2 uv = mirrorCoord.xy / mirrorCoord.w;
      vec3 reflectedObject = texture2D(tDiffuse, clamp(uv + distortion, 0.002, 0.998)).rgb;
      vec3 reflectionRatio = clamp(reflectedObject / horizon, 0.008, 1.03);

      // Fog on this stretch of open water is stratified close to the surface.
      // Its near transition follows the grazing ray angle even as the camera drifts.
      float grazing = max(viewRay.y, 0.0);
      vec2 drift = vec2(0.00072, -0.00054) * waterTime;
      float lowMist = texture2D(ripples, p * vec2(0.012, 0.008) + drift).b - 0.5;
      float mistWisps = texture2D(ripples, p * vec2(0.023, 0.009) - drift * 0.3).b - 0.5;
      float fogEdge = 0.024 * lowMist + 0.008 * mistWisps +
                      0.005 * sin(p.x * 0.43 + p.y * 0.18 + waterTime * 0.035);
      float haze = 1.0 - smoothstep(0.069, 0.194, grazing + fogEdge);
      haze = max(haze, smoothstep(15.0, 32.0, range));
      float bank = smoothstep(0.028, 0.070, grazing) * (1.0 - smoothstep(0.11, 0.18, grazing));
      vec3 color = mix(surface, horizon * (1.0 + bank * (0.095 * lowMist + 0.04 * mistWisps)), haze);
      color *= mix(vec3(1.0), reflectionRatio, smoothstep(0.035, 0.12, grazing));
      float keelDistance = length(vec2((p.x - 0.12) / 1.16, p.y / 2.88));
      color *= 0.58 + 0.42 * smoothstep(0.72, 1.30, keelDistance);
      gl_FragColor = vec4(color, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

function waterGeometry() {
  // Fine vertex spacing near the boat, increasing out to the barely visible horizon.
  const geometry = new THREE.PlaneGeometry(2, 2, 158, 158);
  const positions = geometry.getAttribute('position');
  const spread = (v) => v * (6 + 148 * v * v);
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
      const light = 0.019 + sky * (0.41 + silver + 0.16 * Math.max(up, 0));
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
  scene.add(skylight, key);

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
  water.name = 'Wind ripples and reflected harbor';
  water.rotation.x = -Math.PI / 2;
  water.material.uniforms.ripples.value = ripples;
  // The hull writes its interior depth before the water reaches the open cockpit.
  water.renderOrder = 2;
  water.frustumCulled = false;
  scene.add(water);

  return {
    update(timeSeconds, boat) {
      water.material.uniforms.hullPose.value.set(boat.position.x, boat.position.z, boat.rotation.y);
      water.material.uniforms.waterTime.value = timeSeconds;
      scene.backgroundRotation.y = Math.sin(timeSeconds * 0.003) * 0.016;
      // The near transom is clear and the bow progressively recedes into sea mist.
      scene.fog.near = Math.max(0.5, camera.position.length() - 0.85);
      scene.fog.far = scene.fog.near + 8.1;
    },
    resize(width, height) {
      const scale = Math.min(0.75, 1024 / Math.max(width, height));
      water.getRenderTarget().setSize(Math.max(2, Math.round(width * scale)), Math.max(2, Math.round(height * scale)));
    },
  };
}
