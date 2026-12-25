import { config } from '../core/config.ts';
import type { Controls } from '../core/input.ts';

/** Phase 0 stand-in for the bike. Imports no Three.js, like the real physics. */
export interface CubeState {
  x: number;
  z: number;
  /** Radians around the up axis. 0 faces -Z; positive turns left. */
  heading: number;
  speed: number;
}

export class CubeSim {
  readonly previous: CubeState = { x: 0, z: 0, heading: 0, speed: 0 };
  readonly current: CubeState = { x: 0, z: 0, heading: 0, speed: 0 };
  /** Drives a circle by itself until the player touches a control. */
  auto = true;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.auto = true;
    this.current.x = 0;
    this.current.z = 0;
    this.current.heading = 0;
    this.current.speed = config.cube.autoSpeed;
    // Both states move together, so the reset is not smeared by interpolation.
    Object.assign(this.previous, this.current);
  }

  step(controls: Controls, dt: number): void {
    if (controls.restart || controls.checkpoint) {
      this.reset();
      return;
    }
    const { current, previous } = this;
    const c = config.cube;
    previous.x = current.x;
    previous.z = current.z;
    previous.heading = current.heading;
    previous.speed = current.speed;

    const brake = Math.max(controls.frontBrake, controls.rearBrake);
    if (controls.throttle > 0 || brake > 0 || controls.steer !== 0) this.auto = false;

    let steer = controls.steer;
    if (this.auto) {
      steer = c.autoSteer;
      current.speed = c.autoSpeed;
    } else {
      current.speed += (controls.throttle * c.acceleration - current.speed * c.drag) * dt;
      current.speed = Math.max(0, current.speed - brake * c.brakeDeceleration * dt);
      current.speed = Math.min(c.maxSpeed, current.speed);
    }

    // No turning on the spot.
    const turnScale = Math.min(1, current.speed / 4);
    current.heading -= steer * c.turnRate * turnScale * dt;
    const limit = c.areaHalfSize;
    current.x = clamp(current.x - Math.sin(current.heading) * current.speed * dt, limit);
    current.z = clamp(current.z - Math.cos(current.heading) * current.speed * dt, limit);
  }

  /** Writes the state between the last two steps into `out`. */
  interpolate(alpha: number, out: CubeState): void {
    const { previous: a, current: b } = this;
    out.x = a.x + (b.x - a.x) * alpha;
    out.z = a.z + (b.z - a.z) * alpha;
    out.heading = a.heading + (b.heading - a.heading) * alpha;
    out.speed = a.speed + (b.speed - a.speed) * alpha;
  }
}

function clamp(value: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, value));
}
