import type { BikeSim } from '../bike/physics.ts';
import type { Controls } from '../core/input.ts';
import { trailHeading, trailHeight, trailX, trailZ } from '../world/trail.ts';
import { TrailPilot } from './autopilot.ts';

/**
 * A repeatable screenshot: start at a checkpoint, ride with the pilot, then draw once.
 * Open one with ?shot=<name>&seed=1
 */
export interface Shot {
  checkpoint?: number;
  /** Rides until this far along the trail. */
  until: number;
  /** Physics steps to run after that. */
  steps?: number;
  drive?: (step: number, controls: Controls, sim: BikeSim) => void;
  /** Starts wiping the visor when it gets there. */
  wipe?: boolean;
  /** Looks from here instead of from the rider's eyes: position, then the point to look at. */
  from?: readonly [number, number, number, number, number, number];
}

/** Gives up after this many steps, so a shot that never happens cannot hang. */
export const MAX_SHOT_STEPS = 6000;

/** A camera beside the trail at `s`, looking along it. */
function overlook(s: number, right: number, up: number, lookAhead: number): Shot['from'] {
  const h = trailHeading(s);
  const to = s + lookAhead;
  return [trailX(s) + Math.cos(h) * right, trailHeight(s) + up, trailZ(s) - Math.sin(h) * right, trailX(to), trailHeight(to), trailZ(to)];
}

export const shots: Readonly<Record<string, Shot>> = {
  'start': { until: 0, steps: 120 },
  'ridge-ride': { until: 150 },
  'ridge-corner': { until: 262 },
  'ridge-view': { until: 0, steps: 10, from: overlook(120, 9, 7, 90) },
  'forest-ride': { checkpoint: 3, until: 860 },
  'forest-roots': { checkpoint: 4, until: 1090 },
  'mud-ride': { checkpoint: 5, until: 1420 },
  'mud-wipe': { checkpoint: 5, until: 1420, steps: 26, wipe: true },
  'mud-puddles': { checkpoint: 6, until: 1650 },
  'night-ride': { checkpoint: 8, until: 2120 },
  'night-end': { checkpoint: 9, until: 2380 },
};

export const createShotPilot = (): TrailPilot => new TrailPilot();
