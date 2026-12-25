import type { BikeSim } from '../bike/physics.ts';
import type { Controls } from '../core/input.ts';
import { clamp } from '../core/vec.ts';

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
