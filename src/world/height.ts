import { patchBlend, patches, smooth } from './surfaces.ts';

/**
 * The shape of the Phase 1 test field. Physics and the visible ground both use `heightAt`.
 * These numbers are the layout, like a level design, so they are not in the tuning panel.
 */

/** Riding past this puts the bike back at its checkpoint. */
export const FIELD_LIMIT = 158;
const RIM_START = 138;

/** Straight jumps, ridden towards -Z along x = 0. */
export interface Jump {
  x: number;
  /** Where the ramp begins. */
  z: number;
  halfWidth: number;
  ramp: number;
  top: number;
  landing: number;
  height: number;
}
export const jumps: readonly Jump[] = [
  { x: 0, z: 64, halfWidth: 4, ramp: 7, top: 5, landing: 11, height: 1 },
  { x: 0, z: 10, halfWidth: 5, ramp: 11, top: 9, landing: 34, height: 2.2 },
];

/** Bumps ridden towards +Z on the way back. */
export const bumps = { x: 44, startZ: -52, count: 12, spacing: 4, height: 0.32, halfWidth: 4 };

/** Half circle joining the two straights at the -Z end. */
export const bank = { x: 22, z: -98, radius: 22, inside: 5, outside: 7, height: 4.6, back: 9 };

/** A hill with a different slope on each side, in degrees. */
export const hill = { x: 108, z: 0, halfTop: 8, height: 8, west: 15, north: 22, east: 30, south: 35 };

function jumpHeight(jump: Jump, x: number, z: number): number {
  const along = jump.z - z;
  if (along <= 0) return 0;
  const { ramp, top, landing } = jump;
  if (along >= ramp + top + landing) return 0;
  const side = Math.abs(x - jump.x) - jump.halfWidth;
  if (side >= 3) return 0;
  let h = 1;
  // The ramp gets steeper all the way to its edge, so the edge throws the bike.
  if (along < ramp) h = (along / ramp) ** 1.6;
  else if (along > ramp + top) h = 1 - smooth((along - ramp - top) / landing);
  return h * jump.height * smooth(1 - side / 3);
}

function bumpHeight(x: number, z: number): number {
  const along = z - bumps.startZ;
  if (along <= 0 || along >= bumps.count * bumps.spacing) return 0;
  const side = Math.abs(x - bumps.x) - bumps.halfWidth;
  if (side >= 2) return 0;
  const wave = 0.5 - 0.5 * Math.cos((along / bumps.spacing) * Math.PI * 2);
  return wave * bumps.height * smooth(1 - side / 2);
}

function bankHeight(x: number, z: number): number {
  // Only the half behind the corner's centre, fading in along the straights.
  const entry = smooth((bank.z + 8 - z) / 16);
  if (entry === 0) return 0;
  const r = Math.hypot(x - bank.x, z - bank.z) - bank.radius;
  if (r <= -bank.inside || r >= bank.outside + bank.back) return 0;
  // Gets steeper towards the outside, then falls away behind the top.
  const h = r < bank.outside
    ? ((r + bank.inside) / (bank.inside + bank.outside)) ** 2
    : 1 - smooth((r - bank.outside) / bank.back);
  return h * bank.height * entry;
}

const run = (degrees: number): number => hill.height / Math.tan((degrees * Math.PI) / 180);
const hillWest = run(hill.west);
const hillEast = run(hill.east);
const hillNorth = run(hill.north);
const hillSouth = run(hill.south);

function hillHeight(x: number, z: number): number {
  const dx = x - hill.x;
  const dz = z - hill.z;
  const outX = (Math.abs(dx) - hill.halfTop) / (dx < 0 ? hillWest : hillEast);
  const outZ = (Math.abs(dz) - hill.halfTop) / (dz < 0 ? hillNorth : hillSouth);
  const out = Math.max(outX, outZ);
  if (out >= 1.1) return 0;
  return hill.height * softRamp(1 - out);
}

/** 0 to 1 in a straight line, with the first and last bend rounded off. */
function softRamp(t: number): number {
  const s = 0.1;
  if (t <= -s) return 0;
  if (t < s) return (t + s) ** 2 / (4 * s);
  if (t <= 1 - s) return t;
  if (t < 1 + s) return 1 - (1 + s - t) ** 2 / (4 * s);
  return 1;
}

/** Small shapes that belong to a surface: lumps, ruts, slabs, roots and a dip for the water. */
function patchHeight(x: number, z: number): number {
  if (x > -35 || x < -115) return 0;
  for (let i = 0; i < patches.length; i++) {
    const patch = patches[i]!;
    const blend = patchBlend(patch, x, z);
    if (blend === 0) continue;
    switch (patch.name) {
      case 'loose': return blend * 0.02 * (Math.sin(x * 2.1 + z * 0.7) + Math.sin(z * 2.7 - x * 0.9));
      case 'mud': return blend * (0.03 * Math.sin(x * 2.4) + 0.025 * Math.sin(z * 0.9 + x * 0.5));
      case 'rock': return blend * 0.035 * (Math.sin(x * 1.3 + z * 0.4) + Math.sin(z * 1.7 + 1) * Math.sin(x * 0.8));
      case 'roots': {
        // Narrow ridges crossing the lane at an angle.
        const wave = Math.sin(z * 2.2 + x * 0.6 + Math.sin(x * 0.7));
        return blend * 0.07 * Math.max(0, wave) ** 4;
      }
      case 'puddle': return -0.08 * blend;
      default: return 0;
    }
  }
  return 0;
}

export function heightAt(x: number, z: number): number {
  let h = patchHeight(x, z) + bankHeight(x, z) + bumpHeight(x, z) + hillHeight(x, z);
  for (let i = 0; i < jumps.length; i++) h += jumpHeight(jumps[i]!, x, z);
  // A curved edge all round turns the bike back before the limit.
  const rim = Math.max(Math.abs(x), Math.abs(z)) - RIM_START;
  if (rim > 0) h += rim < 20 ? rim * rim * 0.02 : 8 + (rim - 20) * 0.8;
  return h;
}
