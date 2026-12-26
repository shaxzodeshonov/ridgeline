import { Rng } from '../core/rng.ts';
import type { BikeWorld, Checkpoint, Obstacle } from '../bike/physics.ts';
import { FIELD_LIMIT, heightAt } from './height.ts';
import { surfaceAt } from './surfaces.ts';

/** Keys 1 to 7 jump to these. Heading 0 faces -Z; positive turns left. */
const checkpoints: readonly Checkpoint[] = [
  { name: 'Start and small jump', x: 0, z: 108, heading: 0 },
  { name: 'Big jump', x: 0, z: 38, heading: 0 },
  { name: 'Banked corner', x: 0, z: -48, heading: 0 },
  { name: 'Bump row', x: 44, z: -70, heading: Math.PI },
  { name: 'Loose, mud, roots', x: -55, z: 102, heading: 0 },
  { name: 'Packed, rock, puddle', x: -95, z: 102, heading: 0 },
  { name: 'Hill', x: 55, z: 0, heading: -Math.PI / 2 },
];

function makeObstacles(): Obstacle[] {
  const list: Obstacle[] = [];
  const add = (x: number, z: number, halfX: number, halfY: number, halfZ: number, heading = 0): void => {
    list.push({ x, z, halfX, halfY, halfZ, heading });
  };
  // Slalom posts between the two straights.
  for (let i = 0; i < 7; i++) add(22, 60 - i * 14, 0.15, 0.7, 0.15);
  // A wall to crash into.
  add(-22, -60, 5, 0.8, 0.4);
  // Posts near the edge, to judge speed by. A fixed seed keeps the course the same.
  const rng = new Rng(7);
  for (let i = 0; i < 48; i++) {
    const along = rng.range(-120, 120);
    const across = rng.range(126, 136) * (i % 2 ? 1 : -1);
    const halfY = rng.range(0.6, 2);
    if (i % 4 < 2) add(along, across, 0.2, halfY, 0.2);
    else add(across, along, 0.2, halfY, 0.2);
  }
  return list;
}

export const fieldWorld: BikeWorld = { heightAt, surfaceAt, obstacles: makeObstacles(), checkpoints, isInside: (x, z) => Math.max(Math.abs(x), Math.abs(z)) <= FIELD_LIMIT };
