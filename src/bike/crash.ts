import { config } from '../core/config.ts';

export type CrashReason = '' | 'object' | 'lean' | 'bad angle' | 'hard landing' | 'rider hit the ground';

const TO_RAD = Math.PI / 180;

/** `lean` is measured from the ground, so a banked corner does not count against the player. */
export function leanCrash(lean: number): CrashReason {
  return Math.abs(lean) > config.crash.leanDeg * TO_RAD ? 'lean' : '';
}

/** `cosAngle` compares the bike's up with the slope's up. `speedInto` is towards the ground. */
export function landingCrash(cosAngle: number, speedInto: number): CrashReason {
  if (speedInto > config.crash.landingSpeed) return 'hard landing';
  if (cosAngle < Math.cos(config.crash.landingAngleDeg * TO_RAD)) return 'bad angle';
  return '';
}

/** Lowest the camera gets, so it never dips into the ground. */
const HEAD_RADIUS = 0.3;
const MAX_SPIN = 7;

/** The rider's head after a crash: thrown off the bike, bouncing and rolling to a stop. */
export class Tumble {
  x = 0; y = 0; z = 0;
  /** Extra rotation of the view, in radians. */
  pitch = 0;
  roll = 0;
  private vx = 0; private vy = 0; private vz = 0;
  private pitchRate = 0;
  private rollRate = 0;

  start(x: number, y: number, z: number, vx: number, vy: number, vz: number, side: number): void {
    this.x = x; this.y = y; this.z = z;
    this.vx = vx * 0.7;
    this.vy = Math.max(vy, 0) + 1.5;
    this.vz = vz * 0.7;
    this.pitch = 0;
    this.roll = 0;
    const speed = Math.hypot(vx, vy, vz);
    this.pitchRate = -Math.min(MAX_SPIN, 1.5 + speed * 0.35);
    this.rollRate = side * Math.min(MAX_SPIN, speed * 0.25);
  }

  step(gravity: number, heightAt: (x: number, z: number) => number, dt: number): void {
    this.vy -= gravity * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;
    const floor = heightAt(this.x, this.z) + HEAD_RADIUS;
    if (this.y < floor) {
      this.y = floor;
      if (this.vy < 0) this.vy *= -0.3;
      const keep = Math.exp(-dt * 4);
      this.vx *= keep;
      this.vz *= keep;
      this.pitchRate *= keep;
      this.rollRate *= keep;
    }
    this.pitch += this.pitchRate * dt;
    this.roll += this.rollRate * dt;
  }
}
