import { clamp } from '../core/vec.ts';
import { smooth, type SurfaceName } from './surfaces.ts';

/**
 * The line down the mountain. `s` is the distance ridden in metres, `d` the distance to the
 * right of the middle of the trail. The layout below is level design, not tuning.
 */

export const TRAIL_LENGTH = 2500;
export const CHECKPOINT_EVERY = 250;
/** The trail carries on a little before the start and after the finish. */
const BEFORE = 60;
const AFTER = 90;
export const FIRST_S = -BEFORE;
export const LAST_S = TRAIL_LENGTH + AFTER;

export interface Section {
  name: string;
  from: number;
  to: number;
  base: SurfaceName;
  halfWidth: number;
  /** How the mountain rises to the left and right of the trail, in metres per metre. */
  left: number;
  right: number;
}
export const sections: readonly Section[] = [
  { name: 'Ridge', from: 0, to: 600, base: 'packed', halfWidth: 3.2, left: -0.3, right: -0.24 },
  { name: 'Forest', from: 600, to: 1200, base: 'loose', halfWidth: 2.6, left: -0.26, right: 0.3 },
  { name: 'Mud valley', from: 1200, to: 1900, base: 'mud', halfWidth: 3.3, left: 0.3, right: 0.26 },
  { name: 'Night descent', from: 1900, to: TRAIL_LENGTH, base: 'rock', halfWidth: 2.8, left: 0.55, right: -0.34 },
];

export function sectionAt(s: number): number {
  for (let i = sections.length - 1; i > 0; i--) if (s >= sections[i]!.from) return i;
  return 0;
}

/** [length in metres, turn in degrees (right is positive), slope in percent] */
export type Piece = [number, number, number];
const DESIGNED: readonly Piece[] = [
  // Ridge: long views and open bends to learn the bike.
  [90, 0, -5], [60, 40, -7], [60, 0, -9], [55, -55, -8], [45, 0, -10], [50, 50, -9], [70, 0, -11], [45, -50, -8], [60, 0, -7], [65, 30, -10],
  // Forest: one corner after another.
  [50, 0, -8], [30, -60, -7], [45, 0, -11], [28, 70, -6], [50, 0, -11], [30, -65, -8], [40, 0, -10], [26, 60, -7], [55, 0, -12], [30, -70, -7],
  [35, 0, -9], [26, 65, -6], [60, 0, -11], [32, -50, -8], [63, 20, -9],
  // Mud valley: flatter and wider, because mud slides.
  [60, 0, -7], [50, 50, -5], [70, 0, -4], [45, -60, -5], [60, 0, -6], [55, 65, -4], [80, 0, -5], [45, -55, -5], [55, 0, -7], [50, 55, -4],
  [70, 0, -5], [60, -40, -6],
  // Night descent: steep and tight.
  [45, 0, -9], [26, -65, -8], [35, 0, -13], [26, 75, -7], [45, 0, -14], [24, -70, -8], [50, 0, -12], [26, 65, -8], [40, 0, -14], [24, -75, -7],
  [45, 0, -13], [26, 70, -8], [60, 0, -12], [30, -45, -8], [98, 20, -7],
];

export const DRAFT_KEY = 'ridgeline-trail-draft';
/** The layout from the trail editor, only with ?editor in the address. Workers receive it as their name. */
function readDraft(): readonly Piece[] | null {
  const scope = globalThis as { location?: { search?: string }; document?: unknown; name?: unknown };
  try {
    const editing = scope.document !== undefined && scope.location?.search?.includes('editor');
    const text = editing ? localStorage.getItem(DRAFT_KEY) : scope.document === undefined && typeof scope.name === 'string' ? scope.name : null;
    if (!text?.startsWith('[')) return null;
    const pieces = JSON.parse(text) as Piece[];
    const fits = pieces.every((p) => p.length === 3 && p.every(Number.isFinite)) && pieces.reduce((sum, p) => sum + p[0], 0) === TRAIL_LENGTH;
    return fits ? pieces : null;
  } catch {
    return null;
  }
}
const draft = readDraft();
export const PIECES = draft ?? DESIGNED;
/** What a worker needs to build the same trail. Empty for the normal one. */
export const draftForWorkers = draft ? JSON.stringify(draft) : '';

/** A quick sketch of a layout for the editor's map. */
export function trailPreview(pieces: readonly Piece[]): { x: number; z: number; piece: number }[] {
  const line = [{ x: 0, z: 0, piece: 0 }];
  let [x, z, h] = [0, 0, 0];
  pieces.forEach(([length, turn], piece) => {
    for (let at = 0; at < length; at += 5) {
      const step = Math.min(5, length - at);
      h -= (turn * Math.PI) / 180 * (step / length);
      x -= Math.sin(h) * step;
      z -= Math.cos(h) * step;
      line.push({ x, z, piece });
    }
  });
  return line;
}

export interface TrailJump { s: number; ramp: number; top: number; landing: number; height: number }
export const trailJumps: readonly TrailJump[] = [
  { s: 372, ramp: 8, top: 4, landing: 17, height: 0.95 },
  { s: 492, ramp: 7, top: 3, landing: 14, height: 0.7 },
  { s: 688, ramp: 6, top: 3, landing: 13, height: 0.65 },
  { s: 906, ramp: 7, top: 3, landing: 16, height: 0.8 },
  { s: 1052, ramp: 8, top: 4, landing: 18, height: 1 },
  { s: 1492, ramp: 9, top: 4, landing: 18, height: 0.8 },
];
/** Rows of smooth humps: start, count, distance between them, height. */
export const rollers: readonly { s: number; count: number; spacing: number; height: number }[] = [
  { s: 158, count: 5, spacing: 8, height: 0.32 },
  { s: 762, count: 7, spacing: 4.6, height: 0.24 },
  { s: 1668, count: 6, spacing: 6, height: 0.26 },
  { s: 2182, count: 6, spacing: 5, height: 0.2 },
];
/** Rock steps that drop away: where, and how far down. */
export const ledges: readonly { s: number; drop: number }[] = [
  { s: 1984, drop: 0.3 }, { s: 2048, drop: 0.4 }, { s: 2062, drop: 0.3 }, { s: 2122, drop: 0.45 }, { s: 2256, drop: 0.35 }, { s: 2270, drop: 0.4 }, { s: 2338, drop: 0.5 },
];

export interface GroundPatch { from: number; to: number; left: number; right: number; name: SurfaceName }
const across = 6;
export const groundPatches: readonly GroundPatch[] = [
  // Ridge
  { from: 226, to: 262, left: 0.8, right: across, name: 'loose' },
  { from: 288, to: 298, left: -across, right: across, name: 'loose' },
  { from: 442, to: 474, left: 0.9, right: across, name: 'loose' },
  { from: 516, to: 526, left: -across, right: across, name: 'rock' },
  { from: 560, to: 580, left: -across, right: -0.6, name: 'loose' },
  // Forest: a packed line through loose dirt, crossed by roots.
  { from: 604, to: 650, left: -1.1, right: 1.1, name: 'packed' },
  { from: 656, to: 662, left: -across, right: across, name: 'roots' },
  { from: 712, to: 752, left: -1.3, right: 0.9, name: 'packed' },
  { from: 738, to: 744, left: -across, right: across, name: 'roots' },
  { from: 806, to: 846, left: -0.6, right: 1.6, name: 'packed' },
  { from: 852, to: 860, left: -across, right: across, name: 'roots' },
  { from: 884, to: 902, left: -across, right: across, name: 'packed' },
  { from: 938, to: 946, left: -across, right: across, name: 'roots' },
  { from: 986, to: 1046, left: -1.2, right: 1, name: 'packed' },
  { from: 1002, to: 1008, left: -across, right: across, name: 'roots' },
  { from: 1092, to: 1100, left: -across, right: across, name: 'roots' },
  { from: 1112, to: 1140, left: -across, right: 0.4, name: 'packed' },
  { from: 1152, to: 1164, left: -across, right: across, name: 'roots' },
  // Mud valley: puddles, with a drier way round most of them.
  { from: 1262, to: 1274, left: -across, right: 0.4, name: 'puddle' },
  { from: 1288, to: 1312, left: 0.2, right: 2.6, name: 'packed' },
  { from: 1330, to: 1341, left: -across, right: across, name: 'puddle' },
  { from: 1420, to: 1434, left: -0.4, right: across, name: 'puddle' },
  { from: 1476, to: 1500, left: -across, right: across, name: 'packed' },
  { from: 1530, to: 1540, left: -across, right: 0.2, name: 'puddle' },
  { from: 1562, to: 1584, left: -2.2, right: 0.6, name: 'packed' },
  { from: 1604, to: 1617, left: -across, right: across, name: 'puddle' },
  { from: 1652, to: 1704, left: -across, right: across, name: 'loose' },
  { from: 1728, to: 1738, left: 0, right: across, name: 'puddle' },
  { from: 1748, to: 1774, left: -2.4, right: 0, name: 'packed' },
  { from: 1796, to: 1806, left: -across, right: across, name: 'puddle' },
  { from: 1846, to: 1860, left: -across, right: -0.2, name: 'puddle' },
  // Night descent: rock with whatever the storm washed onto it.
  { from: 1926, to: 1940, left: -across, right: across, name: 'mud' },
  { from: 2010, to: 2030, left: -across, right: 0.4, name: 'loose' },
  { from: 2078, to: 2100, left: -across, right: across, name: 'loose' },
  { from: 2142, to: 2149, left: -across, right: across, name: 'puddle' },
  { from: 2158, to: 2176, left: -across, right: across, name: 'mud' },
  { from: 2212, to: 2240, left: -0.2, right: across, name: 'loose' },
  { from: 2288, to: 2312, left: -across, right: across, name: 'mud' },
  { from: 2352, to: 2360, left: -across, right: across, name: 'roots' },
  { from: 2376, to: LAST_S, left: -across, right: across, name: 'packed' },
];

// ------------------------------------------------------------------ building the line

const COUNT = LAST_S - FIRST_S + 1;
/** One value per metre. Index 0 is at FIRST_S. */
const px = new Float64Array(COUNT);
const pz = new Float64Array(COUNT);
const py = new Float64Array(COUNT);
const heading = new Float64Array(COUNT);
/** 1 / corner radius. Positive turns right. */
const bend = new Float64Array(COUNT);
const width = new Float64Array(COUNT);

function blur(values: Float64Array, radius: number, passes: number): void {
  const copy = new Float64Array(values.length);
  for (let p = 0; p < passes; p++) {
    copy.set(values);
    for (let i = 0; i < values.length; i++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += copy[clamp(i + k, 0, values.length - 1)]!;
      values[i] = sum / (radius * 2 + 1);
    }
  }
}

/** Metres of height at the very top. */
const TOP = 230;
(function build(): void {
  const slope = new Float64Array(COUNT).fill(-0.05);
  let at = BEFORE;
  for (const [length, turn, grade] of PIECES) {
    for (let i = 0; i < length; i++) {
      bend[at + i] = (turn * Math.PI) / 180 / length;
      slope[at + i] = grade / 100;
    }
    at += length;
  }
  if (at !== BEFORE + TRAIL_LENGTH) throw new Error(`The trail pieces add up to ${at - BEFORE} m, not ${TRAIL_LENGTH}.`);
  for (let i = 0; i < COUNT; i++) {
    const s = i + FIRST_S;
    width[i] = sections[sectionAt(s)]!.halfWidth;
    // Flat ground to stand on before the start and to stop on after the finish.
    if (s < 4) slope[i] = -0.02;
    if (s > TRAIL_LENGTH + 10) slope[i] = -0.02;
  }
  blur(bend, 6, 2);
  blur(slope, 8, 2);
  blur(width, 12, 2);
  py[0] = TOP;
  for (let i = 1; i < COUNT; i++) {
    heading[i] = heading[i - 1]! - (bend[i - 1]! + bend[i]!) / 2;
    const middle = (heading[i - 1]! + heading[i]!) / 2;
    px[i] = px[i - 1]! - Math.sin(middle);
    pz[i] = pz[i - 1]! - Math.cos(middle);
    py[i] = py[i - 1]! + (slope[i - 1]! + slope[i]!) / 2;
  }
})();

const indexOf = (s: number): number => clamp(s - FIRST_S, 0, COUNT - 1.001);

/** Smooth curve through the per-metre values. */
function between(values: Float64Array, s: number): number {
  const at = indexOf(s);
  const i = Math.floor(at);
  const t = at - i;
  const b = values[i]!;
  const c = values[i + 1]!;
  const a = i > 0 ? values[i - 1]! : 2 * b - c;
  const d = i + 2 < COUNT ? values[i + 2]! : 2 * c - b;
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

export const trailX = (s: number): number => between(px, s);
export const trailZ = (s: number): number => between(pz, s);
export const trailHeight = (s: number): number => between(py, s);
export const trailHeading = (s: number): number => between(heading, s);
export const trailBend = (s: number): number => between(bend, s);
export const trailHalfWidth = (s: number): number => between(width, s);

export const bounds = (() => {
  let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
  for (let i = 0; i < COUNT; i++) {
    minX = Math.min(minX, px[i]!); maxX = Math.max(maxX, px[i]!);
    minZ = Math.min(minZ, pz[i]!); maxZ = Math.max(maxZ, pz[i]!);
  }
  return { minX, maxX, minZ, maxZ };
})();

// ------------------------------------------------------------------ finding the way back to it

/** Places further from the trail than this are not looked up exactly. */
export const TRAIL_REACH = 44;
const CELL = 4;
const cellsX = Math.ceil((bounds.maxX - bounds.minX + TRAIL_REACH * 2) / CELL) + 1;
const cellsZ = Math.ceil((bounds.maxZ - bounds.minZ + TRAIL_REACH * 2) / CELL) + 1;
const originX = bounds.minX - TRAIL_REACH;
const originZ = bounds.minZ - TRAIL_REACH;
/** Nearest trail metre for every 4 m cell, or -1 when it is too far away. */
const nearestCell = new Int16Array(cellsX * cellsZ).fill(-1);
(function fillCells(): void {
  const best = new Float32Array(cellsX * cellsZ).fill((TRAIL_REACH + CELL) ** 2);
  const reach = Math.ceil(TRAIL_REACH / CELL) + 1;
  for (let i = 0; i < COUNT; i += 2) {
    const cx = Math.round((px[i]! - originX) / CELL);
    const cz = Math.round((pz[i]! - originZ) / CELL);
    for (let gz = Math.max(0, cz - reach); gz <= Math.min(cellsZ - 1, cz + reach); gz++) {
      for (let gx = Math.max(0, cx - reach); gx <= Math.min(cellsX - 1, cx + reach); gx++) {
        const away = (originX + gx * CELL - px[i]!) ** 2 + (originZ + gz * CELL - pz[i]!) ** 2;
        const at = gz * cellsX + gx;
        if (away < best[at]!) { best[at] = away; nearestCell[at] = i; }
      }
    }
  }
})();

export interface TrailPoint { s: number; d: number; near: boolean }
export const createTrailPoint = (): TrailPoint => ({ s: 0, d: Infinity, near: false });

/** Finds the nearest place on the trail. `near` is false further out than TRAIL_REACH. */
export function toTrail(x: number, z: number, out: TrailPoint): TrailPoint {
  const gx = Math.round((x - originX) / CELL);
  const gz = Math.round((z - originZ) / CELL);
  out.near = false;
  out.d = Infinity;
  if (gx < 0 || gz < 0 || gx >= cellsX || gz >= cellsZ) return out;
  let i = nearestCell[gz * cellsX + gx]!;
  if (i < 0) return out;
  // Walk downhill to the closest metre.
  let away = (x - px[i]!) ** 2 + (z - pz[i]!) ** 2;
  for (const step of STEPS) {
    for (;;) {
      const next = i + step;
      if (next < 0 || next >= COUNT) break;
      const d2 = (x - px[next]!) ** 2 + (z - pz[next]!) ** 2;
      if (d2 >= away) break;
      away = d2;
      i = next;
    }
  }
  const h = heading[i]!;
  const dx = x - px[i]!;
  const dz = z - pz[i]!;
  const along = -Math.sin(h) * dx - Math.cos(h) * dz;
  const right = Math.cos(h) * dx - Math.sin(h) * dz;
  // Measured round the corner's circle, so the result is smooth from one metre to the next.
  const k = bend[i]!;
  if (Math.abs(k) > 1e-5) {
    const toCentre = 1 - k * right;
    out.s = i + FIRST_S + Math.atan2(along * k, toCentre) / k;
    out.d = (1 - Math.sqrt(along * k * along * k + toCentre * toCentre)) / k;
  } else {
    out.s = i + FIRST_S + along;
    out.d = right;
  }
  out.near = true;
  return out;
}
const STEPS = [4, -4, 1, -1] as const;

// ------------------------------------------------------------------ the shape of the trail itself

/** Jumps, rollers and ledges along the middle. */
export function featureHeight(s: number): number {
  let h = 0;
  for (let i = 0; i < trailJumps.length; i++) {
    const { s: from, ramp, top, landing, height } = trailJumps[i]!;
    const along = s - from;
    if (along <= 0 || along >= ramp + top + landing) continue;
    // Steepest right at the edge, so the edge throws the bike.
    if (along < ramp) h += height * (along / ramp) ** 1.6;
    else if (along <= ramp + top) h += height;
    else h += height * (1 - smooth((along - ramp - top) / landing));
  }
  for (let i = 0; i < rollers.length; i++) {
    const r = rollers[i]!;
    const along = s - r.s;
    if (along <= 0 || along >= r.count * r.spacing) continue;
    h += r.height * (0.5 - 0.5 * Math.cos((along / r.spacing) * Math.PI * 2));
  }
  for (let i = 0; i < ledges.length; i++) {
    const { s: at, drop } = ledges[i]!;
    const along = s - at;
    if (along <= -9 || along >= 0.9) continue;
    // Rises gently to an edge, then drops within a metre.
    h += along < 0 ? drop * smooth((along + 9) / 9) : drop * (1 - smooth(along / 0.9));
  }
  return h;
}

/** Sideways slope: corners lean inwards. Positive means the right side is higher. */
export function bankSlope(s: number): number {
  return clamp(-trailBend(s) * 5.5, -0.26, 0.26);
}

export interface TrailCheckpoint { name: string; s: number; x: number; z: number; heading: number }
export const trailCheckpoints: readonly TrailCheckpoint[] = Array.from({ length: TRAIL_LENGTH / CHECKPOINT_EVERY }, (_, i) => {
  const s = i * CHECKPOINT_EVERY;
  return { name: i === 0 ? 'Start' : `${s} m`, s, x: trailX(s), z: trailZ(s), heading: trailHeading(s) };
});
