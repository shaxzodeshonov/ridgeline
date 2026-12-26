import type { BikeSim } from '../bike/physics.ts';
import { config, PHYSICS_DT } from '../core/config.ts';
import type { Controls } from '../core/input.ts';
import { clamp } from '../core/vec.ts';
import { surfaceAt } from '../world/mountain.ts';
import { createSurface, smooth } from '../world/surfaces.ts';
import { createTrailPoint, toTrail, trailBend, trailHalfWidth, trailHeading, trailHeight, trailX, trailZ } from '../world/trail.ts';

/** Physics steps between two looks at the corners ahead. */
const LOOK_EVERY = 6;
/** Seconds the edge keeps helping after the last time the player steered. */
const STEERED = 3;
/** Metres the help stays away from the edge of the trail. */
const EDGE = 1.1;

/**
 * Helps the player stay on the trail: follows its bends, softens the steering and slows down
 * for corners. The player still picks the line and the pace, and `config.help.amount` 0 turns it off.
 */
export class RideHelp {
  private readonly at = createTrailPoint();
  private readonly ground = createSurface();
  private safeSpeed = Infinity;
  private wait = 0;
  private steered = 0;

  /** Changes `controls` before the bike reads them. */
  step(sim: BikeSim, controls: Controls): void {
    const { amount, follow, soften, edgeGuard, wayBack, offTrailSpeed, cornerGrip, brake } = config.help;
    const { at } = this;
    const s = sim.current;
    toTrail(s.x, s.z, at);
    if (amount <= 0 || !at.near || sim.crashed || !sim.grounded || s.speed < 2) return;
    // Someone who rides back up the trail wants to.
    const h = trailHeading(at.s);
    if (-Math.sin(h) * s.vx - Math.cos(h) * s.vz < 0.3 * s.speed) return;

    // The place the bike would reach by keeping to its own side of the trail.
    const ahead = at.s + 5 + s.speed * 0.6;
    const room = Math.max(0, trailHalfWidth(ahead) - EDGE);
    const side = clamp(at.d, -room, room) * 0.9;
    const there = trailHeading(ahead);
    const dx = trailX(ahead) + Math.cos(there) * side - s.x;
    const dz = trailZ(ahead) - Math.sin(there) * side - s.z;
    const turn = Math.atan2(s.vx * dz - s.vz * dx, s.vx * dx + s.vz * dz);
    const curve = (2 * Math.sin(turn)) / Math.max(5, Math.hypot(dx, dz));
    const lean = Math.atan((curve * s.speed * s.speed) / 9.81) / (config.steering.maxLeanDeg * Math.PI / 180);
    // Near the edge, steering further out does less and the way back pulls harder.
    const drift = Math.cos(h) * s.vx - Math.sin(h) * s.vz;
    const soon = at.d + drift * 0.7;
    // Only for someone who is steering, or the bike would ride down by itself.
    if (Math.abs(controls.steer) > 0.2) this.steered = STEERED;
    else this.steered = Math.max(0, this.steered - PHYSICS_DT);
    const outside = smooth(this.steered) * smooth((Math.abs(soon) - trailHalfWidth(at.s) + EDGE + 1) / 2) * edgeGuard * amount;
    const player = controls.steer * (1 - soften * amount) * (controls.steer * soon > 0 ? 1 - outside : 1);
    const pull = follow + (wayBack - follow) * outside;
    controls.steer = clamp(player + lean * pull * amount, -1, 1);

    if (--this.wait <= 0) {
      this.wait = LOOK_EVERY;
      this.safeSpeed = this.fastest(at.s, sim.conditions.grip * cornerGrip * 9.81);
    }
    const beside = Math.abs(at.d) > trailHalfWidth(at.s) + 0.5;
    const over = s.speed - (beside ? Math.min(this.safeSpeed, offTrailSpeed) : this.safeSpeed);
    if (over <= -1) return;
    controls.throttle *= 1 - amount * smooth(over + 1);
    controls.frontBrake = Math.max(controls.frontBrake, amount * clamp(over * brake, 0, 0.6));
  }

  /** Fastest speed that still lets the bike slow down for everything in the next 50 m. */
  private fastest(here: number, grip: number): number {
    let best = Infinity;
    for (let far = 0; far < 50; far += 3) {
      const s = here + far;
      surfaceAt(trailX(s), trailZ(s), this.ground);
      const hold = this.ground.grip * grip;
      const slope = (trailHeight(s) - trailHeight(s + 4)) / 4;
      const braking = Math.max(0.8, hold * 0.6 - slope * 9.81);
      best = Math.min(best, Math.sqrt(hold / Math.max(0.002, Math.abs(trailBend(s))) + 2 * braking * far));
    }
    return best;
  }
}
