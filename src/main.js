import * as THREE from 'three';
import './style.css';
import { createBoat } from './boat.js';
import { createCameraControls } from './camera-controls.js';
import { BoatDrive, helmKeys } from './driving.js';
import { createEnvironment, waterHeight } from './environment.js';
import { createMotor, createMooring } from './fixtures.js';
import { createSkiffSkylight } from './skylight.js';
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
  stage.classList.toggle('listening', value);
  const riding = stage.classList.contains('riding');
  prompt.inert = value || riding;
  if (value) prompt.blur();
  status.textContent = riding ? 'At the helm. W and S control speed. A and D steer. Escape returns to the mooring.' :
    value ? 'Scene playing. Hold W to cast off. Press Escape or tap to return.' : '';
  if (value === listening) return;
  listening = value;
  void ambience.setPlaying(value).catch(() => {});
}

stage.addEventListener('click', () => setListening(!listening));
window.addEventListener('keydown', event => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
      ['Tab', 'Shift', 'Alt', 'Control', 'Meta'].includes(event.key) ||
      helmKeys.has(event.code) || (event.code === 'KeyC' && stage.classList.contains('riding'))) return;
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
  const cameraControls = createCameraControls(camera, stage);
  const environment = createEnvironment(renderer, scene, camera);
  const lens = createLens(renderer, camera);

  const boat = new THREE.Group();
  const hull = createBoat();
  hull.scale.y = .775;
  const motor = createMotor();
  motor.group.position.y -= .097;
  boat.add(hull, motor.group);
  scene.add(boat);
  const updateSkylight = createSkiffSkylight(boat);
  const mooring = createMooring();
  mooring.group.position.set(1.033, 0, 2.289);
  scene.add(mooring.group);
  const drive = new BoatDrive(boat, mooring.group);

  // The line fixes the starboard aft cleat; the free bow sweeps a much wider arc.
  const cleat = new THREE.Vector3(.620, .364 * hull.scale.y, 2.126);
  const rotatedCleat = new THREE.Vector3();
  boat.rotation.order = 'YXZ';

  function floatBoat(time) {
    const yaw = .006 + .052 * Math.sin(.39 * time - 2.06) + .018 * Math.sin(.20 * time + 1.4);
    const sinYaw = Math.sin(yaw), cosYaw = Math.cos(yaw);
    const anchorX = cleat.x - .035 + .023 * Math.sin(.39 * time - 2.25);
    const anchorZ = cleat.z + .042 + .018 * Math.sin(.46 * time);
    // Average buoyancy over both sides of the hull. The mass of the skiff
    // delays its response, so capillary waves ripple past without rocking it.
    function support(u, v) {
      const du = u - cleat.x, dv = v - cleat.z;
      const x = anchorX + du * cosYaw + dv * sinYaw;
      const z = anchorZ - du * sinYaw + dv * cosYaw;
      return .58 * waterHeight(x, z, time - .27) + .42 * waterHeight(x, z, time - 1.16);
    }
    const bow = (support(-.38, -1.55) + support(.38, -1.55)) / 2;
    const stern = (support(-.58, 1.52) + support(.58, 1.52)) / 2;
    const beamSlope = (support(.65, -.3) - support(-.65, -.3)) / 1.30;
    const pitch = .010 + .49 * Math.atan2(bow - stern, 3.07);
    boat.rotation.set(pitch, yaw, -.036 + .27 * Math.atan(beamSlope));
    rotatedCleat.copy(cleat).applyQuaternion(boat.quaternion);
    const anchorY = cleat.y - .037 + .40 * stern + .13 * bow;
    boat.position.set(anchorX, anchorY, anchorZ).sub(rotatedCleat);
  }

  let width = 0;
  let height = 0;
  let pixelRatio = 0;
  let onboard = false, lastOnboard = false;
  function resize() {
    const newWidth = stage.clientWidth, newHeight = stage.clientHeight;
    const ratio = Math.min(devicePixelRatio, 1.8, Math.sqrt(2700000 / (newWidth * newHeight)));
    if (width === newWidth && height === newHeight && pixelRatio === ratio && onboard === lastOnboard) return;
    lastOnboard = onboard;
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
    const verticalFov = onboard ? 57 : 25.09;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(verticalFov / 2)) *
      Math.max(1, 1.16 / aspect)));
    const yaw = .3544 + compact * .23;
    const pitch = .08784 + compact * .012;
    cameraControls.setFraming(-pitch, -yaw);
    camera.updateProjectionMatrix();
    environment.resize(width, height);
    lens.resize();
  }
  resize();

  let time = 1.8;
  let previousFrame = null;
  let frameRequest;
  let lastControllerState = false;
  let needsRender = true;
  let assetsReady = false;
  let hasContext = true;
  let canPollControllers = typeof navigator.getGamepads === 'function';
  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
    if (event.key === 'Escape' && drive.active) {
      drive.stop();
      onboard = false;
      resize();
      motor.stow();
      ambience.setMotor(false, 0);
      stage.classList.remove('riding');
      setListening(false);
      needsRender = true;
      return;
    }
    if (event.code === 'KeyC' && drive.active && !event.repeat) {
      onboard = !onboard;
      resize();
      status.textContent = onboard ? 'Onboard view.' : 'Chase view.';
      return;
    }
    if (!helmKeys.has(event.code) || !hasContext) return;
    event.preventDefault();
    if (!drive.active) {
      if (event.repeat) return;
      drive.start();
      stage.classList.add('riding');
      setListening(true);
    }
    drive.keys.add(event.code);
  });
  window.addEventListener('keyup', event => drive.keys.delete(event.code));
  window.addEventListener('blur', () => drive.keys.clear());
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
    if (!motionPreference.matches || drive.active) time += elapsed;
    if (drive.active && hasContext) drive.update(elapsed, time);
    const cameraMoved = cameraControls.update(elapsed, boat, drive.active, onboard);
    if (hasContext && (!motionPreference.matches || needsRender || cameraMoved || drive.active)) {
      if (!drive.active) floatBoat(time);
      motor.update(elapsed, drive.active, drive.speed, drive.steering);
      ambience.setMotor(drive.active, drive.speed);
      boat.updateMatrixWorld(true);
      mooring.update(time, hull, !drive.active);
      updateSkylight();
      environment.update(time, boat, mooring.group, drive, elapsed);
      lens.render(scene, time, onboard ? 2.8 : 7.25);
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
    drive.keys.clear();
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
