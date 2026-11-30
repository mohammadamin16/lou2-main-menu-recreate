import * as THREE from 'three';
import './style.css';
import { createBoat } from './boat.js';
import { createEnvironment, waterHeight } from './environment.js';
import { createMotor, createMooring } from './fixtures.js';
import { createLens } from './lens.js';
import { createSoundscape } from './sound.js';

const stage = document.querySelector('#stage');
const prompt = document.querySelector('#prompt');
const status = document.querySelector('#status');
const canvas = document.querySelector('#sea');
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const ambience = createSoundscape();
let listening = false;

function setListening(value) {
  if (value === listening) return;
  listening = value;
  stage.classList.toggle('listening', value);
  prompt.inert = value;
  if (value) prompt.blur();
  status.textContent = value ? 'Scene playing. Press Escape or tap to return.' : '';
  void ambience.setPlaying(value).catch(() => {});
}

stage.addEventListener('click', () => setListening(!listening));
window.addEventListener('keydown', event => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
      ['Tab', 'Shift', 'Alt', 'Control', 'Meta'].includes(event.key)) return;
  if (event.key === 'Escape') setListening(false);
  else if (!listening) {
    event.preventDefault();
    setListening(true);
  }
});

function startScene() {
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(25.09, 16 / 9, .07, 230);
  const environment = createEnvironment(renderer, scene, camera);
  const lens = createLens(renderer, camera);

  const boat = new THREE.Group();
  const hull = createBoat();
  hull.scale.y = .775;
  const motor = createMotor();
  motor.position.y -= .097;
  boat.add(hull, motor);
  scene.add(boat);
  const mooring = createMooring();
  mooring.group.position.set(1.033, 0, 2.289);
  scene.add(mooring.group);

  let width = 0;
  let height = 0;
  let pixelRatio = 0;
  function resize() {
    const newWidth = stage.clientWidth, newHeight = stage.clientHeight;
    const ratio = Math.min(devicePixelRatio, 1.8, Math.sqrt(2700000 / (newWidth * newHeight)));
    if (width === newWidth && height === newHeight && pixelRatio === ratio) return;
    width = newWidth;
    height = newHeight;
    pixelRatio = ratio;
    const aspect = width / height;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = aspect;
    // Reframe the same camera for narrow screens so the transom and pile stay together.
    const designAspect = 16 / 9;
    const compact = Math.max(0, 1 - aspect / designAspect);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(25.09 / 2)) *
      Math.max(1, 1.16 / aspect)));
    camera.position.set(-3.721, 1.415, 8.027);
    const yaw = .3544 + compact * .23;
    const pitch = .08784 + compact * .012;
    camera.rotation.order = 'YXZ';
    camera.rotation.set(-pitch, -yaw, 0);
    camera.updateProjectionMatrix();
    environment.resize(width, height);
    lens.resize();
  }
  resize();

  let time = 6.2;
  let previousFrame = null;
  let frameRequest;
  let lastControllerState = false;
  let needsRender = true;
  let assetsReady = false;
  let hasContext = true;
  let canPollControllers = typeof navigator.getGamepads === 'function';
  function updateController() {
    if (!canPollControllers) return;
    try {
      const pressed = Array.from(navigator.getGamepads()).some(
        controller => controller?.buttons.some(button => button.pressed)
      );
      if (pressed && !lastControllerState) setListening(!listening);
      lastControllerState = pressed;
    } catch {
      // Embedded pages can restrict the Gamepad API through Permissions Policy.
      canPollControllers = false;
    }
  }
  function frame(stamp) {
    const elapsed = previousFrame === null ? 0 : Math.min(.08, (stamp - previousFrame) / 1000);
    previousFrame = stamp;
    if (!motionPreference.matches) time += elapsed;
    if (hasContext && (!motionPreference.matches || needsRender)) {
      // The bow can yaw around the tether while the shorter waves pass under the keel.
      const yaw = -.044 + .030 * Math.sin(time * .34) + .018 * Math.sin(time * .193 + 1);
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const x = -2 * sy + .026 * Math.sin(time * .47);
      const z = .034 * Math.cos(time * .39);
      const surface = (u, v) => waterHeight(x + u * cy + v * sy, z - u * sy + v * cy, time);
      const bow = surface(0, -1.5), stern = surface(0, 1.5);
      const port = surface(-.63, 0), starboard = surface(.63, 0);
      boat.position.set(x, (bow + stern + port + starboard) * .25, z);
      boat.rotation.order = 'YXZ';
      boat.rotation.set(Math.atan2(bow - stern, 3) * .64 + .009 * Math.sin(time * .69),
        yaw, -.022 + Math.atan2(starboard - port, 1.26) * .37);
      mooring.update(time, hull);
      environment.update(time, boat);
      lens.render(scene, time);
      if (assetsReady) canvas.classList.add('live');
      needsRender = false;
    }

    updateController();
    frameRequest = requestAnimationFrame(frame);
  }
  new ResizeObserver(() => { resize(); needsRender = true; }).observe(stage);
  THREE.DefaultLoadingManager.onLoad = () => { assetsReady = true; needsRender = true; };
  canvas.addEventListener('webglcontextlost', () => {
    hasContext = false;
    canvas.classList.remove('live');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    hasContext = true;
    needsRender = true;
  });
  motionPreference.addEventListener('change', () => { needsRender = true; });
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(frameRequest);
    previousFrame = null;
    if (!document.hidden) frameRequest = requestAnimationFrame(frame);
    if (listening) void ambience.setPlaying(!document.hidden).catch(() => {});
  });
  frameRequest = requestAnimationFrame(frame);
}

try {
  startScene();
} catch (error) {
  canvas.hidden = true;
  console.error('Unable to initialize the 3D scene.', error);
}
