import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace } from 'three/webgpu';
import { Rng } from '../core/rng.ts';

/** Ground materials, calculated at load so nothing has to be downloaded. Every one repeats without a seam. */
export const LAYERS = ['packed', 'loose', 'mud', 'rock', 'floor'] as const;
const SIZE = 512;
const COUNT = SIZE * SIZE;

type Field = Float32Array;
type Rgb = readonly [number, number, number];

/** Repeating noise with `cells` lumps across, 0 to 1. */
function lumps(cells: number, rng: Rng): Field {
  const points = Float32Array.from({ length: cells * cells }, () => rng.next());
  const out = new Float32Array(COUNT);
  const scale = cells / SIZE;
  for (let y = 0; y < SIZE; y++) {
    const gy = y * scale; const iy = Math.floor(gy); const ty = gy - iy; const v = ty * ty * (3 - 2 * ty);
    const a = (iy % cells) * cells; const b = ((iy + 1) % cells) * cells;
    for (let x = 0; x < SIZE; x++) {
      const gx = x * scale; const ix = Math.floor(gx); const tx = gx - ix; const u = tx * tx * (3 - 2 * tx);
      const l = ix % cells; const r = (ix + 1) % cells;
      const top = points[a + l]! + (points[a + r]! - points[a + l]!) * u;
      const low = points[b + l]! + (points[b + r]! - points[b + l]!) * u;
      out[y * SIZE + x] = top + (low - top) * v;
    }
  }
  return out;
}

function layers(cells: number, count: number, rng: Rng, fall = 0.5): Field {
  const out = new Float32Array(COUNT);
  let weight = 1; let total = 0;
  for (let i = 0; i < count && cells <= SIZE; i++, cells *= 2) {
    const part = lumps(cells, rng);
    for (let k = 0; k < COUNT; k++) out[k]! += part[k]! * weight;
    total += weight;
    weight *= fall;
  }
  for (let k = 0; k < COUNT; k++) out[k]! /= total;
  return out;
}

class Canvas {
  readonly height: Field;
  readonly color = new Float32Array(COUNT * 3);
  constructor(height: Field, tint: (h: number, k: number) => Rgb) {
    this.height = height;
    for (let k = 0; k < COUNT; k++) this.color.set(tint(height[k]!, k), k * 3);
  }

  /** Scatters round stones that stand out of the ground. */
  stones(count: number, small: number, large: number, tall: number, colors: readonly Rgb[], rng: Rng): void {
    for (let i = 0; i < count; i++) {
      const cx = rng.next() * SIZE; const cy = rng.next() * SIZE;
      const r = small + (large - small) * rng.next() ** 3;
      const stretch = rng.range(0.65, 1); const turn = rng.next() * Math.PI;
      const cos = Math.cos(turn); const sin = Math.sin(turn);
      const color = colors[Math.floor(rng.next() * colors.length)]!;
      const shade = rng.range(0.75, 1.2);
      const base = this.height[((cy | 0) % SIZE) * SIZE + ((cx | 0) % SIZE)]!;
      const reach = Math.ceil(r + 2);
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const a = (dx * cos + dy * sin) / r; const b = (-dx * sin + dy * cos) / (r * stretch);
          const d = a * a + b * b;
          if (d > 1.35) continue;
          const k = ((Math.floor(cy) + dy + SIZE) % SIZE) * SIZE + ((Math.floor(cx) + dx + SIZE) % SIZE);
          // A dark ring where the stone meets the dirt.
          if (d > 1) { for (let c = 0; c < 3; c++) this.color[k * 3 + c]! *= 0.86; continue; }
          const h = base + tall * (r / large) * Math.sqrt(1 - d * 0.85);
          if (h < this.height[k]!) continue;
          this.height[k] = h;
          for (let c = 0; c < 3; c++) this.color[k * 3 + c] = color[c]! * shade * (0.82 + 0.18 * Math.sqrt(1 - d * 0.9));
        }
      }
    }
  }

  /** Scatters thin lines: needles, twigs and straw. */
  strokes(count: number, long: number, tall: number, colors: readonly Rgb[], rng: Rng): void {
    for (let i = 0; i < count; i++) {
      let x = rng.next() * SIZE; let y = rng.next() * SIZE;
      const turn = rng.next() * Math.PI * 2; const bend = rng.range(-0.03, 0.03);
      const color = colors[Math.floor(rng.next() * colors.length)]!; const shade = rng.range(0.7, 1.25);
      const length = long * rng.range(0.5, 1);
      for (let t = 0; t < length; t++) {
        x += Math.cos(turn + bend * t); y += Math.sin(turn + bend * t);
        const k = ((Math.floor(y) + SIZE) % SIZE) * SIZE + ((Math.floor(x) + SIZE) % SIZE);
        this.height[k]! += (1 - this.height[k]!) * tall;
        for (let c = 0; c < 3; c++) this.color[k * 3 + c] = color[c]! * shade;
      }
    }
  }
}

const blend = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function paint(): { canvas: Canvas; bump: number; rough: number }[] {
  const rng = new Rng(404);
  const fine = layers(64, 4, rng, 0.75);
  const wide = layers(4, 5, rng, 0.6);

  const packed = new Canvas(layers(8, 6, rng, 0.62).map((v, k) => 0.3 + 0.22 * v + 0.1 * fine[k]!),
    (_h, k) => blend([106, 80, 55], [148, 118, 84], clamp01(wide[k]! * 1.3 - 0.2 + (fine[k]! - 0.5) * 0.5)));
  packed.stones(1500, 1.2, 4, 0.12, [[126, 104, 80], [98, 80, 62], [150, 130, 104]], rng);
  packed.stones(110, 4, 9, 0.2, [[134, 118, 98], [112, 98, 84]], rng);

  const loose = new Canvas(layers(16, 5, rng, 0.8).map((v) => 0.2 + 0.35 * v),
    (_h, k) => blend([84, 60, 40], [128, 96, 64], clamp01(fine[k]! * 1.3 - 0.15)));
  loose.stones(5200, 1.4, 6, 0.28, [[118, 90, 62], [92, 68, 46], [140, 114, 84], [104, 90, 74]], rng);
  loose.stones(260, 6, 15, 0.42, [[128, 112, 94], [104, 92, 80], [118, 96, 72]], rng);

  const mudWide = layers(6, 4, rng, 0.45);
  const mud = new Canvas(mudWide.map((v, k) => 0.12 + 0.55 * v * v + 0.05 * fine[k]!),
    (h, k) => blend([44, 32, 22], [82, 61, 43], clamp01(h * 1.5 + (fine[k]! - 0.5) * 0.3)));
  mud.stones(500, 1.2, 5, 0.1, [[70, 56, 42], [58, 44, 32]], rng);

  const crack = layers(5, 5, rng, 0.55);
  const strata = layers(3, 4, rng, 0.6);
  const rock = new Canvas(crack.map((v, k) => {
    const ridge = 1 - Math.abs(v * 2 - 1);
    return clamp01(0.75 - 0.55 * ridge ** 6 + 0.25 * (strata[k]! - 0.5) + 0.12 * (fine[k]! - 0.5));
  }), (h, k) => blend([66, 64, 62], [138, 132, 124], clamp01(h * 0.8 + (fine[k]! - 0.5) * 0.7 + (strata[k]! - 0.5) * 0.7)));
  rock.stones(260, 1.5, 6, 0.08, [[116, 110, 102], [90, 86, 80]], rng);

  const floor = new Canvas(layers(10, 5, rng, 0.7).map((v) => 0.2 + 0.4 * v),
    (_h, k) => blend([58, 48, 30], [84, 92, 46], clamp01(wide[k]! * 2 - 0.55)));
  floor.strokes(9000, 13, 0.25, [[112, 78, 44], [86, 60, 36], [138, 104, 60], [92, 104, 50], [66, 84, 40]], rng);
  floor.strokes(160, 46, 0.5, [[78, 62, 46], [98, 80, 60]], rng);
  floor.stones(90, 3, 9, 0.2, [[104, 98, 86]], rng);

  return [
    { canvas: packed, bump: 5, rough: 0.93 }, { canvas: loose, bump: 9, rough: 0.96 }, { canvas: mud, bump: 5, rough: 0.62 },
    { canvas: rock, bump: 9, rough: 0.8 }, { canvas: floor, bump: 6, rough: 0.97 },
  ];
}

export interface GroundTextures {
  /** Colour, with the height in alpha. */
  color: DataArrayTexture;
  /** Slope x and y, roughness, and how open to the sky. */
  detail: DataArrayTexture;
}

export function createGroundTextures(anisotropy: number): GroundTextures {
  const painted = paint();
  const color = new Uint8Array(COUNT * 4 * painted.length);
  const detail = new Uint8Array(COUNT * 4 * painted.length);
  painted.forEach(({ canvas, bump, rough }, layer) => {
    const h = canvas.height;
    let at = layer * COUNT * 4;
    for (let y = 0; y < SIZE; y++) {
      const up = ((y + SIZE - 1) % SIZE) * SIZE; const down = ((y + 1) % SIZE) * SIZE; const row = y * SIZE;
      for (let x = 0; x < SIZE; x++, at += 4) {
        const k = row + x;
        const left = (x + SIZE - 1) % SIZE; const right = (x + 1) % SIZE;
        const sx = (h[row + left]! - h[row + right]!) * bump; const sy = (h[up + x]! - h[down + x]!) * bump;
        const low = (h[row + left]! + h[row + right]! + h[up + x]! + h[down + x]!) / 4 - h[k]!;
        for (let c = 0; c < 3; c++) color[at + c] = canvas.color[k * 3 + c]!;
        color[at + 3] = clamp01(h[k]!) * 255;
        detail[at] = clamp01(0.5 + sx * 0.5) * 255;
        detail[at + 1] = clamp01(0.5 + sy * 0.5) * 255;
        detail[at + 2] = clamp01(rough - (h[k]! - 0.4) * 0.12) * 255;
        detail[at + 3] = clamp01(1 - low * 7 - (0.35 - h[k]!) * 0.5) * 255;
      }
    }
  });
  const make = (data: Uint8Array<ArrayBuffer>, space: string): DataArrayTexture => {
    const texture = new DataArrayTexture(data, SIZE, SIZE, painted.length);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = anisotropy;
    texture.colorSpace = space;
    texture.needsUpdate = true;
    return texture;
  };
  return { color: make(color, SRGBColorSpace), detail: make(detail, NoColorSpace) };
}
