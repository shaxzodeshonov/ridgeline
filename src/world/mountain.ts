import { config } from '../core/config.ts';
import { fbm, noise2 } from '../core/noise.ts';
import { clamp } from '../core/vec.ts';
import { setSurface, smooth, type SurfaceName, type SurfaceSample } from './surfaces.ts';
import {
  bankSlope, bounds, createTrailPoint, featureHeight, groundPatches, sections, toTrail, TRAIL_REACH, trailHalfWidth, trailHeight, trailX, trailZ,
  FIRST_S, LAST_S, type TrailPoint,
} from './trail.ts';

/**
 * The shape and ground of the whole mountain. Physics and the visible terrain both use
 * `heightAt`. Imports no Three.js, so it also runs in Node and in the terrain worker.
 */

/** The coarse shape of the mountain, one value every 8 m, blurred so it has no edges. */
const GRID = 8;
const MARGIN = 420;
export const mountainBounds = {
  minX: bounds.minX - MARGIN, maxX: bounds.maxX + MARGIN, minZ: bounds.minZ - MARGIN, maxZ: bounds.maxZ + MARGIN,
};
const gridX = Math.ceil((mountainBounds.maxX - mountainBounds.minX) / GRID) + 1;
const gridZ = Math.ceil((mountainBounds.maxZ - mountainBounds.minZ) / GRID) + 1;
const base = new Float32Array(gridX * gridZ);
const away = new Float32Array(gridX * gridZ);

/** Blends a per-section value over 60 m where two sections meet. */
function bySection(s: number, pick: (i: number) => number): number {
  let value = pick(0);
  for (let i = 1; i < sections.length; i++) value += (pick(i) - value) * smooth((s - sections[i]!.from + 30) / 60);
  return value;
}

(function buildGrid(): void {
  const stride = 12;
  const points: { x: number; z: number; y: number; left: number; right: number; nx: number; nz: number }[] = [];
  for (let s = FIRST_S; s <= LAST_S; s += stride) {
    const ahead = Math.min(LAST_S, s + 1);
    const back = ahead - 1;
    points.push({
      x: trailX(s), z: trailZ(s), y: trailHeight(s),
      left: bySection(s, (i) => sections[i]!.left), right: bySection(s, (i) => sections[i]!.right),
      // To the right of the trail.
      nx: -(trailZ(ahead) - trailZ(back)), nz: trailX(ahead) - trailX(back),
    });
  }
  for (let j = 0; j < gridZ; j++) {
    for (let i = 0; i < gridX; i++) {
      const x = mountainBounds.minX + i * GRID;
      const z = mountainBounds.minZ + j * GRID;
      // An average over the trail, where near parts count much more than far ones.
      let total = 0;
      let height = 0;
      let nearest = Infinity;
      for (const p of points) {
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        nearest = Math.min(nearest, d2);
        const weight = 1 / (d2 + 120) ** 2;
        const distance = Math.sqrt(d2);
        const side = clamp((dx * p.nx + dz * p.nz) / Math.max(12, distance), -1, 1);
        const slope = p.left + (p.right - p.left) * (side * 0.5 + 0.5);
        const out = Math.max(0, distance - 7);
        // Drops go on for longer than rises, so the ridge has air under it.
        const reach = slope < 0 ? 150 : 75;
        height += weight * (p.y + slope * reach * (1 - Math.exp(-out / reach)));
        total += weight;
      }
      const at = j * gridX + i;
      base[at] = height / total;
      away[at] = Math.sqrt(nearest);
    }
  }
  const copy = new Float32Array(base.length);
  for (const values of [base, away]) {
    copy.set(values);
    for (let j = 1; j < gridZ - 1; j++) {
      for (let i = 1; i < gridX - 1; i++) {
        let sum = 0;
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) sum += copy[(j + b) * gridX + i + a]!;
        values[j * gridX + i] = sum / 9;
      }
    }
  }
})();

/** Reads a grid as a smooth surface without creases (quadratic B-spline). */
function readGrid(values: Float32Array, x: number, z: number): number {
  const gx = clamp((x - mountainBounds.minX) / GRID, 1, gridX - 2.001);
  const gz = clamp((z - mountainBounds.minZ) / GRID, 1, gridZ - 2.001);
  const i = Math.round(gx);
  const j = Math.round(gz);
  const u = gx - i;
  const v = gz - j;
  const a0 = 0.5 * (0.5 - u) ** 2; const a1 = 0.75 - u * u; const a2 = 0.5 * (0.5 + u) ** 2;
  const b0 = 0.5 * (0.5 - v) ** 2; const b1 = 0.75 - v * v; const b2 = 0.5 * (0.5 + v) ** 2;
  const k = j * gridX + i;
  return b0 * (a0 * values[k - gridX - 1]! + a1 * values[k - gridX]! + a2 * values[k - gridX + 1]!)
    + b1 * (a0 * values[k - 1]! + a1 * values[k]! + a2 * values[k + 1]!)
    + b2 * (a0 * values[k + gridX - 1]! + a1 * values[k + gridX]! + a2 * values[k + gridX + 1]!);
}

/** Roughly how far away the trail is. Works everywhere on the mountain. */
export const distanceToTrail = (x: number, z: number): number => readGrid(away, x, z);

/** The mountain without the trail cut into it. */
function wildHeight(x: number, z: number): number {
  const distance = distanceToTrail(x, z);
  let h = readGrid(base, x, z);
  const far = smooth((distance - 10) / 60);
  if (far > 0) h += far * (9 * fbm(x / 95 + 3.1, z / 95, 3) + 62 * smooth((distance - 70) / 260) * fbm(x / 240 - 7, z / 240 + 2, 2));
  const mid = smooth((distance - 2) / 14);
  if (mid > 0) h += mid * (0.75 * noise2(x / 11, z / 11) + 0.22 * noise2(x / 3.4 + 5, z / 3.4));
  return h;
}

const point: TrailPoint = createTrailPoint();

/** Ruts and small lumps that belong to one kind of ground. */
function detail(name: SurfaceName, s: number, d: number, x: number, z: number): number {
  switch (name) {
    case 'packed': return 0.012 * noise2(x * 0.9, z * 0.9) + 0.05 * noise2(s / 9, d / 5);
    case 'loose': return 0.035 * noise2(x * 0.7, z * 0.7) + 0.02 * noise2(x * 1.9, z * 1.9) + 0.05 * noise2(s / 7, d / 4);
    case 'mud': {
      // Two wandering ruts with a soft ridge between them.
      const wander = 0.45 * noise2(s / 16, 3.5);
      const a = (d - 0.85 - wander) / 0.3;
      const b = (d + 0.95 - wander * 0.7) / 0.32;
      const cut = Math.exp(-a * a) + Math.exp(-b * b);
      const depth = 0.075 + 0.035 * noise2(s / 11, 9.2);
      return -cut * depth + 0.03 * noise2(x * 1.1, z * 1.1);
    }
    case 'rock': return 0.075 * noise2(x * 0.55, z * 0.55) + 0.03 * noise2(x * 1.3, z * 1.3);
    case 'roots': {
      const wave = Math.sin(s * 2.4 + d * 0.55 + 1.6 * noise2(d * 0.5, s * 0.2));
      return 0.075 * Math.max(0, wave) ** 4 + 0.02 * noise2(x, z);
    }
    default: return -0.07;
  }
}

/** 0 outside, 1 inside, with a ragged 1 m edge. */
function patchWeight(index: number, s: number, d: number): number {
  const p = groundPatches[index]!;
  if (s < p.from - 2 || s > p.to + 2) return 0;
  const wobble = 0.45 * noise2(s * 0.45, d * 0.45 + index * 3.7);
  const outside = Math.max(p.from - s, s - p.to, p.left - d, d - p.right) + wobble;
  return smooth(0.5 - outside);
}

/** First patch that could matter for each metre, so nothing searches the whole list. */
const patchesAt: Uint8Array[] = Array.from({ length: LAST_S - FIRST_S + 1 }, (_, i) => {
  const s = i + FIRST_S;
  return Uint8Array.from(groundPatches.map((p, k) => (s >= p.from - 3 && s <= p.to + 3 ? k : 255)).filter((k) => k < 255));
});
const patchesNear = (s: number): Uint8Array => patchesAt[clamp(Math.round(s - FIRST_S), 0, patchesAt.length - 1)]!;

function sectionBlend(s: number): { from: number; to: number; t: number } {
  for (let i = 1; i < sections.length; i++) {
    const t = smooth((s - sections[i]!.from + 6) / 12);
    if (t < 1) { blend.from = i - 1; blend.to = i; blend.t = t; return blend; }
  }
  blend.from = blend.to = sections.length - 1; blend.t = 1;
  return blend;
}
const blend = { from: 0, to: 0, t: 0 };

/** Height above the plain slope of the trail, `d` metres to the right of its middle. */
function trailShape(s: number, d: number, x: number, z: number, halfWidth: number): number {
  const b = sectionBlend(s);
  let small = detail(sections[b.to]!.base, s, d, x, z);
  if (b.t < 1) small = small * b.t + detail(sections[b.from]!.base, s, d, x, z) * (1 - b.t);
  const near = patchesNear(s);
  for (let i = 0; i < near.length; i++) {
    const weight = patchWeight(near[i]!, s, d);
    if (weight > 0) small += (detail(groundPatches[near[i]!]!.name, s, d, x, z) - small) * weight;
  }
  const side = Math.abs(d);
  // The trail is worn into the ground, so its edges stand up a little.
  const edge = 0.34 * smooth((side - halfWidth + 0.3) / 1.7);
  const bank = bankSlope(s);
  const reach = clamp(d, -halfWidth - 1.5, halfWidth + 1.5);
  // The outside of a corner is pushed up into a berm.
  const outer = Math.max(0, -Math.sign(trailBendSign(bank)) * d - halfWidth * 0.35);
  const berm = Math.abs(bank) * 0.5 * Math.min(outer, halfWidth + 1) ** 1.6 * 0.5;
  // Jumps are as wide as the trail and melt into its edges.
  const feature = featureHeight(s) * (1 - smooth((side - halfWidth - 0.2) / 1.6));
  return small + edge + bank * reach + berm + feature;
}
/** The bank rises to the outside, so its sign tells which way the corner goes. */
const trailBendSign = (bank: number): number => -bank;

export function heightAt(x: number, z: number): number {
  toTrail(x, z, point);
  if (!point.near) return wildHeight(x, z);
  const { s, d } = point;
  const halfWidth = trailHalfWidth(s);
  const wild = smooth((Math.abs(d) - halfWidth - 0.8) / 13);
  if (wild >= 1) return wildHeight(x, z);
  const h = trailHeight(s) + trailShape(s, d, x, z, halfWidth);
  return wild > 0 ? h + (wildHeight(x, z) - h) * wild : h;
}

/** Mixes one more kind of ground into a sample. */
function mixIn(out: SurfaceSample, name: SurfaceName, weight: number, extraDrag = 0): void {
  if (weight <= 0) return;
  out.grip += (config.grip[name] - out.grip) * weight;
  out.drag += (config.drag[name] + extraDrag - out.drag) * weight;
  if (weight > 0.5) out.name = name;
}

export function surfaceAt(x: number, z: number, out: SurfaceSample): void {
  toTrail(x, z, point);
  const { s, d } = point;
  if (!point.near) {
    setSurface(out, 'loose');
    out.drag += config.drag.offTrail;
    return;
  }
  const b = sectionBlend(s);
  setSurface(out, sections[b.from]!.base);
  mixIn(out, sections[b.to]!.base, b.t);
  const near = patchesNear(s);
  for (let i = 0; i < near.length; i++) mixIn(out, groundPatches[near[i]!]!.name, patchWeight(near[i]!, s, d));
  // Grass and forest floor beside the trail: slow, but not a wall.
  mixIn(out, 'loose', smooth((Math.abs(d) - trailHalfWidth(s) - 0.1) / 1.2), config.drag.offTrail);
  out.blend = 1;
}

/** Layers of the visible ground. The order is also the order of the texture array. */
export const LAYERS = ['packed', 'loose', 'mud', 'rock', 'forest', 'grass', 'puddle', 'roots'] as const;

/** Share of each layer at a place, adding up to 1. For drawing only. */
export function layersAt(x: number, z: number, slope: number, out: Float32Array): void {
  toTrail(x, z, point);
  out.fill(0);
  const { s, d } = point;
  const add = (layer: number, weight: number): void => {
    if (weight <= 0) return;
    for (let i = 0; i < out.length; i++) out[i]! *= 1 - weight;
    out[layer]! += weight;
  };
  let side = 1;
  if (point.near) {
    const b = sectionBlend(s);
    add(LAYER_OF[sections[b.from]!.base], 1);
    add(LAYER_OF[sections[b.to]!.base], b.t);
    const near = patchesNear(s);
    for (let i = 0; i < near.length; i++) add(LAYER_OF[groundPatches[near[i]!]!.name], patchWeight(near[i]!, s, d));
    const ragged = 0.7 * noise2(x * 0.5, z * 0.5) + 0.35 * noise2(x * 1.4, z * 1.4);
    side = smooth((Math.abs(d) - trailHalfWidth(s) + 0.2 + ragged) / 1.5);
  }
  if (side <= 0) return;
  // Beside the trail: grass on the open ridge, needles and moss under trees, rock where it is steep.
  const forested = smooth(((point.near ? s : nearestS(x, z)) - 520) / 160 + 0.4 * noise2(x / 23, z / 23));
  const steep = smooth((slope - 0.62 + 0.18 * noise2(x / 7, z / 7)) / 0.22);
  const bare = smooth((noise2(x / 14 + 9, z / 14) - 0.42) / 0.3);
  const grass = (1 - forested) * (1 - steep) * (1 - bare);
  const forest = forested * (1 - steep);
  for (let i = 0; i < out.length; i++) out[i]! *= 1 - side;
  out[4]! += side * forest;
  out[5]! += side * grass;
  out[1]! += side * bare * (1 - forested) * (1 - steep);
  out[3]! += side * steep;
}
const LAYER_OF: Record<SurfaceName, number> = { packed: 0, loose: 1, mud: 2, rock: 3, puddle: 6, roots: 7 };

/** Distance along the trail for places too far away to look up. Rough, but good enough for plants. */
export function nearestS(x: number, z: number): number {
  // The trail always heads down the mountain, so an average by nearness is smooth and never jumps.
  let total = 0;
  let sum = 0;
  for (let i = 0; i < coarse.length; i += 3) {
    const weight = 1 / ((x - coarse[i]!) ** 2 + (z - coarse[i + 1]!) ** 2 + 900) ** 3;
    total += weight;
    sum += weight * coarse[i + 2]!;
  }
  return sum / total;
}
const coarse = (() => {
  const list: number[] = [];
  for (let s = 0; s <= LAST_S; s += 40) list.push(trailX(s), trailZ(s), s);
  return Float32Array.from(list);
})();

export { TRAIL_REACH };
