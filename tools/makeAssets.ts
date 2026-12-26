/**
 * npm run assets: turns the originals in assets-original into the small files the game loads.
 * Run `npm run assets:get` first. Ground layers must keep the order in GROUND below.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, prune, quantize, simplifyPrimitive, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp, { type OverlayOptions } from 'sharp';
import { Rng } from '../src/core/rng.ts';

const FROM = 'assets-original';
const TO = 'public/assets';
let bytes = 0;
function write(path: string, data: Uint8Array): void {
  writeFileSync(join(TO, path), data);
  bytes += data.length;
}
for (const folder of ['textures', 'models']) mkdirSync(join(TO, folder), { recursive: true });

// ------------------------------------------------------------------ ground
const GROUND: readonly [name: string, source: string][] = [
  ['packed', 'rocky_trail_02'], ['loose', 'brown_mud_dry'], ['mud', 'brown_mud_02'],
  ['rock', 'rock_boulder_dry'], ['forest', 'forrest_ground_01'], ['grass', 'aerial_grass_rock'],
];
const channel = (path: string, index: 0 | 1 | 2): Promise<Buffer> => sharp(path).removeAlpha().toColourspace('srgb').extractChannel(index).raw().toBuffer();

for (const [name, source] of GROUND) {
  const folder = join(FROM, 'textures', source);
  write(`textures/${name}-color.jpg`, await sharp(join(folder, 'Diffuse.jpg')).jpeg({ quality: 80, mozjpeg: true }).toBuffer());
  // Red and green: the normal. Blue: roughness. No colour averaging, or the bumps get blocky.
  const [nx, ny, rough, height] = await Promise.all([
    channel(join(folder, 'nor_gl.jpg'), 0), channel(join(folder, 'nor_gl.jpg'), 1), channel(join(folder, 'arm.jpg'), 1),
    sharp(join(folder, 'Displacement.jpg')).toColourspace('b-w').normalise().raw().toBuffer(),
  ]);
  const size = Math.sqrt(nx.length);
  const packed = Buffer.alloc(nx.length * 3);
  for (let i = 0; i < nx.length; i++) {
    packed[i * 3] = nx[i]!;
    packed[i * 3 + 1] = ny[i]!;
    packed[i * 3 + 2] = rough[i]!;
  }
  write(`textures/${name}-bumps.jpg`, await sharp(packed, { raw: { width: size, height: size, channels: 3 } })
    .jpeg({ quality: 84, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer());
  write(`textures/${name}-height.jpg`, await sharp(height, { raw: { width: size, height: size, channels: 1 } })
    .resize(512).jpeg({ quality: 78, mozjpeg: true }).toBuffer());
}

// ------------------------------------------------------------------ trees: one picture with a branch and bark
const TWIG = join(FROM, 'fir', 'textures_fir_sapling_medium_twigs_diff_1k.jpg');
/** Cuts one twig out of its black background. */
async function twig(left: number, top: number, width: number, height: number): Promise<{ data: Buffer; width: number; height: number }> {
  const { data } = await sharp(TWIG).extract({ left, top, width, height }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const [r, g, b] = [data[i * 3]!, data[i * 3 + 1]!, data[i * 3 + 2]!];
    const light = Math.max(r, g, b);
    // The edge pixels are mixed with black, so brighten them by the amount that was mixed in.
    const alpha = Math.min(1, Math.max(0, (light - 14) / 40));
    const lift = alpha > 0 ? Math.min(2.2, 1 / Math.max(alpha, 0.45)) : 1;
    out[i * 4] = Math.min(255, r * lift);
    out[i * 4 + 1] = Math.min(255, g * lift);
    out[i * 4 + 2] = Math.min(255, b * lift);
    out[i * 4 + 3] = alpha * 255;
  }
  return { data: out, width, height };
}
const twigs = await Promise.all([twig(318, 405, 345, 390), twig(655, 460, 325, 385), twig(668, 40, 295, 335), twig(195, 40, 235, 280)]);
const rng = new Rng(5);
const W = 1024;
const H = 512;
const layers: OverlayOptions[] = [];
async function place(index: number, x: number, y: number, size: number, degrees: number): Promise<void> {
  const t = twigs[index % twigs.length]!;
  const image = await sharp(t.data, { raw: { width: t.width, height: t.height, channels: 4 } }).resize({ height: Math.round(size) })
    .rotate(degrees, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer({ resolveWithObject: true });
  layers.push({ input: image.data, left: Math.round(x - image.info.width / 2), top: Math.round(y - image.info.height / 2) });
}
// The branch runs from the trunk on the left to its tip on the right. Twigs point up in the source picture.
for (let i = 0; i < 26; i++) {
  const t = i / 26;
  const x = 60 + t * 770;
  const size = 235 * (1 - 0.45 * t) * (0.55 + 0.45 * Math.min(1, t * 4));
  for (const side of [-1, 1]) {
    await place(Math.floor(rng.range(0, 4)), x + rng.range(-14, 14), H / 2 + side * size * 0.36, size, 90 + side * rng.range(38, 58));
  }
}
await place(0, 880, H / 2, 240, 90);
const stem = Buffer.from(`<svg width="${W}" height="${H}"><path d="M0 250 L900 254 L900 258 L0 264 Z" fill="#3b2d20"/></svg>`);
const branch = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([...layers.slice(0, 26), { input: stem }, ...layers.slice(26)].map((l) => ({ ...l }))).raw().toBuffer();
// Clear pixels take a needle colour, so small sizes do not get black edges.
let sum = [0, 0, 0];
let count = 0;
for (let i = 0; i < branch.length; i += 4) if (branch[i + 3]! > 200) { sum = sum.map((v, c) => v + branch[i + c]!); count++; }
const mean = sum.map((v) => v / count);
for (let i = 0; i < branch.length; i += 4) {
  const a = branch[i + 3]! / 255;
  for (let c = 0; c < 3; c++) branch[i + c] = Math.round(branch[i + c]! * a + mean[c]! * (1 - a));
}
const bark = await sharp(join(FROM, 'textures', 'pine_bark', 'Diffuse.jpg')).resize(512, 512).modulate({ saturation: 0.55, brightness: 0.8 })
  .ensureAlpha().raw().toBuffer();
// Left two thirds: the branch. Right third: bark.
write('textures/tree.webp', await sharp({ create: { width: 1536, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([
    { input: branch, raw: { width: W, height: H, channels: 4 }, left: 0, top: 0 },
    { input: bark, raw: { width: 512, height: 512, channels: 4 }, left: W, top: 0 },
  ]).webp({ quality: 82, alphaQuality: 90, exact: true }).toBuffer());

// ------------------------------------------------------------------ rocks and wood
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const MODELS: readonly [file: string, source: string, triangles: number][] = [
  ['rocks', 'rock_moss_set_01', 900],
];
for (const [file, source, triangles] of MODELS) {
  const doc = await io.read(join(FROM, 'models', source, 'model.gltf'));
  await doc.transform(weld(), flatten());
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const now = (primitive.getIndices()?.getCount() ?? 0) / 3;
      simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio: Math.min(1, triangles / now), error: 0.08 });
    }
  }
  await doc.transform(dedup(), prune(), quantize());
  for (const texture of doc.getRoot().listTextures()) {
    const small = await sharp(texture.getImage()!).resize(512).jpeg({ quality: 80, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer();
    texture.setImage(new Uint8Array(small)).setMimeType('image/jpeg');
  }
  write(`models/${file}.glb`, await io.writeBinary(doc));
  console.log(file, doc.getRoot().listMeshes().map((m) => `${m.getName()} ${(m.listPrimitives()[0]!.getIndices()!.getCount() / 3)}`).join(', '));
}

// ------------------------------------------------------------------ sky
write('textures/sky.hdr', readFileSync(join(FROM, 'sky.hdr')));
console.log(`${(bytes / 1e6).toFixed(1)} MB written`);
