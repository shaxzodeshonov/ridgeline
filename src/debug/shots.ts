import type { BikeSim } from '../bike/physics.ts';
import type { Controls } from '../core/input.ts';

/**
 * A repeatable screenshot: start at a checkpoint, ride with fixed input, then draw once.
 * Open one with ?shot=<name>&seed=1
 */
export interface Shot {
  checkpoint?: number;
  /** Physics steps to run, counted from `after` when that is given. */
  steps: number;
  /** Rides until this is true before counting the steps. */
  after?: (sim: BikeSim) => boolean;
  drive?: (step: number, controls: Controls, sim: BikeSim) => void;
  /** Looks from here instead of from the rider's eyes: position, then the point to look at. */
  from?: readonly [number, number, number, number, number, number];
  /** Looks at the bike from this far away. */
  beside?: readonly [number, number, number];
}

/** Gives up after this many steps, so a shot that never happens cannot hang. */
export const MAX_SHOT_STEPS = 3000;

const hold = (controls: Controls, sim: BikeSim, speed: number): void => {
  controls.throttle = Math.min(1, Math.max(0, 0.12 + (speed - sim.current.speed) * 0.4));
};

export const shots: Readonly<Record<string, Shot>> = {
  'field-overview': { steps: 60, from: [-60, 130, 190, -5, 0, 0] },
  'standing': { steps: 240 },
  'jump-ramp': { checkpoint: 1, steps: 0, after: (sim) => sim.current.z < 8, drive: (_step, c, sim) => hold(c, sim, 15) },
  'jump-air': { checkpoint: 1, steps: 40, after: (sim) => sim.current.airTime > 0, drive: (_step, c, sim) => hold(c, sim, 15) },
  'jump-side': { checkpoint: 1, steps: 40, after: (sim) => sim.current.airTime > 0, drive: (_step, c, sim) => hold(c, sim, 15), beside: [-7, 0.5, -1] },
  'banked-corner': {
    checkpoint: 2,
    steps: 660,
    drive(_step, c, sim) {
      hold(c, sim, 12);
      c.steer = sim.current.z < -96 ? 0.75 : 0;
    },
  },
  'bump-row': { checkpoint: 3, steps: 440, drive: (_step, c, sim) => hold(c, sim, 10) },
  'loose-slide': {
    checkpoint: 4,
    steps: 560,
    drive(_step, c, sim) {
      const sliding = sim.current.z < 76;
      if (sliding) c.throttle = 1;
      else hold(c, sim, 11);
      c.steer = sliding ? 1 : 0;
    },
  },
  'hill-climb': { checkpoint: 6, steps: 420, drive: (_step, c, sim) => hold(c, sim, 10) },
  'crash': {
    checkpoint: 1,
    steps: 50,
    after: (sim) => sim.crashed,
    drive(_step, c, sim) {
      // Full throttle over the big jump, leaning far back.
      c.throttle = 1;
      c.lean = sim.current.airTime > 0.1 ? -1 : 0;
    },
  },
};
