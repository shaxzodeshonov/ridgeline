import type { Controls } from '../core/input.ts';

/**
 * A repeatable screenshot: run `steps` physics steps with fixed input, then draw once.
 * Open one with ?shot=<name>&seed=1
 */
export interface Shot {
  steps: number;
  /** Changes `controls` for this step. Leave out to let the scene run by itself. */
  drive?: (step: number, controls: Controls) => void;
}

export const shots: Readonly<Record<string, Shot>> = {
  'cube-start': { steps: 0 },
  'cube-auto': { steps: 360 },
  'cube-driven': {
    steps: 300,
    drive(step, controls) {
      controls.throttle = 1;
      controls.steer = step > 150 ? 0.6 : 0;
    },
  },
};
