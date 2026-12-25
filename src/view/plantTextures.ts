import { CanvasTexture, SRGBColorSpace } from 'three/webgpu';
import { Rng } from '../core/rng.ts';
import { SPECIES } from '../world/objects.ts';

/** Leaves, grass and blots drawn at load. See-through parts use alpha. */

type Draw = (g: CanvasRenderingContext2D, w: number, h: number, rng: Rng) => void;
function draw(w: number, h: number, seed: number, paint: Draw): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d')!;
  paint(g, w, h, new Rng(seed));
  // Colour spreads under the see-through parts, or the edges get a dark outline when small.
  const image = g.getImageData(0, 0, w, h);
  const d = image.data;
  let r = 0; let gr = 0; let b = 0; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]! > 200) { r += d[i]!; gr += d[i + 1]!; b += d[i + 2]!; n++; }
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3]! < 8) { d[i] = r / n; d[i + 1] = gr / n; d[i + 2] = b / n; d[i + 3] = 1; }
  }
  g.putImageData(image, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
const rgb = (r: number, g: number, b: number, k: number): string => `rgb(${r * k | 0} ${g * k | 0} ${b * k | 0})`;

function branch(g: CanvasRenderingContext2D, x: number, y: number, angle: number, length: number, needle: number, tint: readonly [number, number, number], rng: Rng): void {
  const steps = length / 2.2;
  for (let i = 0; i < steps; i++) {
    const t = i / steps;
    const px = x + Math.cos(angle) * length * t; const py = y + Math.sin(angle) * length * t;
    const long = needle * (1 - t * 0.6) * rng.range(0.7, 1.2);
    for (const side of [-1, 1]) {
      const a = angle + side * rng.range(0.5, 1);
      g.strokeStyle = rgb(tint[0], tint[1], tint[2], rng.range(0.55, 1.25));
      g.lineWidth = rng.range(1.2, 2.4);
      g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * long, py + Math.sin(a) * long); g.stroke();
    }
  }
}

/** A flat spray of needles growing from the left edge to the right. */
export const needleSpray = (tint: readonly [number, number, number], seed: number): CanvasTexture => draw(256, 256, seed, (g, w, h, rng) => {
  g.lineCap = 'round';
  const y = h / 2;
  for (let i = 0; i < 17; i++) {
    const t = 0.03 + (i / 17) * 0.86;
    const side = i % 2 ? 1 : -1;
    branch(g, w * t, y, side * rng.range(0.55, 0.85), w * 0.42 * (1 - t * 0.75), 13, tint, rng);
  }
  branch(g, 4, y, 0, w * 0.95, 15, tint, rng);
  g.strokeStyle = '#4a3626'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(0, y); g.lineTo(w * 0.7, y); g.stroke();
});

type Kind = 'spruce' | 'pine' | 'snag';
function paintTree(kind: Kind, g: CanvasRenderingContext2D, w: number, h: number, rng: Rng): void {
  g.lineCap = 'round';
  g.fillStyle = kind === 'snag' ? '#77706a' : '#3d2f25';
  g.beginPath(); g.moveTo(w / 2 - 4, h); g.lineTo(w / 2 + 4, h); g.lineTo(w / 2 + 1, h * 0.05); g.lineTo(w / 2 - 1, h * 0.05); g.fill();
  if (kind === 'snag') {
    g.strokeStyle = '#6d6660';
    for (let i = 0; i < 16; i++) {
      const y = h * rng.range(0.15, 0.8); const side = rng.next() < 0.5 ? -1 : 1;
      g.lineWidth = rng.range(1, 3);
      g.beginPath(); g.moveTo(w / 2, y); g.lineTo(w / 2 + side * rng.range(10, 40), y - rng.range(2, 22)); g.stroke();
    }
    return;
  }
  if (kind === 'pine') {
    // Flat bunches of needles on the upper half, with gaps between them.
    for (let i = 0; i < 24; i++) {
      const t = i / 24;
      const y = h * (0.05 + t * 0.42); const side = i % 2 ? 1 : -1;
      const out = w * (0.05 + 0.3 * Math.sin(Math.PI * (0.12 + t * 0.75))) * rng.range(0.3, 1.1);
      for (let k = 0; k < 26; k++) {
        const x = w / 2 + side * (out + rng.range(-11, 11)); const yy = y + rng.range(-3.5, 3.5);
        g.strokeStyle = rgb(52, 66, 36, rng.range(0.5, 1.2)); g.lineWidth = rng.range(1.5, 3);
        g.beginPath(); g.moveTo(x - 5, yy + 1); g.lineTo(x + 5, yy - rng.range(-1, 3)); g.stroke();
      }
      g.strokeStyle = '#4a3a2c'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(w / 2, y + 7); g.lineTo(w / 2 + side * out, y + 1); g.stroke();
    }
    return;
  }
  for (let i = 0; i < 150; i++) {
    const t = i / 150;
    const y = h * (0.04 + t * 0.9);
    const wide = (w * 0.43 * t ** 0.85 + 2) * (0.72 + 0.28 * Math.sin(i * 0.9));
    for (const side of [-1, 1]) {
      const reach = wide * rng.range(0.4, 1);
      g.strokeStyle = rgb(48, 66, 36, rng.range(0.5, 1.15));
      g.lineWidth = rng.range(2, 4.5);
      g.beginPath(); g.moveTo(w / 2, y); g.quadraticCurveTo(w / 2 + side * reach * 0.6, y, w / 2 + side * reach, y + reach * 0.22); g.stroke();
    }
  }
}

/** Whole trees for the distance, side by side in the order of SPECIES. */
export const treeCards = (seed: number): CanvasTexture => draw(384, 256, seed, (g, w, h, rng) => {
  SPECIES.forEach((kind, i) => {
    g.save();
    g.beginPath(); g.rect((i * w) / 3 + 2, 0, w / 3 - 4, h); g.clip();
    g.translate((i * w) / 3, 0);
    paintTree(kind, g, w / 3, h, rng);
    g.restore();
  });
});

export const grassTuft = (seed: number): CanvasTexture => draw(256, 128, seed, (g, w, h, rng) => {
  for (let i = 0; i < 95; i++) {
    const x = w * rng.range(0.12, 0.88);
    // Shorter towards the sides, so tufts do not look like cut-out boxes.
    const tall = h * rng.range(0.35, 0.97) * (1 - 0.75 * Math.abs(x / w - 0.5) ** 1.5 * 2.8); const lean = rng.range(-34, 34);
    g.fillStyle = rgb(150, 148, 82, rng.range(0.45, 1.15));
    const wide = rng.range(1.6, 3.4);
    g.beginPath(); g.moveTo(x - wide, h);
    g.quadraticCurveTo(x + lean * 0.25, h - tall * 0.6, x + lean, h - tall);
    g.quadraticCurveTo(x + lean * 0.35 + wide, h - tall * 0.5, x + wide, h); g.fill();
  }
});

export const fern = (seed: number): CanvasTexture => draw(256, 128, seed, (g, w, h, rng) => {
  g.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const angle = -Math.PI * (0.14 + (0.72 * i) / 8) + rng.range(-0.06, 0.06);
    branch(g, w / 2, h - 2, angle, h * rng.range(0.7, 0.98), 17, [86, 118, 48], rng);
  }
});

/** Soft round blob for dust and splashes. */
export const puff = (): CanvasTexture => draw(64, 64, 1, (g, w, h) => {
  const fade = g.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
  fade.addColorStop(0, 'rgb(255 255 255 / 1)'); fade.addColorStop(0.5, 'rgb(255 255 255 / 0.42)'); fade.addColorStop(1, 'rgb(255 255 255 / 0)');
  g.fillStyle = fade; g.fillRect(0, 0, w, h);
});

/** Four blots of mud side by side, for the visor. */
export const mudBlots = (): CanvasTexture => draw(512, 128, 9, (g, _w, h, rng) => {
  for (let n = 0; n < 4; n++) {
    const cx = n * h + h / 2; const cy = h / 2;
    const waves = Array.from({ length: 7 }, () => [rng.next() * 6.3, rng.range(0.02, 0.09)] as const);
    const splat = (x: number, y: number, r: number, tone: number, uneven: number): void => {
      g.fillStyle = rgb(74, 55, 38, tone);
      g.beginPath();
      for (let i = 0; i <= 60; i++) {
        const a = (i / 60) * Math.PI * 2;
        let k = 1;
        waves.forEach(([phase, size], o) => { k += size * uneven * Math.sin(a * (o + 2) + phase + tone * 9); });
        g.lineTo(x + Math.cos(a) * r * k, y + Math.sin(a) * r * k * 0.86);
      }
      g.fill();
    };
    g.filter = 'blur(1.5px)';
    splat(cx, cy, h * 0.26, 0.72, 1.7);
    for (let i = 0; i < 16; i++) {
      const a = rng.next() * 6.3; const far = h * rng.range(0.22, 0.43);
      splat(cx + Math.cos(a) * far, cy + Math.sin(a) * far, h * rng.range(0.008, 0.05), 0.75, 0.8);
    }
    // Thicker lumps catch some light.
    for (let i = 0; i < 9; i++) splat(cx + rng.range(-0.13, 0.13) * h, cy + rng.range(-0.12, 0.12) * h, h * rng.range(0.03, 0.1), rng.range(0.85, 1.25), 1);
    g.filter = 'none';
  }
});

/** A water drop: dark at the top, bright at the bottom, like a tiny upside-down picture of the sky. */
export const waterDrop = (): CanvasTexture => draw(64, 64, 2, (g, w, h) => {
  const body = g.createRadialGradient(w / 2, h * 0.5, 2, w / 2, h / 2, w * 0.46);
  body.addColorStop(0, 'rgb(150 160 170 / 0.1)'); body.addColorStop(0.75, 'rgb(170 180 190 / 0.22)');
  body.addColorStop(0.93, 'rgb(20 26 32 / 0.34)'); body.addColorStop(1, 'rgb(20 26 32 / 0)');
  g.fillStyle = body; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgb(255 255 255 / 0.55)'; g.lineWidth = 3; g.lineCap = 'round';
  g.beginPath(); g.arc(w / 2, h / 2, w * 0.32, 0.5, 1.9); g.stroke();
});
