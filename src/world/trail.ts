import type { SurfaceName } from './surfaces.ts';
import { smooth } from './surfaces.ts';

/**
 * The line down the mountain. Positions along it are called `s`, in metres from the start gate;
 * `u` is the distance to the right of the middle. These numbers are the level design.
 */

export const TRAIL_LENGTH = 2500;
/** Ground before the start and after the finish. */
export const LEAD_IN = 40;
export const RUN_OUT = 110;
/** Rideable width is twice this. */
export const HALF_WIDTH = 3.2;

export const SECTIONS = [
  { name: 'Ridge', from: 0, to: 600 },
  { name: 'Forest', from: 600, to: 1200 },
  { name: 'Mud valley', from: 1200, to: 1900 },
  { name: 'Night descent', from: 1900, to: 2500 },
] as const;
export function sectionAt(s: number): number {
  return s < 600 ? 0 : s < 1200 ? 1 : s < 1900 ? 2 : 3;
}

/** [length in metres, turn in degrees]. Positive turns left. The lengths add up to the whole trail. */
export type Layout = readonly (readonly [number, number])[];
const LAYOUT: Layout = [
  // Ridge
  [70, 0], [50, 30], [70, -55], [100, 0], [55, 60], [55, -20], [80, 0], [50, -70], [70, 45],
  // Forest
  [60, 50], [70, -30], [70, 0], [40, -75], [60, 0], [45, 85], [55, 0], [45, -60], [65, 0], [45, 80], [45, -40],
  // Mud valley
  [70, 25], [60, 0], [55, -70], [65, 0], [60, 85], [70, 0], [60, -60], [80, 0], [60, 60], [60, 0], [60, -40],
  // Night descent
  [60, 0], [45, -70], [55, 0], [50, 110], [80, 0], [45, -80], [65, 0], [45, 75], [55, -35], [100, 0],
];

/** Another layout from the trail editor, put here by the page before this file loads. */
const custom = (globalThis as { ridgelineTrail?: { layout: Layout; jumps: readonly TrailJump[] } }).ridgelineTrail;
export const layout: Layout = custom?.layout ?? LAYOUT;

/** Straight tabletop jumps. `s` is where the ramp begins. */
export interface TrailJump { s: number; ramp: number; top: number; landing: number; height: number }
export const trailJumps: readonly TrailJump[] = custom?.jumps ?? [
  { s: 222, ramp: 7, top: 5, landing: 16, height: 0.9 },
  { s: 412, ramp: 8, top: 7, landing: 22, height: 1.3 },
  { s: 742, ramp: 6, top: 4, landing: 14, height: 0.8 },
  { s: 1058, ramp: 7, top: 5, landing: 18, height: 1 },
  { s: 1664, ramp: 7, top: 4, landing: 16, height: 0.8 },
  { s: 2126, ramp: 8, top: 6, landing: 24, height: 1.2 },
];
/** Rows of round bumps. Only on straights: in a corner the wheels lose the ground and no rider can hold the line. */
export const whoops = [
  { s: 257, count: 6, spacing: 4.5, height: 0.18 },
  { s: 846, count: 9, spacing: 4.2, height: 0.26 },
  { s: 1546, count: 6, spacing: 5, height: 0.2 },
  { s: 2240, count: 8, spacing: 4.6, height: 0.2 },
] as const;
/** Water lying across the trail. `u` is its middle. */
export const puddles = [
  { s: 1284, u: 0.8, length: 9, width: 2.4 }, { s: 1402, u: -0.9, length: 11, width: 2.6 },
  { s: 1436, u: 1.4, length: 6, width: 1.6 }, { s: 1532, u: 0, length: 13, width: 3.2 },
  { s: 1628, u: -1.2, length: 7, width: 2 }, { s: 1734, u: 1, length: 9, width: 2.2 },
  { s: 1812, u: 0, length: 15, width: 3.2 }, { s: 2030, u: -1, length: 7, width: 2 },
  { s: 2276, u: 1.1, length: 8, width: 2 },
] as const;

interface Stretch { from: number; to: number; name: SurfaceName }
/** What the trail is made of. Where two overlap, the later one wins. */
export const stretches: readonly Stretch[] = [
  { from: -LEAD_IN - 10, to: 600, name: 'packed' },
  { from: 480, to: 530, name: 'loose' },
  { from: 600, to: 1200, name: 'loose' },
  { from: 700, to: 800, name: 'packed' },
  { from: 1045, to: 1110, name: 'packed' },
  { from: 662, to: 690, name: 'roots' },
  { from: 806, to: 830, name: 'roots' },
  { from: 948, to: 984, name: 'roots' },
  { from: 1160, to: 1184, name: 'roots' },
  { from: 1200, to: 1900, name: 'mud' },
  { from: 1330, to: 1385, name: 'loose' },
  { from: 1644, to: 1710, name: 'loose' },
  { from: 1900, to: 2660, name: 'rock' },
  { from: 1960, to: 2004, name: 'loose' },
  { from: 2190, to: 2236, name: 'loose' },
  { from: 2345, to: 2400, name: 'mud' },
];

// ------------------------------------------------------------------ the line itself

/** One sample per metre, from -LEAD_IN to TRAIL_LENGTH + RUN_OUT. */
export const SAMPLES = LEAD_IN + TRAIL_LENGTH + RUN_OUT + 1;
export const lineX = new Float64Array(SAMPLES);
export const lineZ = new Float64Array(SAMPLES);
/** Same meaning as the bike's: 0 faces -Z, positive turns left. */
export const lineHeading = new Float64Array(SAMPLES);
/** Radians per metre, positive to the left. */
export const lineCurve = new Float64Array(SAMPLES);
/** Height of the middle of the trail, without jumps and bumps. */
export const lineY = new Float64Array(SAMPLES);

/** Average drop in metres per metre, joined smoothly between sections. */
function steepness(s: number): number {
  const at = (edge: number, width: number): number => smooth((s - edge) / width + 0.5);
  return 0.035 + (0.075 - 0.035) * at(600, 80) + (0.048 - 0.075) * at(1200, 80) + (0.115 - 0.048) * at(1920, 90) - 0.09 * at(2470, 70);
}
/** Rolls that hide what is behind them, strongest on the ridge. Flat at the start and the finish. */
function rolling(s: number): number {
  const calm = smooth((s - 20) / 80) * (1 - smooth((s - 2400) / 80));
  return calm * (0.9 * Math.sin(s / 17.3) + 1.2 * Math.sin(s / 31.7 + 1.3)) * (sectionAt(s) === 2 ? 0.45 : 0.8);
}

/** Draws a layout from above. The arrays hold SAMPLES numbers each. */
export function trace(plan: Layout, x: Float64Array, z: Float64Array, heading: Float64Array, curve: Float64Array): void {
  const raw = new Float64Array(SAMPLES);
  let s = LEAD_IN;
  for (const [length, turn] of plan) {
    for (let i = 0; i < length && s < SAMPLES; i++) raw[s++] = (turn * Math.PI) / 180 / length;
  }
  // Corners open and close gradually.
  for (let pass = 0; pass < 2; pass++) {
    const from = pass === 0 ? raw : curve.slice();
    for (let i = 0; i < SAMPLES; i++) {
      let sum = 0;
      for (let k = -6; k <= 6; k++) sum += from[Math.min(SAMPLES - 1, Math.max(0, i + k))]!;
      curve[i] = sum / 13;
    }
  }
  let turn = 0;
  let px = 0;
  let pz = LEAD_IN;
  for (let i = 0; i < SAMPLES; i++) {
    x[i] = px; z[i] = pz; heading[i] = turn;
    const middle = turn + curve[i]! / 2;
    px -= Math.sin(middle);
    pz -= Math.cos(middle);
    turn += curve[i]!;
  }
}

function layLine(): void {
  trace(layout, lineX, lineZ, lineHeading, lineCurve);
  let y = 160;
  for (let i = 0; i < SAMPLES; i++) {
    lineY[i] = y + rolling(i - LEAD_IN);
    y -= steepness(i - LEAD_IN);
  }
}
layLine();

// ------------------------------------------------------------------ finding the nearest point

/** Beyond this far from the middle, a place does not belong to the trail. */
export const REACH = 14;
const CELL = 4;
/** Cells keep a guess this much further out, so every point in them starts close enough. */
const GUESS_REACH = REACH + 6;
let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
for (let i = 0; i < SAMPLES; i++) {
  minX = Math.min(minX, lineX[i]!); maxX = Math.max(maxX, lineX[i]!);
  minZ = Math.min(minZ, lineZ[i]!); maxZ = Math.max(maxZ, lineZ[i]!);
}
export const trailBounds = { minX, maxX, minZ, maxZ };
const gridX = minX - GUESS_REACH - CELL;
const gridZ = minZ - GUESS_REACH - CELL;
const columns = Math.ceil((maxX + GUESS_REACH + CELL - gridX) / CELL);
const rows = Math.ceil((maxZ + GUESS_REACH + CELL - gridZ) / CELL);
/** Nearest sample for each cell's centre, or -1. */
const guesses = new Int16Array(columns * rows).fill(-1);
{
  const nearest = new Float32Array(columns * rows).fill(GUESS_REACH);
  const span = Math.ceil(GUESS_REACH / CELL);
  for (let i = 0; i < SAMPLES; i++) {
    const cx = Math.floor((lineX[i]! - gridX) / CELL);
    const cz = Math.floor((lineZ[i]! - gridZ) / CELL);
    for (let a = Math.max(0, cz - span); a <= Math.min(rows - 1, cz + span); a++) {
      for (let b = Math.max(0, cx - span); b <= Math.min(columns - 1, cx + span); b++) {
        const d = Math.hypot(gridX + (b + 0.5) * CELL - lineX[i]!, gridZ + (a + 0.5) * CELL - lineZ[i]!);
        if (d < nearest[a * columns + b]!) { nearest[a * columns + b] = d; guesses[a * columns + b] = i; }
      }
    }
  }
}

export interface TrailPoint {
  s: number;
  /** Metres to the right of the middle. */
  u: number;
}
export const createTrailPoint = (): TrailPoint => ({ s: 0, u: 0 });

/** Finds where on the trail a place is. Returns false when it is further away than REACH. */
export function locate(x: number, z: number, out: TrailPoint): boolean {
  const cx = Math.floor((x - gridX) / CELL);
  const cz = Math.floor((z - gridZ) / CELL);
  if (cx < 0 || cz < 0 || cx >= columns || cz >= rows) return false;
  const guess = guesses[cz * columns + cx]!;
  if (guess < 0) return false;
  let at: number = guess;
  let u = 0;
  // Slides along the line until the place is square to it.
  for (let round = 0; round < 4; round++) {
    const i = Math.min(SAMPLES - 2, Math.max(0, Math.floor(at)));
    const t = at - i;
    const heading = lineHeading[i]! + (lineHeading[i + 1]! - lineHeading[i]!) * t;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const dx = x - (lineX[i]! + (lineX[i + 1]! - lineX[i]!) * t);
    const dz = z - (lineZ[i]! + (lineZ[i + 1]! - lineZ[i]!) * t);
    u = dx * cos - dz * sin;
    const ahead = -dx * sin - dz * cos;
    // Inside a corner the line is shorter, outside it is longer.
    const step = ahead / Math.max(0.3, 1 + lineCurve[i]! * u);
    at = Math.min(SAMPLES - 1, Math.max(0, at + step));
    if (Math.abs(step) < 1e-4) break;
  }
  out.s = at - LEAD_IN;
  out.u = u;
  return Math.abs(u) <= REACH;
}

/** Any of the arrays above at a place between two samples. */
export function along(values: Float64Array, s: number): number {
  const at = Math.min(SAMPLES - 1.001, Math.max(0, s + LEAD_IN));
  const i = Math.floor(at);
  return values[i]! + (values[i + 1]! - values[i]!) * (at - i);
}
/** Same, without corners between the samples. For heights, which wheels can feel. */
export function smoothAlong(values: Float64Array, s: number): number {
  const at = Math.min(SAMPLES - 2.001, Math.max(1, s + LEAD_IN));
  const i = Math.floor(at);
  const t = at - i;
  const a = values[i - 1]!; const b = values[i]!; const c = values[i + 1]!; const d = values[i + 2]!;
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}
