/** Smooth repeatable noise for land shapes. No state, so any place gives the same answer every time. */

function hash(x: number, z: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** -1 to 1, with lumps about one unit across. */
export function noise2(x: number, z: number, seed = 0): number {
  const ix = Math.floor(x); const iz = Math.floor(z);
  const fx = x - ix; const fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash(ix, iz, seed); const b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed); const d = hash(ix + 1, iz + 1, seed);
  return (a + (b - a) * u + (c - a + (a - b - c + d) * u) * v) * 2 - 1;
}

/** Several sizes of noise on top of each other. About -1 to 1. */
export function layered(x: number, z: number, layers: number, seed = 0): number {
  let sum = 0; let size = 0.5;
  for (let i = 0; i < layers; i++) {
    sum += noise2(x, z, seed + i) * size;
    x = x * 2.03 + 17.1; z = z * 2.03 - 9.7;
    size *= 0.5;
  }
  return sum;
}
