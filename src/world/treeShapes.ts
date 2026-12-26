import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { Rng } from '../core/rng.ts';
import { TRUNK_RADIUS } from './scatter.ts';

/** Collects triangles. Used once per tree shape while loading. */
class Shape {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly index: number[] = [];

  point(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number {
    const length = Math.hypot(nx, ny, nz) || 1;
    this.position.push(x, y, z);
    this.normal.push(nx / length, ny / length, nz / length);
    this.uv.push(u, v);
    return this.position.length / 3 - 1;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

/** The tree picture: branch in the left two thirds, bark in the right third. */
const BRANCH_U = 2 / 3;
const bark = (t: number): number => BRANCH_U + 0.004 + (1 - BRANCH_U - 0.008) * (t < 0.5 ? t * 2 : 2 - t * 2);

/** A tapering tube along a list of points. */
function tube(shape: Shape, path: readonly (readonly [number, number, number])[], radii: readonly number[], sides: number, stretch: number): void {
  let previous = -1;
  let along = 0;
  for (let i = 0; i < path.length; i++) {
    const [x, y, z] = path[i]!;
    const [ax, ay, az] = path[Math.max(0, i - 1)]!;
    const [bx, by, bz] = path[Math.min(path.length - 1, i + 1)]!;
    const [dx, dy, dz] = [bx - ax, by - ay, bz - az];
    const length = Math.hypot(dx, dy, dz) || 1;
    // Two directions square to the path.
    const flat = Math.abs(dy) / length > 0.9;
    let [ux, uy, uz] = flat ? [1, 0, 0] : [dz, 0, -dx];
    const dot = (ux * dx + uy * dy + uz * dz) / (length * length);
    ux -= dot * dx; uy -= dot * dy; uz -= dot * dz;
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const [vx, vy, vz] = [(dy * uz - dz * uy) / length, (dz * ux - dx * uz) / length, (dx * uy - dy * ux) / length];
    if (i > 0) along += Math.hypot(x - path[i - 1]![0], y - path[i - 1]![1], z - path[i - 1]![2]);
    const start = shape.position.length / 3;
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const [nx, ny, nz] = [ux * c + vx * s, uy * c + vy * s, uz * c + vz * s];
      const r = radii[i]!;
      shape.point(x + nx * r, y + ny * r, z + nz * r, nx, ny, nz, bark(k / sides), along * stretch);
    }
    if (previous >= 0) {
      for (let k = 0; k < sides; k++) {
        shape.index.push(previous + k, previous + k + 1, start + k, previous + k + 1, start + k + 1, start + k);
      }
    }
    previous = start;
  }
}

/** A needle branch: a bent strip with both halves hanging down like a roof. */
function branch(shape: Shape, y: number, angle: number, length: number, width: number, rise: number, simple: boolean, sag = 0.32, roll = 0): void {
  const [cx, cz] = [Math.cos(angle), Math.sin(angle)];
  const steps = simple ? 1 : 2;
  const rows: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const out = length * t;
    const drop = rise * out - 0.16 * out * t * length * 0.5;
    for (const side of [-1, 0, 1]) {
      const w = side * width * 0.5;
      const px = cx * out - cz * w;
      const pz = cz * out + cx * w;
      // Lit as if the whole tree were one soft shape.
      rows.push(shape.point(px, y + drop - Math.abs(w) * sag * (0.6 + 0.8 * t) + w * roll, pz, cx * (0.35 + 0.5 * t) - cz * side * 0.35, 0.75, cz * (0.35 + 0.5 * t) + cx * side * 0.35,
        0.003 + t * (BRANCH_U - 0.01), 0.5 + side * 0.42));
    }
  }
  for (let i = 0; i < steps; i++) {
    const a = i * 3;
    for (const k of [0, 1]) {
      shape.index.push(rows[a + k]!, rows[a + k + 3]!, rows[a + k + 1]!, rows[a + k + 1]!, rows[a + k + 3]!, rows[a + k + 4]!);
    }
  }
}

/** Trunk line with a slight bend. */
function trunk(shape: Shape, rng: Rng, height: number, radius: number, sides: number, pieces: number): (t: number) => [number, number] {
  const [bendX, bendZ] = [rng.range(-0.35, 0.35), rng.range(-0.35, 0.35)];
  const at = (t: number): [number, number] => [bendX * t * t, bendZ * t * t];
  const path = Array.from({ length: pieces + 1 }, (_, i) => {
    const t = i / pieces;
    return [at(t)[0], -0.4 + t * (height + 0.4), at(t)[1]] as const;
  });
  tube(shape, path, path.map((_, i) => radius * (i === 0 ? 1.45 : 1.05 - 0.98 * (i / pieces))), sides, 0.45);
  return at;
}

export function firShape(variant: number, simple: boolean): BufferGeometry {
  const rng = new Rng(100 + variant);
  const shape = new Shape();
  const height = 8.4 + variant * 0.9;
  const spread = 2.1 + 0.3 * ((variant * 7) % 3);
  const at = trunk(shape, rng, height, TRUNK_RADIUS, simple ? 4 : 8, simple ? 1 : 4);
  const rings = simple ? 13 : 30;
  let turn = 0;
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1);
    const y = 0.75 + variant * 0.2 + (height - 1.05 - variant * 0.2) * t ** 0.92;
    const count = simple ? (t > 0.75 ? 2 : 4) : t > 0.8 ? 3 : 6;
    const [x, z] = at(y / height);
    for (let k = 0; k < count; k++) {
      turn += (Math.PI * 2) / count + rng.range(-0.25, 0.25);
      const length = spread * (1 - t) ** 0.82 * rng.range(0.78, 1.12) + 0.28;
      const before = shape.position.length;
      branch(shape, y + rng.range(-0.22, 0.22), turn, length, length * (simple ? 1.15 : 0.72) + 0.1, -0.3 + 0.75 * t * t + rng.range(-0.14, 0.14), simple, 0.85, rng.range(-0.45, 0.45));
      for (let p = before; p < shape.position.length; p += 3) { shape.position[p]! += x; shape.position[p + 2]! += z; }
    }
    turn += 0.7;
  }
  return shape.build();
}

export function pineShape(variant: number, simple: boolean): BufferGeometry {
  const rng = new Rng(200 + variant);
  const shape = new Shape();
  const height = 9.5 + variant * 0.8;
  const at = trunk(shape, rng, height, TRUNK_RADIUS * 1.05, simple ? 4 : 8, simple ? 1 : 4);
  const first = 0.42 + 0.05 * variant;
  const count = simple ? 26 : 74;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const y = height * (first + (0.98 - first) * t);
    const length = (1.9 * Math.sin(Math.PI * (0.22 + 0.72 * t)) + 0.25) * rng.range(0.7, 1.15);
    const [x, z] = at(y / height);
    const before = shape.position.length;
    branch(shape, y, i * 2.4 + rng.range(-0.3, 0.3), length, length * (simple ? 1.25 : 0.95), 0.12 + 0.4 * t + rng.range(-0.25, 0.25), simple, 0.6, rng.range(-0.6, 0.6));
    for (let p = before; p < shape.position.length; p += 3) { shape.position[p]! += x; shape.position[p + 2]! += z; }
  }
  return shape.build();
}

export function deadShape(variant: number, simple: boolean): BufferGeometry {
  const rng = new Rng(300 + variant);
  const shape = new Shape();
  const height = 6.5 + variant * 0.7;
  const at = trunk(shape, rng, height, TRUNK_RADIUS * 0.9, simple ? 4 : 7, simple ? 1 : 4);
  const count = simple ? 7 : 17;
  for (let i = 0; i < count; i++) {
    const t = 0.25 + 0.7 * (i / count);
    const y = height * t;
    const angle = i * 2.4 + rng.range(-0.4, 0.4);
    const length = 1.7 * (1.1 - t) * rng.range(0.5, 1.2) + 0.2;
    const [x, z] = at(t);
    const [cx, cz] = [Math.cos(angle), Math.sin(angle)];
    const path = [[x, y, z], [x + cx * length * 0.55, y + length * 0.05, z + cz * length * 0.55], [x + cx * length, y + length * rng.range(-0.1, 0.35), z + cz * length]] as const;
    tube(shape, path, [0.035, 0.022, 0.005], 3, 0.6);
  }
  return shape.build();
}

/** Grass: single blades without any see-through picture, so it stays sharp and cheap. */
export function grassShape(): BufferGeometry {
  const rng = new Rng(11);
  const shape = new Shape();
  for (let i = 0; i < 11; i++) {
    const angle = rng.range(0, Math.PI * 2);
    const from = rng.range(0, 0.16);
    const lean = rng.range(0.04, 0.2);
    const height = rng.range(0.16, 0.42);
    const width = rng.range(0.006, 0.012);
    const facing = rng.range(0, Math.PI * 2);
    const [bx, bz] = [Math.cos(angle) * from, Math.sin(angle) * from];
    const [wx, wz] = [Math.cos(facing) * width, Math.sin(facing) * width];
    const [lx, lz] = [Math.cos(angle) * lean, Math.sin(angle) * lean];
    const tint = rng.next();
    const row = (t: number): [number, number] => [
      shape.point(bx + lx * t * t - wx * (1 - t * 0.6), height * t, bz + lz * t * t - wz * (1 - t * 0.6), lx, 0.8, lz, tint, t),
      shape.point(bx + lx * t * t + wx * (1 - t * 0.6), height * t, bz + lz * t * t + wz * (1 - t * 0.6), lx, 0.8, lz, tint, t),
    ];
    const [a, b] = row(0);
    const [c, d] = row(0.55);
    const tip = shape.point(bx + lx, height, bz + lz, lx, 0.8, lz, tint, 1);
    shape.index.push(a, b, c, b, d, c, c, d, tip);
  }
  return shape.build();
}

/** A fern: curved stems with pairs of leaflets. */
export function fernShape(): BufferGeometry {
  const rng = new Rng(12);
  const shape = new Shape();
  const fronds = 9;
  for (let f = 0; f < fronds; f++) {
    const angle = (f / fronds) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const length = rng.range(0.42, 0.68);
    const up = rng.range(0.32, 0.5);
    const [cx, cz] = [Math.cos(angle), Math.sin(angle)];
    const tint = rng.next();
    const at = (t: number): [number, number, number] => [cx * length * t, up * Math.sin(t * 2.3) * (1 - 0.25 * t), cz * length * t];
    const pairs = 11;
    for (let i = 1; i <= pairs; i++) {
      const t = i / (pairs + 1);
      const [x, y, z] = at(t);
      const [x2, y2, z2] = at(Math.min(1, t + 0.075));
      const size = 0.17 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.16)) + 0.015;
      for (const side of [-1, 1]) {
        const a = shape.point(x, y, z, cx * 0.3, 1, cz * 0.3, tint, 0.3 + 0.4 * t);
        const b = shape.point(x2, y2, z2, cx * 0.3, 1, cz * 0.3, tint, 0.3 + 0.4 * t);
        const c = shape.point((x + x2) / 2 - cz * side * size + cx * size * 0.35, (y + y2) / 2 - size * 0.25, (z + z2) / 2 + cx * side * size + cz * size * 0.35,
          -cz * side * 0.4, 1, cx * side * 0.4, tint, 1);
        shape.index.push(a, b, c);
      }
    }
  }
  return shape.build();
}

/** A lumpy stone from a cut-down ball. */
export function stoneShape(): BufferGeometry {
  const shape = new Shape();
  const rng = new Rng(13);
  const [rows, cols] = [5, 7];
  const lumps = Array.from({ length: 5 }, () => [rng.range(-1, 1), rng.range(-0.3, 1), rng.range(-1, 1), rng.range(0.5, 0.95)] as const);
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const a = (i / cols) * Math.PI * 2;
      const b = (j / rows) * Math.PI;
      const [x, y, z] = [Math.cos(a) * Math.sin(b), Math.cos(b), Math.sin(a) * Math.sin(b)];
      let r = 1;
      // Flat cuts make it look broken instead of round.
      for (const [lx, ly, lz, cut] of lumps) {
        const toward = (x * lx + y * ly + z * lz) / Math.hypot(lx, ly, lz);
        if (toward > cut) r = Math.min(r, cut / toward);
      }
      shape.point(x * r, y * r * 0.7, z * r * 0.85, x, y, z, i / cols, j / rows);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      shape.index.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1);
    }
  }
  const g = shape.build();
  g.computeVertexNormals();
  return g;
}

/** Fallen twigs. */
export function twigShape(): BufferGeometry {
  const shape = new Shape();
  tube(shape, [[-0.4, 0.02, 0], [-0.05, 0.035, 0.04], [0.42, 0.015, -0.03]], [0.014, 0.012, 0.004], 4, 1);
  tube(shape, [[-0.02, 0.03, 0.03], [0.14, 0.05, 0.16], [0.26, 0.02, 0.24]], [0.008, 0.006, 0.002], 3, 1);
  return shape.build();
}
