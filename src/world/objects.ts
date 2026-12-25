import type { Obstacle } from '../bike/physics.ts';
import { Rng } from '../core/rng.ts';
import { noise2 } from './noise.ts';
import { createTrailPoint, LEAD_IN, lineHeading, lineX, lineZ, locate, SAMPLES, sectionAt, trailBounds } from './trail.ts';

/** Where every tree and rock stands. Physics and graphics use the same list. */
export type Species = 'spruce' | 'pine' | 'snag';
export const SPECIES: readonly Species[] = ['spruce', 'pine', 'snag'];
export interface Tree { x: number; y: number; z: number; species: Species; variant: number; height: number; turn: number; s: number }
export interface Rock { x: number; y: number; z: number; size: number; variant: number; turn: number; s: number }
export interface WorldObjects { trees: Tree[]; rocks: Rock[]; solid: Obstacle[] }

export const TREE_VARIANTS = 4;
export const ROCK_VARIANTS = 3;
/** Nothing solid stands closer to the middle than this. */
export const CLEAR = 5.6;

/** Trees per 100 m² by section, and the share of each kind. */
const DENSITY = [0.18, 2.1, 0.75, 0.9] as const;
const KINDS = [[0.3, 0.6], [0.7, 0.95], [0.45, 0.65], [0.45, 0.7]] as const;

export function makeObjects(heightAt: (x: number, z: number) => number): WorldObjects {
  const rng = new Rng(2026);
  const trees: Tree[] = [];
  const rocks: Rock[] = [];
  const solid: Obstacle[] = [];
  const near = createTrailPoint();
  const step = 4.2;
  const reach = 95;
  // Walks a jittered grid, so trees never stand inside each other.
  const nearest = new Int16Array(Math.ceil((trailBounds.maxZ - trailBounds.minZ + 400) / step)).fill(-1);
  const rowZ = (r: number): number => trailBounds.minZ - 200 + r * step;
  for (let r = 0; r < nearest.length; r++) {
    let best = Infinity;
    for (let i = 0; i < SAMPLES; i += 4) {
      const d = Math.abs(lineZ[i]! - rowZ(r));
      if (d < best) { best = d; nearest[r] = i; }
    }
  }
  for (let r = 0; r < nearest.length; r++) {
    const s = nearest[r]! - LEAD_IN;
    const middle = lineX[nearest[r]!]!;
    const section = sectionAt(s);
    for (let c = -Math.ceil(reach / step) - 12; c <= Math.ceil(reach / step) + 12; c++) {
      const x = middle + (c + rng.range(-0.42, 0.42)) * step;
      const z = rowZ(r) + rng.range(-0.42, 0.42) * step;
      const chance = rng.next();
      const kind = rng.next();
      const [variant, size, turn] = [Math.floor(rng.next() * TREE_VARIANTS), rng.next(), rng.next() * Math.PI * 2];
      // Groups and clearings.
      const group = 0.5 + 1.1 * noise2(x / 24, z / 24, 77);
      if (chance > DENSITY[section]! * 0.176 * Math.max(0, group) * 1.6) continue;
      if (Math.abs(x - middle) > reach && locate(x, z, near) === false && Math.abs(x - middle) > reach + 45) continue;
      if (locate(x, z, near) && Math.abs(near.u) < CLEAR) continue;
      const [spruce, pine] = KINDS[section]!;
      const species: Species = kind < spruce ? 'spruce' : kind < pine ? 'pine' : 'snag';
      const height = species === 'snag' ? 4 + size * 5 : species === 'pine' ? 9 + size * 7 : 7 + size * 11;
      trees.push({ x, y: heightAt(x, z) - 0.15, z, species, variant, height, turn, s });
      if (locate(x, z, near)) solid.push({ x, z, halfX: 0.2, halfY: 2.5, halfZ: 0.2, heading: 0 });
    }
  }
  for (let i = LEAD_IN + 30; i < SAMPLES - 20; i++) {
    const s = i - LEAD_IN;
    const section = sectionAt(s);
    if (rng.next() > (section === 3 ? 0.42 : section === 0 ? 0.24 : 0.12)) continue;
    const side = rng.next() < 0.5 ? -1 : 1;
    const u = side * (CLEAR - 0.6 + rng.next() ** 2 * 22);
    const heading = lineHeading[i]!;
    const x = lineX[i]! + Math.cos(heading) * u;
    const z = lineZ[i]! - Math.sin(heading) * u;
    const size = 0.25 + rng.next() ** 2.5 * (section === 3 ? 1.9 : 1.2);
    if (locate(x, z, near) && Math.abs(near.u) < CLEAR - 0.8 + size * 0.8) continue;
    const turn = rng.next() * Math.PI * 2;
    rocks.push({ x, y: heightAt(x, z), z, size, variant: Math.floor(rng.next() * ROCK_VARIANTS), turn, s });
    if (size > 0.45 && locate(x, z, near)) solid.push({ x, z, halfX: size * 0.7, halfY: size * 0.55, halfZ: size * 0.7, heading: turn });
  }
  return { trees, rocks, solid };
}
