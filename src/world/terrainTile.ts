import { hashNoise } from '../core/noise.ts';
import { heightAt, layersAt, LAYERS, nearestS, distanceToTrail } from './mountain.ts';
import { smooth } from './surfaces.ts';
import { createTrailPoint, toTrail, trailHalfWidth } from './trail.ts';

/** Squares along one side of a tile. Every tile has the same number, whatever its size. */
export const CELLS = 64;
const SIDE = CELLS + 1;
/** The tile itself, plus a hanging edge that hides gaps next to a coarser tile. */
export const TILE_VERTICES = SIDE * SIDE + CELLS * 4;

export interface TileData {
  position: Float32Array<ArrayBuffer>;
  normal: Int8Array<ArrayBuffer>;
  layersA: Uint8Array<ArrayBuffer>;
  layersB: Uint8Array<ArrayBuffer>;
  low: number;
  high: number;
}

/** Grid point of each vertex on the outer edge, walking once around. */
const edge = (() => {
  const list: number[] = [];
  for (let i = 0; i < CELLS; i++) list.push(i);
  for (let i = 0; i < CELLS; i++) list.push(i * SIDE + CELLS);
  for (let i = CELLS; i > 0; i--) list.push(CELLS * SIDE + i);
  for (let i = CELLS; i > 0; i--) list.push(i * SIDE);
  return Uint16Array.from(list);
})();

/** Shared by every tile. */
export function tileIndex(): Uint16Array<ArrayBuffer> {
  const list: number[] = [];
  for (let j = 0; j < CELLS; j++) {
    for (let i = 0; i < CELLS; i++) {
      const a = j * SIDE + i;
      // Alternating diagonals: slopes look the same in every direction.
      if ((i + j) % 2) list.push(a, a + SIDE, a + 1, a + 1, a + SIDE, a + SIDE + 1);
      else list.push(a, a + SIDE, a + SIDE + 1, a, a + SIDE + 1, a + 1);
    }
  }
  const n = edge.length;
  for (let k = 0; k < n; k++) {
    const next = (k + 1) % n;
    const [a, b, c, d] = [edge[k]!, edge[next]!, SIDE * SIDE + k, SIDE * SIDE + next];
    list.push(a, b, c, b, d, c);
  }
  return Uint16Array.from(list);
}

const heights = new Float64Array((SIDE + 2) * (SIDE + 2));
const layers = new Float32Array(LAYERS.length);

/** Positions are measured from the tile's corner (x0, 0, z0). */
export function buildTile(x0: number, z0: number, size: number): TileData {
  const step = size / CELLS;
  const wide = SIDE + 2;
  for (let j = 0; j < wide; j++) {
    for (let i = 0; i < wide; i++) heights[j * wide + i] = heightAt(x0 + (i - 1) * step, z0 + (j - 1) * step);
  }
  const position = new Float32Array(TILE_VERTICES * 3);
  const normal = new Int8Array(TILE_VERTICES * 4);
  const layersA = new Uint8Array(TILE_VERTICES * 4);
  const layersB = new Uint8Array(TILE_VERTICES * 4);
  let low = Infinity;
  let high = -Infinity;
  for (let j = 0; j < SIDE; j++) {
    for (let i = 0; i < SIDE; i++) {
      const v = j * SIDE + i;
      const h = (j + 1) * wide + i + 1;
      const y = heights[h]!;
      low = Math.min(low, y);
      high = Math.max(high, y);
      position[v * 3] = i * step;
      position[v * 3 + 1] = y;
      position[v * 3 + 2] = j * step;
      const gx = (heights[h + 1]! - heights[h - 1]!) / (2 * step);
      const gz = (heights[h + wide]! - heights[h - wide]!) / (2 * step);
      const length = Math.sqrt(gx * gx + gz * gz + 1);
      normal[v * 4] = Math.round((-gx / length) * 127);
      normal[v * 4 + 1] = Math.round(127 / length);
      normal[v * 4 + 2] = Math.round((-gz / length) * 127);
      layersAt(x0 + i * step, z0 + j * step, Math.sqrt(gx * gx + gz * gz), layers);
      for (let k = 0; k < 4; k++) {
        layersA[v * 4 + k] = Math.round(layers[k]! * 255);
        layersB[v * 4 + k] = Math.round(layers[k + 4]! * 255);
      }
    }
  }
  const drop = Math.max(0.15, step * 1.2);
  for (let k = 0; k < edge.length; k++) {
    const from = edge[k]!;
    const to = SIDE * SIDE + k;
    position[to * 3] = position[from * 3]!;
    position[to * 3 + 1] = position[from * 3 + 1]! - drop;
    position[to * 3 + 2] = position[from * 3 + 2]!;
    for (let c = 0; c < 4; c++) {
      normal[to * 4 + c] = normal[from * 4 + c]!;
      layersA[to * 4 + c] = layersA[from * 4 + c]!;
      layersB[to * 4 + c] = layersB[from * 4 + c]!;
    }
  }
  return { position, normal, layersA, layersB, low: low - drop, high };
}

/** Small things near the camera come in square patches of this size. */
export const PATCH = 24;
export const SMALL_KINDS = ['grass', 'fern', 'stone', 'twig'] as const;
export type SmallKind = (typeof SMALL_KINDS)[number];
/** For each kind: x, y, z, scale, then turn, tint, slope x, slope z, for every plant. */
export type SmallData = Record<SmallKind, Float32Array<ArrayBuffer>>;
const point = createTrailPoint();

export function buildPatch(px: number, pz: number): SmallData {
  const lists: Record<SmallKind, number[]> = { grass: [], fern: [], stone: [], twig: [] };
  const spots = 60;
  const step = PATCH / spots;
  for (let j = 0; j < spots; j++) {
    for (let i = 0; i < spots; i++) {
      const cx = Math.round(px / step) + i;
      const cz = Math.round(pz / step) + j;
      const x = px + (i + hashNoise(cx, cz)) * step;
      const z = pz + (j + hashNoise(cx + 7919, cz)) * step;
      const roll = hashNoise(cx, cz + 5003);
      const size = hashNoise(cx + 313, cz + 71);
      toTrail(x, z, point);
      const side = point.near ? Math.abs(point.d) - trailHalfWidth(point.s) : distanceToTrail(x, z);
      const s = point.near ? point.s : nearestS(x, z);
      const y = heightAt(x, z);
      const gx = (heightAt(x + 0.15, z) - y) / 0.15;
      const gz = (heightAt(x, z + 0.15) - y) / 0.15;
      layersAt(x, z, Math.sqrt(gx * gx + gz * gz), layers);
      const add = (kind: SmallKind, scale: number): void => {
        lists[kind].push(x, y, z, scale, hashNoise(cx + 99, cz + 17) * Math.PI * 2, hashNoise(cx + 4, cz + 1234), gx, gz);
      };
      const wild = smooth((side - 0.1) / 1.2);
      const [, , , rock, forest, grass] = layers as unknown as [number, number, number, number, number, number];
      if (roll < 0.95 * grass * wild) add('grass', 0.55 + 0.75 * size);
      else if (roll < 0.2 * forest * wild) add('grass', 0.4 + 0.5 * size);
      else if (forest > 0.4 && side > 0.9 && roll > 0.972) add('fern', 0.55 + 0.75 * size);
      else if (forest > 0.3 && side > -0.4 && roll > 0.93 && roll < 0.945) add('twig', 0.6 + 0.8 * size);
      else if (roll > 0.945) {
        // Loose stones: a few on the trail, many along its edges and on rock.
        const many = side < -1 ? 0.12 : 0.5 + rock * 0.5;
        const muddy = s > 1200 && s < 1900 ? 0.4 : 1;
        if (hashNoise(cx + 55, cz + 2) < many * muddy) add('stone', side < -0.6 ? 0.02 + 0.03 * size : 0.03 + 0.13 * size * size * size + 0.03 * size);
      }
    }
  }
  return {
    grass: Float32Array.from(lists.grass), fern: Float32Array.from(lists.fern),
    stone: Float32Array.from(lists.stone), twig: Float32Array.from(lists.twig),
  };
}
