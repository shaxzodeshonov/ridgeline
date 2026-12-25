import type { BikeSim } from '../bike/physics.ts';
import type { Controls } from '../core/input.ts';
import { clamp } from '../core/vec.ts';
import { config } from '../core/config.ts';
import { weatherAt } from '../weather/weather.ts';
import { surfaceOnTrail } from '../world/mountain.ts';
import { createSurface } from '../world/surfaces.ts';
import { along, createTrailPoint, lineCurve, lineX, lineZ, locate, trailJumps } from '../world/trail.ts';

/** Rides the trail by itself, for `npm run perf`, screenshots and course checks. Not an opponent. */
export class TrailPilot {
  /** Share of the grip it dares to use. */
  daring = 0.62;
  topSpeed = 17;
  s = 0;
  private readonly spot = createTrailPoint();
  private readonly surface = createSurface();

  /** Fastest sensible speed at a place. */
  private speedAt(s: number): number {
    surfaceOnTrail(s, 0, this.surface);
    const curve = Math.abs(along(lineCurve, s));
    let speed = Math.min(this.topSpeed, Math.sqrt((this.daring * this.surface.grip * 9.81) / Math.max(1e-4, curve)));
    for (const j of trailJumps) if (s > j.s - 4 && s < j.s + j.ramp) speed = Math.min(speed, 12);
    return speed;
  }

  drive(sim: BikeSim, controls: Controls): void {
    const state = sim.current;
    if (locate(state.x, state.z, this.spot)) this.s = this.spot.s;
    const ahead = this.s + 3 + state.speed * 0.55;
    const dx = along(lineX, ahead) - state.x;
    const dz = along(lineZ, ahead) - state.z;
    const moving = Math.hypot(state.vx, state.vz) > 1;
    const vx = moving ? state.vx : -2 * (state.qx * state.qz + state.qw * state.qy);
    const vz = moving ? state.vz : -(1 - 2 * (state.qx * state.qx + state.qy * state.qy));
    const turn = Math.atan2(vx * dz - vz * dx, vx * dx + vz * dz);
    const curve = (2 * Math.sin(turn)) / Math.max(5, Math.hypot(dx, dz));
    controls.steer = clamp(Math.atan((curve * state.speed * state.speed) / 9.81) * 1.35 + (state.speed < 3 ? turn : 0), -1, 1);
    // Leans against the wind, as a rider would.
    const gust = weatherAt(this.s).wind * 0.6 * config.weather.windLeanDeg;
    controls.steer = clamp(controls.steer - gust / config.steering.maxLeanDeg, -1, 1);
    // Slows down in time for whatever comes in the next few seconds.
    let speed = this.speedAt(this.s);
    for (let d = 4; d < 44; d += 4) {
      surfaceOnTrail(this.s + d, 0, this.surface);
      const brake = this.surface.grip * 9.81 * 0.4;
      speed = Math.min(speed, Math.sqrt(this.speedAt(this.s + d) ** 2 + 2 * brake * d));
    }
    const error = speed - state.speed;
    // Eases off when the wheel only spins.
    const grip = clamp(1.6 - state.rearSlip * 0.22, 0.45, 1);
    controls.throttle = clamp(0.12 + error * 0.4, 0, 1) * grip;
    controls.frontBrake = error < -1 ? clamp(-error * 0.2, 0, 0.5) : 0;
    controls.rearBrake = 0;
    controls.lean = 0;
  }
}
