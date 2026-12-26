import { writeFileSync } from 'node:fs';
import { Rng } from '../../src/core/rng.ts';

/** Small signal-processing kit for tools/makeSounds.ts. Everything is mono. */
export const RATE = 48000;

export type Filter = (x: number) => number;

/** Standard second-order filters (RBJ audio EQ cookbook). */
export function biquad(type: 'low' | 'high' | 'band' | 'peak', hz: number, q = 0.707, gainDb = 0, rate = RATE): Filter {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.45)) / rate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a = 10 ** (gainDb / 40);
  let b0 = 0; let b1 = 0; let b2 = 0;
  let a0 = 1 + alpha; const a1 = -2 * cos; let a2 = 1 - alpha;
  if (type === 'low') { b1 = 1 - cos; b0 = b1 / 2; b2 = b0; }
  else if (type === 'high') { b1 = -(1 + cos); b0 = -b1 / 2; b2 = b0; }
  else if (type === 'band') { b0 = alpha; b2 = -alpha; }
  else { b0 = 1 + alpha * a; b1 = a1; b2 = 1 - alpha * a; a0 = 1 + alpha / a; a2 = 1 - alpha / a; }
  let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0;
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

export const chain = (...filters: Filter[]): Filter => (x) => { let y = x; for (const f of filters) y = f(y); return y; };

export const seconds = (s: number): Float32Array => new Float32Array(Math.round(s * RATE));

export function fill(length: number, f: (i: number, t: number) => number): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = f(i, i / RATE);
  return out;
}

export const noise = (length: number, rng: Rng): Float32Array => fill(length, () => rng.next() * 2 - 1);

/** Filters a loop as if it had been playing forever, so its end runs into its start. */
export function filterLoop(input: Float32Array, make: () => Filter): Float32Array {
  const f = make();
  const passes = Math.max(2, Math.ceil(RATE / input.length) + 1);
  const out = new Float32Array(input.length);
  for (let p = 0; p < passes; p++) for (let i = 0; i < input.length; i++) out[i] = f(input[i]!);
  return out;
}

export function filterOnce(input: Float32Array, f: Filter): Float32Array {
  return input.map((x) => f(x));
}

export function mix(...parts: readonly (readonly [Float32Array, number])[]): Float32Array {
  const out = new Float32Array(Math.max(...parts.map(([p]) => p.length)));
  for (const [part, gain] of parts) for (let i = 0; i < part.length; i++) out[i]! += part[i]! * gain;
  return out;
}

/** Adds `part` into `out` starting at a sample, wrapping round the end for loops. */
export function addAt(out: Float32Array, part: Float32Array, start: number, gain: number, wrap = false): void {
  for (let i = 0; i < part.length; i++) {
    let at = Math.floor(start) + i;
    if (at >= out.length) {
      if (!wrap) return;
      at %= out.length;
    }
    out[at]! += part[i]! * gain;
  }
}

export function rms(x: Float32Array): number {
  let sum = 0;
  for (const v of x) sum += v * v;
  return Math.sqrt(sum / x.length);
}

/** Same loudness for every file, with a soft ceiling so nothing clips. */
export function level(x: Float32Array, target: number): Float32Array {
  const gain = target / Math.max(1e-9, rms(x));
  return x.map((v) => Math.tanh(v * gain * 1.05) * 0.95);
}

export function peak(x: Float32Array, target: number): Float32Array {
  let most = 1e-9;
  for (const v of x) most = Math.max(most, Math.abs(v));
  return x.map((v) => (v / most) * target);
}

/** Short fades so a one-shot never starts or ends with a click. */
export function fade(x: Float32Array, inSeconds: number, outSeconds: number): Float32Array {
  const a = inSeconds * RATE;
  const b = outSeconds * RATE;
  return x.map((v, i) => v * Math.min(1, i / a) * Math.min(1, (x.length - 1 - i) / b));
}

/** Slow random wobble around 1 that joins up at the ends. */
export function wobble(length: number, rng: Rng, hz: number, depth: number): Float32Array {
  const turns = Math.max(1, Math.round((length / RATE) * hz));
  const parts = Array.from({ length: 5 }, (_, i) => ({ n: turns * (i + 1) - Math.floor(rng.range(0, turns)), p: rng.range(0, 6.28), a: 1 / (i + 1) }));
  return fill(length, (i) => {
    let v = 0;
    for (const { n, p, a } of parts) v += a * Math.sin((i / length) * Math.PI * 2 * n + p);
    return Math.max(0, 1 + depth * v * 0.6);
  });
}

export const times = (a: Float32Array, b: Float32Array): Float32Array => a.map((v, i) => v * b[i]!);

/** 16-bit WAV. Has no hidden padding, so loops stay gapless. `half` stores 24 kHz. */
export function saveWav(file: string, x: Float32Array, half = false): void {
  let data = x;
  let rate = RATE;
  if (half) {
    const smooth = filterOnce(x, chain(biquad('low', 9500), biquad('low', 9500)));
    data = fill(Math.floor(x.length / 2), (i) => smooth[i * 2]!);
    rate = RATE / 2;
  }
  const buffer = Buffer.alloc(44 + data.length * 2);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + data.length * 2, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(data.length * 2, 40);
  for (let i = 0; i < data.length; i++) buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, data[i]!)) * 32767), 44 + i * 2);
  writeFileSync(file, buffer);
}
