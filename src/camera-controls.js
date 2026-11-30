import { MathUtils, Matrix4, Quaternion, Vector2, Vector3 } from 'three';

// Orbit the middle of the skiff, preserving the off-centre title composition.
export function createCameraControls(camera, stage) {
  const pivot = new Vector3(0, .45, 0);
  const homeOffset = new Vector3(-3.721, 1.415, 8.027).sub(pivot);
  const up = new Vector3(0, 1, 0);
  const chasePosition = new Vector3(), lookPoint = new Vector3();
  const lookMatrix = new Matrix4(), orientation = new Quaternion();
  // x is the orbit angle in radians; y is the change in distance in metres.
  const target = new Vector2();
  const current = new Vector2();
  let homeYaw = 0, homePitch = 0, following = false, atHelm = false;
  let pointerId = null;
  const lastPointer = new Vector2();
  let dragged = false;

  function move(orbit, dolly) {
    target.x = MathUtils.clamp(target.x + orbit, -.27, .27);
    target.y = MathUtils.clamp(target.y + dolly, -1.25, 1.6);
  }

  stage.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    dragged = false;
    if (event.pointerType === 'touch') return;
    pointerId = event.pointerId;
    lastPointer.set(event.clientX, event.clientY);
  });
  window.addEventListener('pointermove', event => {
    if (event.pointerId !== pointerId) return;
    const dx = event.clientX - lastPointer.x, dy = event.clientY - lastPointer.y;
    if (!dragged) {
      if (Math.hypot(dx, dy) < 5) return;
      dragged = true;
      stage.setPointerCapture(pointerId);
      stage.classList.add('orbiting');
    }
    lastPointer.set(event.clientX, event.clientY);
    move(-dx * .0014, -dy * .005);
  });
  function endDrag() {
    if (pointerId !== null && stage.hasPointerCapture(pointerId)) stage.releasePointerCapture(pointerId);
    pointerId = null;
    stage.classList.remove('orbiting');
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    window.addEventListener(type, event => { if (event.pointerId === pointerId) endDrag(); });
  }
  window.addEventListener('blur', endDrag);
  // A drag also ends in a browser click; only a deliberate click toggles sound.
  stage.addEventListener('click', event => {
    if (!dragged || event.detail === 0) return;
    dragged = false;
    event.stopImmediatePropagation();
  }, true);

  stage.addEventListener('wheel', event => {
    if (event.metaKey || event.altKey) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
    const dx = event.deltaX * unit, dy = event.deltaY * unit;
    if (event.shiftKey || Math.abs(dx) > Math.abs(dy)) move((dx || dy) * .0014, 0);
    else move(0, dy * (event.ctrlKey ? .025 : .004));
  }, { passive: false });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') target.set(0, 0);
  });

  function apply() {
    camera.position.copy(homeOffset).applyAxisAngle(up, current.x);
    camera.position.setLength(homeOffset.length() + current.y).add(pivot);
    camera.rotation.set(homePitch, homeYaw + current.x, 0, 'YXZ');
  }

  return {
    setFraming(pitch, yaw) {
      homeYaw = yaw;
      homePitch = pitch;
      if (!following) apply();
    },
    update(seconds, boat, riding, onboard) {
      const changed = !current.equals(target) || following !== riding;
      const switchSeat = onboard !== atHelm;
      following = riding;
      atHelm = onboard;
      if (!changed && !riding) return false;
      current.lerp(target, 1 - Math.exp(-14 * seconds));
      if (current.distanceToSquared(target) < 1e-9) current.copy(target);
      if (riding) {
        const angle = boat.rotation.y;
        if (onboard) {
          // Sit just forward of the outboard at tiller height. Keep the eye
          // attached to the seat and allow a little head movement with the mouse.
          chasePosition.set(-.28, 1.06, 1.44 + current.y*.16)
            .applyQuaternion(boat.quaternion).add(boat.position);
          camera.position.copy(chasePosition);
          lookPoint.set(.15, -.36, -4.5).applyAxisAngle(up, angle + current.x*1.8).add(camera.position);
        } else {
          chasePosition.set(-.75, 2.65, 8.0).applyAxisAngle(up, angle + current.x);
          chasePosition.setLength(chasePosition.length() + current.y).add(boat.position);
          camera.position.lerp(chasePosition, switchSeat ? 1 : 1 - Math.exp(-4.2 * seconds));
          lookPoint.set(0, .40, -.68).applyAxisAngle(up, angle).add(boat.position);
        }
        lookMatrix.lookAt(camera.position, lookPoint, up);
        orientation.setFromRotationMatrix(lookMatrix);
        camera.quaternion.slerp(orientation, switchSeat ? 1 : 1 - Math.exp(-5 * seconds));
      } else {
        apply();
      }
      return true;
    },
  };
}
