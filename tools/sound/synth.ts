import { Rng } from '../../src/core/rng.ts';
import { RATE } from './wav.ts';

/** Small building blocks for made-up sounds. Loop versions run round twice, so the ends meet. */

export const seconds = (s: number): number => Math.round(s * RATE);

export function noise(length: number, rng: Rng): Float32Array {
  return Float32Array.from({ length }, () => rng.next() * 2 - 1);
}

type Kind = 'low' | 'high' | 'band';
/** Second-order filter. `loop` primes it with one full pass, so the end flows into the start. */
export function filter(input: Float32Array, kind: Kind, hz: number, q = 0.7, loop = false): Float32Array {
  const w = (2 * Math.PI * Math.min(hz, RATE * 0.45)) / RATE;
  const alpha = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + alpha;
  const b0 = (kind === 'low' ? (1 - c) / 2 : kind === 'high' ? (1 + c) / 2 : alpha) / a0;
  const b1 = (kind === 'low' ? 1 - c : kind === 'high' ? -(1 + c) : 0) / a0;
  const b2 = (kind === 'band' ? -alpha / a0 : b0);
  const a1 = (-2 * c) / a0;
  const a2 = (1 - alpha) / a0;
  const out = new Float32Array(input.length);
  let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0;
  for (let pass = loop ? 0 : 1; pass < 2; pass++) {
    for (let i = 0; i < input.length; i++) {
      const x = input[i]!;
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      out[i] = y;
    }
  }
  return out;
}

export function mix(length: number, ...parts: readonly (readonly [Float32Array, number])[]): Float32Array {
  const out = new Float32Array(length);
  for (const [part, gain] of parts) for (let i = 0; i < Math.min(length, part.length); i++) out[i]! += part[i]! * gain;
  return out;
}

export function shape(input: Float32Array, gain: (t: number, i: number) => number): Float32Array {
  return input.map((v, i) => v * gain(i / RATE, i));
}

export function normalise(input: Float32Array, level: number): Float32Array {
  let most = 1e-9;
  for (const v of input) most = Math.max(most, Math.abs(v));
  return input.map((v) => (v / most) * level);
}

/** Same loudness for every engine loop, then rounded off so no peak clips. */
export function toLoudness(input: Float32Array, rms: number): Float32Array {
  let sum = 0;
  for (const v of input) sum += v * v;
  const gain = rms / Math.sqrt(sum / input.length || 1);
  return input.map((v) => Math.tanh(v * gain * 1.1) / 1.1);
}

/** Slow random wobble between 0 and 1 that repeats exactly over the loop. */
export function wobble(length: number, perLoop: number, rng: Rng): Float32Array {
  const points = Array.from({ length: perLoop }, () => rng.next());
  return Float32Array.from({ length }, (_, i) => {
    const at = (i / length) * perLoop;
    const k = Math.floor(at);
    const t = at - k;
    const s = t * t * (3 - 2 * t);
    return points[k % perLoop]! * (1 - s) + points[(k + 1) % perLoop]! * s;
  });
}

/** Zero at both ends, so a one-shot never clicks. */
export function fadeEnds(input: Float32Array, inS = 0.003, outS = 0.03): Float32Array {
  const a = seconds(inS); const b = seconds(outS); const n = input.length;
  return input.map((v, i) => v * Math.min(1, i / a, (n - 1 - i) / b));
}
