import type { BikeWorld, Checkpoint } from '../bike/physics.ts';
import { config } from '../core/config.ts';
import { weatherAt } from '../weather/weather.ts';
import { layered, noise2 } from './noise.ts';
import { makeObjects } from './objects.ts';
import { setSurface, smooth, type SurfaceName, type SurfaceSample } from './surfaces.ts';
import {
  along, createTrailPoint, HALF_WIDTH, LEAD_IN, lineCurve, lineHeading, lineX, lineY, lineZ, locate, puddles, REACH, SAMPLES,
  smoothAlong, stretches, TRAIL_LENGTH, trailBounds, trailJumps, whoops,
} from './trail.ts';

/** The real mountain: a coarse height grid for the land, with the exact trail shape on top. */

// ------------------------------------------------------------------ land

const CELL = 4;
const MARGIN = 420;
export const land = {
  minX: trailBounds.minX - MARGIN, maxX: trailBounds.maxX + MARGIN,
  minZ: trailBounds.minZ - MARGIN, maxZ: trailBounds.maxZ + MARGIN,
};
const columns = Math.ceil((land.maxX - land.minX) / CELL) + 1;
const rows = Math.ceil((land.maxZ - land.minZ) / CELL) + 1;
const grid = new Float32Array(columns * rows);

/** For each z, the trail's own height and x there. The trail always runs down towards -Z. */
function buildLand(): void {
  const pathX = new Float64Array(rows);
  const pathY = new Float64Array(rows);
  const pathS = new Float64Array(rows);
  let i = SAMPLES - 1;
  for (let r = 0; r < rows; r++) {
    const z = land.minZ + r * CELL;
    while (i > 0 && lineZ[i]! < z) i--;
    const beyond = z < lineZ[SAMPLES - 1]! ? z - lineZ[SAMPLES - 1]! : Math.max(0, z - LEAD_IN);
    pathX[r] = lineX[i]!;
    pathY[r] = lineY[i]! + beyond * 0.06;
    pathS[r] = i - LEAD_IN;
  }
  // Without the small twists, so the land does not copy every corner.
  const soften = (values: Float64Array, reach: number): Float64Array => values.map((_, r) => {
    let sum = 0;
    for (let k = -reach; k <= reach; k++) sum += values[Math.min(rows - 1, Math.max(0, r + k))]!;
    return sum / (2 * reach + 1);
  });
  const softX = soften(pathX, 14);
  const softY = soften(pathY, 8);

  // Pull the land towards the trail's height near it, averaged over every nearby piece.
  const pull = new Float32Array(columns * rows);
  const pulled = new Float32Array(columns * rows);
  const reach = 34;
  const cells = Math.ceil(reach / CELL);
  for (let n = 0; n < SAMPLES; n += 2) {
    const cx = Math.round((lineX[n]! - land.minX) / CELL);
    const cz = Math.round((lineZ[n]! - land.minZ) / CELL);
    for (let r = cz - cells; r <= cz + cells; r++) {
      for (let c = cx - cells; c <= cx + cells; c++) {
        const d = Math.hypot(land.minX + c * CELL - lineX[n]!, land.minZ + r * CELL - lineZ[n]!);
        if (d >= reach) continue;
        const weight = (1 - d / reach) ** 2 / (1 + d * d * 0.05);
        pull[r * columns + c]! += weight;
        pulled[r * columns + c]! += weight * lineY[n]!;
      }
    }
  }

  for (let r = 0; r < rows; r++) {
    const z = land.minZ + r * CELL;
    const s = pathS[r]!;
    const forest = smooth((s - 560) / 120);
    const valley = smooth((s - 1160) / 120);
    const night = smooth((s - 1860) / 120);
    for (let c = 0; c < columns; c++) {
      const x = land.minX + c * CELL;
      const side = x - softX[r]!;
      const away = Math.max(0, Math.abs(side) - 10);
      const far = away * away / (away + 40);
      // The ridge falls away on both sides, the forest leans, the valley rises, the descent has a drop on one side.
      const ridge = -0.62 * far;
      const lean = 0.2 * far * Math.sign(side) - 0.05 * far;
      const bowl = 0.4 * far;
      const cliff = side > 0 ? 0.55 * far : -0.5 * far;
      const shape = ridge + (lean - ridge) * forest + (bowl - lean) * valley + (cliff - bowl) * night;
      const rough = layered(x / 130, z / 130, 5, 3) * 26 * smooth(away / 90) + layered(x / 27, z / 27, 3, 9) * 2.4 * smooth((away + 6) / 30);
      const at = r * columns + c;
      const open = softY[r]! + shape + rough;
      const weight = Math.min(1, pull[at]! * 0.9);
      grid[at] = weight > 0 ? open + (pulled[at]! / pull[at]! - open) * smooth(weight) : open;
    }
  }
}
buildLand();

/** Rounded between the grid points, so there are no edges to feel. */
export function landAt(x: number, z: number): number {
  const gx = Math.min(columns - 3.001, Math.max(1, (x - land.minX) / CELL));
  const gz = Math.min(rows - 3.001, Math.max(1, (z - land.minZ) / CELL));
  const c = Math.floor(gx); const r = Math.floor(gz);
  const t = gx - c; const v = gz - r;
  const t2 = t * t; const t3 = t2 * t;
  const a0 = (1 - 3 * t + 3 * t2 - t3) / 6; const a1 = (4 - 6 * t2 + 3 * t3) / 6;
  const a2 = (1 + 3 * t + 3 * t2 - 3 * t3) / 6; const a3 = t3 / 6;
  const v2 = v * v; const v3 = v2 * v;
  const b0 = (1 - 3 * v + 3 * v2 - v3) / 6; const b1 = (4 - 6 * v2 + 3 * v3) / 6;
  const b2 = (1 + 3 * v + 3 * v2 - 3 * v3) / 6; const b3 = v3 / 6;
  let i = (r - 1) * columns + c - 1;
  let h = b0 * (a0 * grid[i]! + a1 * grid[i + 1]! + a2 * grid[i + 2]! + a3 * grid[i + 3]!);
  i += columns;
  h += b1 * (a0 * grid[i]! + a1 * grid[i + 1]! + a2 * grid[i + 2]! + a3 * grid[i + 3]!);
  i += columns;
  h += b2 * (a0 * grid[i]! + a1 * grid[i + 1]! + a2 * grid[i + 2]! + a3 * grid[i + 3]!);
  i += columns;
  return h + b3 * (a0 * grid[i]! + a1 * grid[i + 1]! + a2 * grid[i + 2]! + a3 * grid[i + 3]!);
}

// ------------------------------------------------------------------ trail shape

/** How strongly each stretch counts at `s`, fading over about a metre. */
function strength(s: number, from: number, to: number, fade = 1): number {
  const inside = Math.min(s - from, to - s);
  return inside <= -fade ? 0 : inside >= fade ? 1 : smooth(0.5 + inside / (2 * fade));
}

function puddleDepth(s: number, u: number): number {
  for (let i = 0; i < puddles.length; i++) {
    const p = puddles[i]!;
    const ds = (s - p.s) / (p.length / 2);
    if (ds < -1.3 || ds > 1.3) continue;
    const du = (u - p.u) / (p.width / 2);
    // An uneven edge, so it does not look drawn with a compass.
    const r = Math.hypot(ds, du) + 0.12 * noise2(s * 0.9, u * 1.3, 41);
    return smooth((1.12 - r) / 0.24);
  }
  return 0;
}

function features(s: number, u: number): number {
  let h = 0;
  const across = 1 - smooth((Math.abs(u) - HALF_WIDTH) / 2.5);
  if (across === 0) return 0;
  for (let i = 0; i < trailJumps.length; i++) {
    const j = trailJumps[i]!;
    const d = s - j.s;
    if (d <= 0 || d >= j.ramp + j.top + j.landing) continue;
    // Steeper towards the edge, so the edge throws the bike.
    const lift = d < j.ramp ? (d / j.ramp) ** 1.6 : d > j.ramp + j.top ? 1 - smooth((d - j.ramp - j.top) / j.landing) : 1;
    h += lift * j.height;
  }
  for (let i = 0; i < whoops.length; i++) {
    const w = whoops[i]!;
    const d = s - w.s;
    if (d > 0 && d < w.count * w.spacing) h += (0.5 - 0.5 * Math.cos((d / w.spacing) * Math.PI * 2)) * w.height;
  }
  return h * across;
}

/** Texture you can feel: lumps, ruts, slabs and roots. */
function texture(s: number, u: number): number {
  let h = 0;
  const inTrail = 1 - smooth((Math.abs(u) - HALF_WIDTH) / 2);
  const roots = rootsAt(s) * inTrail;
  if (roots > 0) {
    const wave = Math.sin(s * 2 + u * 0.7 + Math.sin(u * 1.1 + s * 0.3));
    h += roots * 0.06 * Math.max(0, wave) ** 4;
  }
  if (s > 1190 && s < 1910) {
    // Two ruts that wander across the mud.
    const middle = 0.5 * Math.sin(s / 23) + 0.35 * Math.sin(s / 9.1);
    const left = (u - middle + 0.85) / 0.28;
    const right = (u - middle - 0.85) / 0.28;
    h -= strength(s, 1200, 1900, 8) * 0.075 * (Math.exp(-left * left) + Math.exp(-right * right)) * inTrail;
  }
  if (s > 1890) {
    // Slabs of rock with soft steps between them.
    const slab = noise2(s * 0.35, u * 0.42, 23);
    h += strength(s, 1905, 2470, 8) * (0.1 * smooth(slab * 2.2 + 0.5) + 0.02 * Math.sin(s * 1.4 + u)) * (0.4 + 0.6 * inTrail);
  }
  h += 0.018 * noise2(s * 0.8, u * 0.8, 31) + 0.012 * noise2(s * 2.1, u * 2.1, 32);
  return h - 0.09 * puddleDepth(s, u);
}

function rootsAt(s: number): number {
  let most = 0;
  for (let i = 0; i < stretches.length; i++) {
    const r = stretches[i]!;
    if (r.name === 'roots') most = Math.max(most, strength(s, r.from, r.to));
  }
  return most;
}

const spot = createTrailPoint();

export function heightAt(x: number, z: number): number {
  const h = landAt(x, z);
  if (!locate(x, z, spot)) return h;
  const { s, u } = spot;
  const size = Math.abs(u);
  const core = 1 - smooth((size - 5) / (REACH - 6));
  if (core === 0) return h;
  // Corners lean into the turn and have a wall on the outside.
  const curve = along(lineCurve, s);
  const bank = Math.min(0.24, Math.abs(curve) * 7) * Math.sign(curve);
  const inner = Math.min(HALF_WIDTH + 1, Math.max(-HALF_WIDTH - 1, u));
  const outside = Math.max(0, u * Math.sign(curve) - 1.5);
  const wall = Math.min(1, Math.abs(curve) * 30) * Math.min(1.1, 0.09 * outside * outside);
  // Worn down in the middle, with a low lip where the dirt has been thrown.
  const worn = -0.12 * (1 - smooth(size / HALF_WIDTH)) + 0.16 * Math.exp(-(((size - HALF_WIDTH - 0.8) / 0.8) ** 2));
  const trail = smoothAlong(lineY, s) + bank * inner + wall + worn + features(s, u) + texture(s, u);
  return h + (trail - h) * core;
}

/** Off the trail, by section. */
const OFF_TRAIL: readonly SurfaceName[] = ['loose', 'loose', 'mud', 'loose'];

const place = createTrailPoint();
export function surfaceAt(x: number, z: number, out: SurfaceSample): void {
  if (!locate(x, z, place)) {
    setSurface(out, 'loose');
    return;
  }
  const { s, u } = place;
  surfaceOnTrail(s, u, out);
  // Rain makes dry ground slippery; the wet surfaces already have their wet grip.
  if (out.name === 'packed' || out.name === 'loose') out.grip *= 1 - config.weather.wetGripLoss * weatherAt(s).wetness;
}

function add(out: SurfaceSample, name: SurfaceName, blend: number): void {
  if (blend <= 0) return;
  out.grip += (config.grip[name] - out.grip) * blend;
  out.drag += (config.drag[name] - out.drag) * blend;
  if (blend > 0.5) out.name = name;
  out.blend = Math.max(out.blend, blend);
}

export function surfaceOnTrail(s: number, u: number, out: SurfaceSample): void {
  setSurface(out, 'packed');
  out.blend = 0;
  const ragged = 0.7 * noise2(s * 0.35, u * 0.35, 51);
  for (let i = 0; i < stretches.length; i++) {
    const r = stretches[i]!;
    if (s > r.from - 3 && s < r.to + 3) add(out, r.name, strength(s + ragged, r.from, r.to));
  }
  add(out, OFF_TRAIL[s < 600 ? 0 : s < 1200 ? 1 : s < 1900 ? 2 : 3]!, smooth((Math.abs(u) - HALF_WIDTH - 0.6 + ragged) / 1));
  add(out, 'puddle', puddleDepth(s, u));
}

// ------------------------------------------------------------------ the world for the bike

export const CHECKPOINT_SPACING = 250;
const checkpoints: Checkpoint[] = [];
for (let s = 0; s < TRAIL_LENGTH; s += CHECKPOINT_SPACING) {
  checkpoints.push({
    name: s === 0 ? 'Start' : `${s} m`, x: along(lineX, s), z: along(lineZ, s), heading: along(lineHeading, s),
  });
}

/** Trees and rocks, solid ones included. */
export const objects = makeObjects(heightAt);

const wind = createTrailPoint();
export const mountainWorld: BikeWorld = {
  heightAt,
  surfaceAt,
  obstacles: objects.solid,
  checkpoints,
  limit: Infinity,
  ordered: true,
  checkpointRadius: 9,
  outside: (x, z) => !locate(x, z, wind) && farFromTrail(x, z),
  windAt(x, z, seconds, out) {
    out.x = 0;
    out.z = 0;
    if (!locate(x, z, wind)) return;
    const w = weatherAt(wind.s);
    // Blows across the trail, in gusts.
    const gust = w.wind * (0.6 + 0.4 * Math.sin(seconds * 0.9) * Math.sin(seconds * 0.37 + 1));
    const heading = along(lineHeading, wind.s);
    out.x = Math.cos(heading) * gust;
    out.z = -Math.sin(heading) * gust;
  },
};

/** More than 30 m from the trail there is no way back, so the bike is put on its checkpoint. */
function farFromTrail(x: number, z: number): boolean {
  for (let i = 0; i < SAMPLES; i += 8) {
    if ((x - lineX[i]!) ** 2 + (z - lineZ[i]!) ** 2 < 900) return false;
  }
  return true;
}
