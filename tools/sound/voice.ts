import { Rng } from '../../src/core/rng.ts';
import { biquad, chain, fade, fill, filterOnce, mix, noise, peak, RATE } from './dsp.ts';

/** Air through the mouth and nose, heard from inside a helmet. */
export function breath(out: boolean, effort: number, seed: number): Float32Array {
  const rng = new Rng(seed);
  const seconds = (out ? 1.15 : 0.95) - effort * 0.5 + rng.range(-0.06, 0.06);
  const length = Math.round(seconds * RATE);
  const top = out ? 0.18 : 0.6;
  const shape = (t: number): number => {
    const u = t / seconds;
    return u < top ? Math.sin((u / top) * Math.PI / 2) ** 1.5 : Math.cos(((u - top) / (1 - top)) * Math.PI / 2) ** (out ? 1.6 : 1);
  };
  const v = rng.range(0.92, 1.08);
  const air = noise(length, rng);
  const throat = filterOnce(air, biquad('band', (out ? 620 : 1050) * v, 1.6));
  const mouth = filterOnce(air, biquad('band', (out ? 1350 : 2100) * v, 2.2));
  const teeth = filterOnce(air, biquad('band', (out ? 2900 : 3900) * v, 1.2));
  const sum = mix([throat, 1], [mouth, 0.8 + effort * 0.4], [teeth, 0.12 + effort * 0.25]);
  return peak(fade(sum.map((x, i) => x * shape(i / RATE)), 0.02, 0.05), 0.35 + 0.4 * effort);
}

/** A voice: buzzing vocal cords shaped by the throat. `strength` runs from 0 to 1. */
export function grunt(strength: number, seed: number, groan = false): Float32Array {
  const rng = new Rng(seed);
  const seconds = groan ? rng.range(0.8, 1.15) : 0.16 + strength * 0.2 + rng.range(0, 0.05);
  const length = Math.round(seconds * RATE);
  const base = (groan ? 108 : 118 + strength * 34) * rng.range(0.93, 1.08);
  let phase = 0;
  let shake = 0;
  const air = noise(length, rng);
  const source = fill(length, (i, t) => {
    const u = t / seconds;
    shake += (rng.range(-1, 1) - shake) * 0.002;
    const glide = groan ? 1.12 - 0.42 * u + 0.05 * Math.sin(t * 31) : 1.18 - 0.4 * u;
    phase += (base * glide * (1 + shake * 0.5)) / RATE;
    const p = phase % 1;
    const cords = p < 0.6 ? Math.sin((p / 0.6) * Math.PI) ** 2 : -0.35 * Math.exp(-(p - 0.6) * 14);
    const attack = Math.min(1, t / (groan ? 0.07 : 0.018));
    const tail = (1 - u) ** (groan ? 1.1 : 1.5);
    return (cords - 0.2 + air[i]! * (0.16 + 0.3 * u)) * attack * tail;
  });
  // Mouth shapes between "uh" and "oh".
  const v = rng.range(0.94, 1.07);
  const [f1, f2, f3] = groan ? [520 * v, 980 * v, 2450] : [610 * v + strength * 90, 1130 * v, 2500];
  const sum = mix(
    [filterOnce(source, biquad('band', f1!, 5)), 1], [filterOnce(source, biquad('band', f2!, 7)), 0.75],
    [filterOnce(source, biquad('band', f3!, 8)), 0.25], [filterOnce(source, biquad('low', 260)), 0.35],
  );
  const helmet = filterOnce(sum, chain(biquad('low', 3800), biquad('peak', 420, 1, 3)));
  return peak(fade(helmet, 0.004, 0.05), 0.4 + 0.5 * strength);
}

/** Sucking in air through the teeth. */
export function gasp(seed: number): Float32Array {
  const rng = new Rng(seed);
  const seconds = rng.range(0.28, 0.4);
  const air = noise(Math.round(seconds * RATE), rng);
  const rising = biquad('band', 1900 * rng.range(0.9, 1.1), 1.4);
  const teeth = biquad('band', 4300 * rng.range(0.9, 1.1), 1.8);
  return peak(fade(air.map((x, i) => (rising(x) + 0.7 * teeth(x)) * (i / air.length) ** 0.6), 0.015, 0.04), 0.75);
}
