import { BufferAttribute, BufferGeometry, Group, Mesh, type MeshStandardNodeMaterial } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { weatherAt } from '../weather/weather.ts';
import { heightAt, land, landAt, surfaceOnTrail } from './mountain.ts';
import { layered, noise2 } from './noise.ts';
import { createSurface, smooth, type SurfaceName } from './surfaces.ts';
import {
  along, createTrailPoint, HALF_WIDTH, LEAD_IN, lineHeading, lineX, lineZ, locate, RUN_OUT, SAMPLES, sectionAt, TRAIL_LENGTH,
} from './trail.ts';

/** The ground you see: a fine ribbon along the trail, and coarser squares for the rest of the mountain. */

const ROW = 0.5;
const CHUNK_ROWS = 160;
/** Fine in the middle, where the wheels and the eyes are. */
const COLUMNS = (() => {
  const half = [0.3, 0.6, 0.9, 1.2, 1.5, 1.85, 2.2, 2.6, 3, 3.4, 3.8, 4.3, 4.9, 5.6, 6.5, 7.6, 9, 10.5, 12, 12.4];
  return [...half.map((v) => -v).reverse(), 0, ...half];
})();
/** The land sinks under the ribbon closer than this. */
const COVERED = 8.6;

const sample = createSurface();
const near = createTrailPoint();
const KIND: Record<SurfaceName, number> = { packed: -1, loose: 0, mud: 1, rock: 2, roots: 3, puddle: 1 };

/** Fills in the four material shares and the puddle, wetness and shade at one vertex. */
function describe(kinds: Float32Array, extra: Float32Array, i: number, x: number, z: number, s: number, u: number, slope: number): void {
  const k = i * 4;
  const shade = 0.86 + 0.28 * (0.5 + 0.5 * layered(x / 19, z / 19, 3, 61));
  const section = sectionAt(s);
  const patch = noise2(x / 5.5, z / 5.5, 62);
  // Beside the trail: needles and moss, more bare rock where it is steep or high.
  const bare = smooth((slope - 0.55) / 0.35) + (section === 3 ? 0.55 : section === 0 ? 0.25 : 0) * smooth((patch + 0.1) / 0.5);
  const off = [section === 0 ? 0.25 : 0.1, section === 2 ? 0.55 * smooth(patch + 0.6) : 0, Math.min(1, bare), 0];
  off[3] = Math.max(0, 1 - off[0]! - off[1]! - off[2]!);
  const outside = smooth((Math.abs(u) - HALF_WIDTH - 0.5 + patch * 0.9) / 1.4);
  let puddle = 0;
  const on = [0, 0, 0, 0];
  if (outside < 1) {
    // Averaged over a small area, so the edges of a surface follow the noise and not the grid.
    for (const [ds, du] of [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.3], [0, -0.3]] as const) {
      surfaceOnTrail(s + ds, Math.sign(u) * Math.min(Math.abs(u + du), HALF_WIDTH), sample);
      const kind = KIND[sample.name];
      if (kind >= 0) on[kind]! += 0.2;
      if (sample.name === 'puddle') puddle += 0.2;
    }
    // Roots grow through loose dirt with needles on it.
    on[0]! += on[3]! * 0.5;
    on[3]! *= 0.5;
  }
  for (let n = 0; n < 4; n++) kinds[k + n] = on[n]! + (off[n]! - on[n]!) * outside;
  const w = weatherAt(s);
  extra[i * 3] = puddle * (1 - outside);
  extra[i * 3 + 1] = w.wetness;
  extra[i * 3 + 2] = shade * (section === 0 ? 1.08 : 1);
}

function finish(position: Float32Array, kinds: Float32Array, extra: Float32Array, normal: Float32Array, index: Uint32Array): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('kinds', new BufferAttribute(kinds, 4));
  geometry.setAttribute('extra', new BufferAttribute(extra, 3));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}

function gridIndex(across: number, down: number, flip = false): Uint32Array {
  const index = new Uint32Array((across - 1) * (down - 1) * 6);
  let k = 0;
  for (let j = 0; j < down - 1; j++) {
    for (let i = 0; i < across - 1; i++) {
      const a = j * across + i;
      index.set(flip ? [a, a + 1, a + across, a + 1, a + across + 1, a + across] : [a, a + across, a + 1, a + 1, a + across, a + across + 1], k);
      k += 6;
    }
  }
  return index;
}

function buildRibbon(material: MeshStandardNodeMaterial, group: Group): void {
  const across = COLUMNS.length;
  const total = Math.floor((LEAD_IN + TRAIL_LENGTH + RUN_OUT - 4) / ROW);
  // Every point first, so the slopes at chunk edges match.
  const all = new Float32Array((total + 1) * across * 3);
  for (let r = 0; r <= total; r++) {
    const s = -LEAD_IN + 2 + r * ROW;
    const heading = along(lineHeading, s);
    const cos = Math.cos(heading); const sin = Math.sin(heading);
    const mx = along(lineX, s); const mz = along(lineZ, s);
    for (let c = 0; c < across; c++) {
      const u = COLUMNS[c]!;
      const at = (r * across + c) * 3;
      const x = mx + cos * u; const z = mz - sin * u;
      all[at] = x;
      all[at + 1] = heightAt(x, z) - (c === 0 || c === across - 1 ? 0.2 : 0);
      all[at + 2] = z;
    }
  }
  const index = gridIndex(across, CHUNK_ROWS + 1, true);
  for (let first = 0; first < total; first += CHUNK_ROWS) {
    const rows = Math.min(CHUNK_ROWS, total - first) + 1;
    const count = rows * across;
    const position = all.slice(first * across * 3, (first + rows) * across * 3);
    const normal = new Float32Array(count * 3);
    const kinds = new Float32Array(count * 4);
    const extra = new Float32Array(count * 3);
    for (let r = 0; r < rows; r++) {
      const row = first + r;
      const s = -LEAD_IN + 2 + row * ROW;
      const before = Math.max(0, row - 1) * across; const after = Math.min(total, row + 1) * across;
      for (let c = 0; c < across; c++) {
        const i = r * across + c;
        // The outer columns are bent down, so they use the slope of their neighbours.
        const l = (row * across + Math.min(across - 3, Math.max(1, c - 1))) * 3; const m = (row * across + Math.max(2, Math.min(across - 2, c + 1))) * 3;
        const b = (before + c) * 3; const a = (after + c) * 3;
        const rx = all[m]! - all[l]!; const ry = all[m + 1]! - all[l + 1]!; const rz = all[m + 2]! - all[l + 2]!;
        const fx = all[a]! - all[b]!; const fy = all[a + 1]! - all[b + 1]!; const fz = all[a + 2]! - all[b + 2]!;
        const nx = ry * fz - rz * fy; const ny = rz * fx - rx * fz; const nz = rx * fy - ry * fx;
        const length = Math.hypot(nx, ny, nz) || 1;
        normal[i * 3] = nx / length; normal[i * 3 + 1] = ny / length; normal[i * 3 + 2] = nz / length;
        const slope = Math.hypot(nx, nz) / Math.max(1e-6, ny);
        describe(kinds, extra, i, position[i * 3]!, position[i * 3 + 2]!, s, COLUMNS[c]!, slope);
      }
    }
    const mesh = new Mesh(finish(position, kinds, extra, normal, rows === CHUNK_ROWS + 1 ? index : gridIndex(across, rows, true)), material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
}

const CELLS = 32;
const SKIRT = 1.2;
/** Height of the plain far below the mountain. */
const FOOT = -190;
function buildLand(material: MeshStandardNodeMaterial, group: Group): void {
  const index = gridIndex(CELLS + 3, CELLS + 3);
  const distance = (x: number, z: number): { d: number; s: number } => {
    let d = Infinity; let s = 0;
    for (let i = 0; i < SAMPLES; i += 12) {
      const e = (x - lineX[i]!) ** 2 + (z - lineZ[i]!) ** 2;
      if (e < d) { d = e; s = i - LEAD_IN; }
    }
    return { d: Math.sqrt(d), s };
  };
  let parts: BufferGeometry[] = [];
  const tile = (x0: number, z0: number, size: number): void => {
    const { d, s: middle } = distance(x0 + size / 2, z0 + size / 2);
    if (size > 64 && d < size * 0.75 + 40) {
      const half = size / 2;
      tile(x0, z0, half); tile(x0 + half, z0, half); tile(x0, z0 + half, half); tile(x0 + half, z0 + half, half);
      return;
    }
    const across = CELLS + 3;
    const spacing = size / CELLS;
    const position = new Float32Array(across * across * 3);
    const normal = new Float32Array(across * across * 3);
    const kinds = new Float32Array(across * across * 4);
    const extra = new Float32Array(across * across * 3);
    for (let j = 0; j < across; j++) {
      for (let i = 0; i < across; i++) {
        const at = j * across + i;
        const x = x0 + Math.min(CELLS, Math.max(0, i - 1)) * spacing;
        const z = z0 + Math.min(CELLS, Math.max(0, j - 1)) * spacing;
        const edge = i === 0 || j === 0 || i === across - 1 || j === across - 1;
        const found = locate(x, z, near);
        const covered = found && Math.abs(near.u) < COVERED;
        position[at * 3] = x;
        position[at * 3 + 1] = (found ? heightAt(x, z) : landAt(x, z)) - (covered ? 1.4 : 0.03) - (edge ? SKIRT * spacing * 0.5 : 0);
        // The outer slopes run down into the haze, or the land would end in a cliff.
        const inside = Math.min(x - land.minX, land.maxX - x, z - land.minZ, land.maxZ - z);
        const sink = 1 - smooth(inside / 270);
        position[at * 3 + 1]! += (FOOT - position[at * 3 + 1]!) * sink;
        position[at * 3 + 2] = z;
        const nx = (landAt(x - 1.5, z) - landAt(x + 1.5, z)) / 3;
        const nz = (landAt(x, z - 1.5) - landAt(x, z + 1.5)) / 3;
        const length = Math.hypot(nx, 1, nz);
        normal[at * 3] = nx / length; normal[at * 3 + 1] = 1 / length; normal[at * 3 + 2] = nz / length;
        describe(kinds, extra, at, x, z, found ? near.s : middle, 99, Math.hypot(nx, nz));
      }
    }
    parts.push(finish(position, kinds, extra, normal, index));
  };
  const SIZE = 256;
  for (let x = land.minX; x < land.maxX - 40; x += SIZE) {
    for (let z = land.minZ; z < land.maxZ - 40; z += SIZE) {
      // Small tiles for the detail, joined again into one draw call.
      parts = [];
      tile(x, z, SIZE);
      const mesh = new Mesh(mergeGeometries(parts)!, material);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }
}

export function createTerrain(material: MeshStandardNodeMaterial): Group {
  const group = new Group();
  buildRibbon(material, group);
  buildLand(material, group);
  return group;
}
