import { config } from '../core/config.ts';

/** The grip table in ROADMAP.md section 3. Numbers are in config.grip and config.drag. */
export const SURFACES = ['packed', 'loose', 'mud', 'rock', 'roots', 'puddle'] as const;
export type SurfaceName = (typeof SURFACES)[number];

export interface SurfaceSample {
  grip: number;
  drag: number;
  /** The surface that counts most here. */
  name: SurfaceName;
  /** 0 on plain packed dirt, 1 fully inside a patch. */
  blend: number;
}

export function createSurface(): SurfaceSample {
  return { grip: config.grip.packed, drag: config.drag.packed, name: 'packed', blend: 0 };
}

export function setSurface(out: SurfaceSample, name: SurfaceName): void {
  out.grip = config.grip[name];
  out.drag = config.drag[name];
  out.name = name;
  out.blend = 1;
}

/** Surfaces fade into each other over this distance. */
const BLEND_WIDTH = 1;

interface Patch {
  name: SurfaceName;
  x: number;
  z: number;
}
export const PATCH_HALF_X = 15;
export const PATCH_HALF_Z = 20;
/** Two lanes to ride through towards -Z. */
export const patches: readonly Patch[] = [
  { name: 'loose', x: -55, z: 60 },
  { name: 'mud', x: -55, z: 0 },
  { name: 'roots', x: -55, z: -60 },
  { name: 'packed', x: -95, z: 60 },
  { name: 'rock', x: -95, z: 0 },
  { name: 'puddle', x: -95, z: -60 },
];

export function smooth(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

/** 0 outside, 1 inside, with a 1 m fade across the edge. */
export function patchBlend(patch: Patch, x: number, z: number): number {
  const outside = Math.max(Math.abs(x - patch.x) - PATCH_HALF_X, Math.abs(z - patch.z) - PATCH_HALF_Z);
  return smooth(0.5 - outside / BLEND_WIDTH);
}

export function surfaceAt(x: number, z: number, out: SurfaceSample): void {
  setSurface(out, 'packed');
  out.blend = 0;
  for (let i = 0; i < patches.length; i++) {
    const patch = patches[i]!;
    const blend = patchBlend(patch, x, z);
    if (blend === 0) continue;
    out.grip += (config.grip[patch.name] - out.grip) * blend;
    out.drag += (config.drag[patch.name] - out.drag) * blend;
    out.blend = blend;
    if (blend > 0.5) out.name = patch.name;
    return;
  }
}
