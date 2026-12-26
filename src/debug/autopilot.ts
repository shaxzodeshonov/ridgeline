import type { BikeSim } from '../bike/physics.ts';
import type { Controls } from '../core/input.ts';
import { clamp } from '../core/vec.ts';
import { createSurface } from '../world/surfaces.ts';
import { surfaceAt } from '../world/mountain.ts';
import { createTrailPoint, toTrail, trailBend, trailHeight, trailX, trailZ, TRAIL_LENGTH } from '../world/trail.ts';

interface Waypoint { x: number; z: number; speed: number }

/** One lap of the test field: both jumps, the banked corner, the bump row, then every surface. */
const LAP: readonly Waypoint[] = [
  { x: 0, z: 60, speed: 14 }, { x: 0, z: 10, speed: 15 }, { x: 0, z: -40, speed: 17 },
  { x: 0, z: -95, speed: 13 }, { x: 7, z: -114, speed: 12 }, { x: 22, z: -120, speed: 12 },
  { x: 37, z: -114, speed: 12 }, { x: 44, z: -95, speed: 12 }, { x: 44, z: -55, speed: 11 },
  { x: 44, z: 0, speed: 10 }, { x: 44, z: 50, speed: 14 }, { x: 36, z: 78, speed: 11 },
  { x: 10, z: 92, speed: 11 }, { x: -30, z: 96, speed: 13 }, { x: -52, z: 88, speed: 10 },
  { x: -55, z: 60, speed: 10 }, { x: -55, z: 0, speed: 8 }, { x: -55, z: -60, speed: 10 },
  { x: -62, z: -95, speed: 9 }, { x: -80, z: -105, speed: 9 }, { x: -95, z: -92, speed: 9 },
  { x: -95, z: -60, speed: 9 }, { x: -95, z: 0, speed: 11 }, { x: -95, z: 60, speed: 12 },
  { x: -80, z: 105, speed: 10 }, { x: -40, z: 116, speed: 12 }, { x: -12, z: 114, speed: 10 }, { x: 0, z: 96, speed: 10 },
];

/** Rides laps by itself, for `npm run perf`, screenshots and course checks. Not an opponent. */
export class Autopilot {
  target = 0;
  laps = 0;

  drive(sim: BikeSim, controls: Controls): void {
    const s = sim.current;
    let goal = LAP[this.target]!;
    let dx = goal.x - s.x;
    let dz = goal.z - s.z;
    if (Math.hypot(dx, dz) < 9) {
      this.target++;
      if (this.target === LAP.length) {
        this.target = 0;
        this.laps++;
      }
      goal = LAP[this.target]!;
      dx = goal.x - s.x;
      dz = goal.z - s.z;
    }
    // Turn from the direction of travel to the goal, positive to the right.
    const moving = Math.hypot(s.vx, s.vz) > 1;
    const vx = moving ? s.vx : 2 * (s.qx * s.qz + s.qw * s.qy) * -1;
    const vz = moving ? s.vz : -(1 - 2 * (s.qx * s.qx + s.qy * s.qy));
    const turn = Math.atan2(vx * dz - vz * dx, vx * dx + vz * dz);
    // Curve that would reach the goal, turned into the lean it needs.
    const curve = (2 * Math.sin(turn)) / Math.max(6, Math.hypot(dx, dz));
    const lean = Math.atan((curve * s.speed * s.speed) / 9.81);
    controls.steer = clamp(lean * 1.4, -1, 1);
    const error = goal.speed - s.speed;
    controls.throttle = clamp(0.12 + error * 0.4, 0, 1);
    controls.frontBrake = error < -1.5 ? 0.35 : 0;
    controls.rearBrake = 0;
    controls.lean = 0;
  }
}

/** Steers from the way the bike moves towards a point. */
function steerTo(sim: BikeSim, controls: Controls, x: number, z: number): void {
  const s = sim.current;
  const dx = x - s.x;
  const dz = z - s.z;
  const moving = Math.hypot(s.vx, s.vz) > 1;
  const vx = moving ? s.vx : -2 * (s.qx * s.qz + s.qw * s.qy);
  const vz = moving ? s.vz : -(1 - 2 * (s.qx * s.qx + s.qy * s.qy));
  const turn = Math.atan2(vx * dz - vz * dx, vx * dx + vz * dz);
  const curve = (2 * Math.sin(turn)) / Math.max(5, Math.hypot(dx, dz));
  controls.steer = clamp(Math.atan((curve * s.speed * s.speed) / 9.81) * 1.4, -1, 1);
}

/** Rides the whole mountain. `skill` is the share of the grip it dares to use. */
export class TrailPilot {
  readonly at = createTrailPoint();
  skill = 0.62;
  topSpeed = 22;
  private readonly ground = createSurface();
  private ease = 1;

  drive(sim: BikeSim, controls: Controls): void {
    const s = sim.current;
    toTrail(s.x, s.z, this.at);
    const here = this.at.near ? this.at.s : 0;
    const speed = Math.max(0, s.speed);
    const aim = here + 6 + speed * 0.5;
    steerTo(sim, controls, trailX(aim), trailZ(aim));
    // Fastest speed that still lets it slow down for everything in the next 60 m.
    let target = this.topSpeed;
    for (let ahead = 0; ahead < 60; ahead += 3) {
      const at = here + ahead;
      surfaceAt(trailX(at), trailZ(at), this.ground);
      const grip = this.ground.grip * sim.conditions.grip * this.skill * 9.81;
      const corner = Math.sqrt(grip / Math.max(0.002, Math.abs(trailBend(at))));
      const slope = (trailHeight(at) - trailHeight(at + 4)) / 4;
      const braking = Math.max(0.8, grip * 0.7 - slope * 9.81);
      target = Math.min(target, Math.sqrt(corner * corner + 2 * braking * ahead));
    }
    if (here > TRAIL_LENGTH + 15) target = 0;
    const error = target - speed;
    // Backs off when the rear wheel only digs.
    this.ease += (clamp(1.5 - 0.35 * s.rearSlip, 0.25, 1) - this.ease) * 0.05;
    controls.throttle = clamp(0.08 + error * 0.35, 0, 1) * this.ease;
    controls.frontBrake = error < -0.7 ? clamp(-error * 0.22, 0.1, 0.7) : 0;
    controls.rearBrake = error < -1.5 ? 0.4 : 0;
    controls.lean = s.airTime > 0.1 ? clamp((s.pitch + 0.12) * 2, -1, 1) : 0;
  }

}
