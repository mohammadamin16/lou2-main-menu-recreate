import { MathUtils } from 'three';
import { waterHeight } from './environment.js';

export const helmKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);

export class BoatDrive {
  constructor(boat, pile) {
    this.boat = boat;
    this.pile = pile;
    this.keys = new Set();
    this.stop();
  }

  start() {
    this.heading = this.boat.rotation.y;
    this.active = true;
  }

  stop() {
    this.keys.clear();
    this.active = false;
    this.speed = 0;
    this.steering = 0;
    this.velocityX = 0;
    this.velocityZ = 0;
  }

  update(dt, time) {
    const { boat, keys } = this;
    const throttle = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
    const helm = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    this.steering = MathUtils.damp(this.steering, helm, 5, dt);
    const requestedSpeed = throttle > 0 ? 5.1 : throttle * 1.75;
    const braking = throttle * this.speed < 0;
    this.speed = MathUtils.damp(this.speed, requestedSpeed, braking ? 1.7 : throttle ? .94 : .53, dt);
    if (!throttle && Math.abs(this.speed) < .016) this.speed = 0;
    // The outboard steers by thrust. Reversing reverses the turn, and a neutral
    // boat cannot spin on the spot; some sideways momentum survives a turn.
    const yawRate = -this.steering * Math.tanh(this.speed * .76) * .86;
    this.heading += yawRate * dt;
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    this.velocityX = MathUtils.damp(this.velocityX, -s * this.speed, 2.9, dt);
    this.velocityZ = MathUtils.damp(this.velocityZ, -c * this.speed, 2.9, dt);
    const p = boat.position;
    p.x += this.velocityX * dt;
    p.z += this.velocityZ * dt;

    // Keep the timber pile outside the keel's capsule, including when backing up.
    const dx = this.pile.position.x - p.x, dz = this.pile.position.z - p.z;
    const station = MathUtils.clamp(dx * s + dz * c, -1.64, 1.66);
    const nx = dx - station * s, nz = dz - station * c;
    const separation = Math.hypot(nx, nz);
    if (separation < .84) {
      const normalX = separation > .0001 ? nx / separation : c;
      const normalZ = separation > .0001 ? nz / separation : -s;
      p.x -= normalX * (.84 - separation);
      p.z -= normalZ * (.84 - separation);
      const inward = Math.max(0, this.velocityX * normalX + this.velocityZ * normalZ);
      this.velocityX -= normalX * inward;
      this.velocityZ -= normalZ * inward;
      this.speed *= Math.exp(-3 * dt);
    }

    const sample = (u, v) => waterHeight(p.x + c*u + s*v, p.z - s*u + c*v, time);
    const bow = sample(0, -1.58), stern = sample(0, 1.58);
    const port = sample(-.66, 0), starboard = sample(.66, 0);
    p.y = MathUtils.damp(p.y, (bow + stern + port + starboard) / 4 - .025, 5, dt);
    const pitch = (bow - stern) / 3.16 + Math.max(this.speed, 0) * .008;
    const roll = (starboard - port) / 1.32 + yawRate * this.speed * .023;
    boat.rotation.set(MathUtils.damp(boat.rotation.x, pitch, 4, dt), this.heading,
      MathUtils.damp(boat.rotation.z, roll, 3.5, dt));
  }
}
