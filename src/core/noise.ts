/** Smooth random hills. The same place always gives the same value. */

/** 0 to 1, different for every pair of whole numbers. */
function hash(x: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** -1 to 1, with bumps about 1 unit apart. Its slope is smooth too. */
export function noise2(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash(ix, iz);
  const b = hash(ix + 1, iz);
  const c = hash(ix, iz + 1);
  const d = hash(ix + 1, iz + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

/** Several sizes of noise added up, each half as big and half as strong. */
export function fbm(x: number, z: number, octaves: number): number {
  let sum = 0;
  let size = 1;
  let scale = 1;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x * scale + i * 17.3, z * scale - i * 9.1) * size;
    total += size;
    size *= 0.5;
    scale *= 2.03;
  }
  return sum / total;
}

export { hash as hashNoise };
