import type { BikeWorld } from '../bike/physics.ts';
import { heightAt, surfaceAt } from './mountain.ts';
import { makeObstacles } from './scatter.ts';
import { createTrailPoint, toTrail, trailCheckpoints, FIRST_S, LAST_S } from './trail.ts';

/** Riding further off than this puts the bike back on the trail. */
const LOST = 38;
const point = createTrailPoint();

export const courseWorld: BikeWorld = {
  heightAt,
  surfaceAt,
  obstacles: makeObstacles(),
  checkpoints: trailCheckpoints,
  isInside(x, z) {
    toTrail(x, z, point);
    return point.near && Math.abs(point.d) < LOST && point.s > FIRST_S + 4 && point.s < LAST_S - 4;
  },
};
