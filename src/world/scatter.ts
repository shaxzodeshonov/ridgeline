import type { Obstacle } from '../bike/physics.ts';
import { fbm } from '../core/noise.ts';
import { Rng } from '../core/rng.ts';
import { heightAt } from './mountain.ts';
import { smooth } from './surfaces.ts';
import { bounds, createTrailPoint, FIRST_S, LAST_S, toTrail, trailHalfWidth, trailHeading, trailX, trailZ } from './trail.ts';

/**
 * Where every tree and rock stands. The same list gives the pictures and the solid objects,
 * so what you see is what you hit. A fixed seed keeps the mountain the same for everyone.
 */
export type ScatterKind = 'fir' | 'pine' | 'dead' | 'rock';
export interface Scatter {
  kind: ScatterKind;
  /** 0 to 3. */
  variant: number;
  x: number; y: number; z: number;
  scale: number;
  turn: number;
  /** Distance along the trail and from its middle. */
  s: number; away: number;
}

const VIEW = 150;
/** Trunk radius for a tree of scale 1. */
export const TRUNK_RADIUS = 0.17;
/** Rocks reach this far from their middle at scale 1. */
export const ROCK_RADIUS = 0.62;

/** Smaller rocks than this are only for the eye. Solid ones leave room for a mistake. */
const SOLID_ROCK = 0.45;
const SOLID_GAP = 2.6;

/** Share of the spots that hold a tree. */
function treeShare(s: number, away: number, x: number, z: number): number {
  const clump = 0.5 + 0.9 * fbm(x / 34, z / 34, 2);
  const ridge = 0.035;
  const forest = 0.62;
  const valley = 0.4;
  const night = 0.36;
  let share = ridge + (forest - ridge) * smooth((s - 520) / 110);
  share += (valley - share) * smooth((s - 1180) / 80);
  share += (night - share) * smooth((s - 1860) / 80);
  return share * clump * (away > 60 ? 0.6 : 1);
}

function build(): Scatter[] {
  const list: Scatter[] = [];
  const rng = new Rng(2026);
  const point = createTrailPoint();
  // Trees on a loose grid, so they never stand inside each other.
  const step = 5.2;
  for (let z = bounds.maxZ + VIEW; z > bounds.minZ - VIEW; z -= step) {
    for (let x = bounds.minX - VIEW; x < bounds.maxX + VIEW; x += step) {
      const px = x + rng.range(-2, 2);
      const pz = z + rng.range(-2, 2);
      const chance = rng.next();
      const kindRoll = rng.next();
      const variant = Math.floor(rng.range(0, 4));
      const size = rng.next();
      const turn = rng.range(0, Math.PI * 2);
      const place = nearest(px, pz, point);
      const side = Math.abs(place.away);
      if (side > VIEW || side < trailHalfWidth(place.s) + 2.2) continue;
      // Young trees stand closer to the trail than old ones.
      const close = smooth((side - 5) / 10);
      if (chance > treeShare(place.s, side, px, pz) * (0.45 + 0.55 * close)) continue;
      const open = 1 - smooth((place.s - 520) / 110);
      const kind = kindRoll < 0.07 + 0.25 * open ? 'dead' : kindRoll < 0.34 ? 'pine' : 'fir';
      const scale = (0.45 + 0.75 * size) * (0.55 + 0.45 * close) * (1 - 0.45 * open);
      list.push({ kind, variant, x: px, y: heightAt(px, pz), z: pz, scale, turn, s: place.s, away: side });
    }
  }
  // Rocks: most of them beside the trail, where they give a feeling of speed.
  for (let s = FIRST_S + 10; s < LAST_S - 6; s += 2.1) {
    const rocky = s < 600 ? 0.5 : s < 1200 ? 0.22 : s < 1900 ? 0.26 : 0.75;
    for (let i = 0; i < 2; i++) {
      const roll = rng.next();
      const variant = Math.floor(rng.range(0, 4));
      const spread = rng.next();
      const size = rng.next();
      const turn = rng.range(0, Math.PI * 2);
      const right = rng.next() < 0.5 ? -1 : 1;
      if (roll > rocky) continue;
      const scale = 0.25 + 1.5 * size ** 4 + 0.35 * size;
      const d = right * (trailHalfWidth(s) + (scale > SOLID_ROCK ? SOLID_GAP : 0.75) + scale * ROCK_RADIUS + 16 * spread * spread);
      const h = trailHeading(s);
      const x = trailX(s) + Math.cos(h) * d;
      const z = trailZ(s) - Math.sin(h) * d;
      const place = nearest(x, z, point);
      // A tight corner can fold the edge back over the trail.
      if (Math.abs(place.away) < trailHalfWidth(place.s) + (scale > SOLID_ROCK ? SOLID_GAP - 0.25 : 0.5) + scale * ROCK_RADIUS) continue;
      list.push({ kind: 'rock', variant, x, y: heightAt(x, z) - 0.12 * scale, z, scale, turn, s: place.s, away: Math.abs(place.away) });
    }
  }
  return list;
}

const spot = { s: 0, away: 0 };
/** Nearest trail distance, exact close by and measured to 20 m steps further out. */
function nearest(x: number, z: number, point: ReturnType<typeof createTrailPoint>): typeof spot {
  toTrail(x, z, point);
  if (point.near) {
    spot.s = point.s;
    spot.away = point.d;
    return spot;
  }
  spot.away = Infinity;
  for (let s = FIRST_S; s <= LAST_S; s += 20) {
    const away = Math.hypot(x - trailX(s), z - trailZ(s));
    if (away < spot.away) { spot.away = away; spot.s = s; }
  }
  return spot;
}

export const scatter: readonly Scatter[] = build();

/** Things further from the trail than this can never be reached at speed. */
const SOLID_REACH = 30;

export function makeObstacles(): Obstacle[] {
  return scatter.filter((o) => o.away < SOLID_REACH && (o.kind !== 'rock' || o.scale > SOLID_ROCK)).map((o) => {
    const half = o.kind === 'rock' ? ROCK_RADIUS * o.scale * 0.8 : TRUNK_RADIUS * o.scale;
    return { x: o.x, z: o.z, halfX: half, halfY: o.kind === 'rock' ? half * 0.75 : 2, halfZ: half, heading: o.turn };
  });
}
