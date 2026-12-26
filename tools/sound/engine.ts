import { Rng } from '../../src/core/rng.ts';
import { addAt, biquad, chain, fill, filterLoop, level, mix, noise, RATE, type Filter } from './dsp.ts';

/**
 * A 450 single: one bang every two turns of the crank, sent down an exhaust pipe that
 * rings, plus intake honk and the clatter of the valve gear.
 */
export function engineLoop(rpm: number, load: 0 | 1, seed: number): { samples: Float32Array; rpm: number } {
  const rng = new Rng(seed);
  const bangs = Math.max(14, Math.round((1.4 * rpm) / 120));
  const length = Math.round((bangs * RATE * 120) / rpm);
  const exactRpm = (bangs * 120 * RATE) / length;
  const period = length / bangs;
  const high = rpm / 11000;

  const exhaust = new Float32Array(length);
  const intake = new Float32Array(length);
  const clatter = new Float32Array(length);
  // The burnt gas leaves in a sharp push, then the pipe sucks back.
  const pushMs = load ? 1.5 - 0.7 * high : 2.4 - 1.1 * high;
  const pulse = fill(Math.round(Math.min(period * 0.9, RATE * 0.03)), (_i, t) => {
    const u = (t * 1000) / pushMs;
    return u * Math.exp(1 - u) - 0.42 * (u / 3.2) * Math.exp(1 - u / 3.2);
  });
  const uneven = load ? 0.07 : 0.26;
  for (let k = 0; k < bangs; k++) {
    const at = k * period + (load ? 0 : rng.range(0, 0.012) * period);
    const strength = 1 + rng.range(-uneven, uneven);
    addAt(exhaust, pulse, at, strength, true);
    // Hot gas hisses while it rushes out.
    const hiss = fill(pulse.length, (i) => (rng.next() * 2 - 1) * Math.max(0, pulse[i]!) ** 1.3);
    addAt(exhaust, hiss, at, strength * (load ? 0.5 : 0.22), true);
    addAt(intake, pulse, at + period * 0.52, load ? strength : 0.25, true);
    // Two valve ticks per bang, and one from the piston on every turn.
    for (const [when, gain] of [[0.21, 0.8], [0.58, 1], [0.02, 0.5], [0.51, 0.45]] as const) {
      const tick = fill(Math.round(RATE * 0.004), (_i, t) => (rng.next() * 2 - 1) * Math.exp(-t * 1400));
      addAt(clatter, tick, at + when * period, gain * rng.range(0.6, 1.1), true);
    }
  }

  const pipe = (): Filter => {
    const delay = new Float32Array(Math.round(RATE * 0.0046));
    let index = 0;
    let soft = 0;
    return (x) => {
      const back = delay[index]!;
      soft += (back - soft) * 0.42;
      const y = x - soft * (load ? 0.58 : 0.5);
      delay[index] = y;
      index = (index + 1) % delay.length;
      return y;
    };
  };
  const body = filterLoop(exhaust, () => chain(
    pipe(), biquad('high', 45), biquad('peak', 125, 1.2, 5), biquad('peak', 310, 1.6, 4),
    biquad('peak', 880, 1.4, load ? 5 : 1), biquad('peak', 2300, 1.1, load ? 4 : -3), biquad('low', load ? 7500 : 3600),
  ));
  // Loud exhausts are far from linear: this adds the bark.
  const bark = level(body, load ? 0.5 : 0.26).map((v) => Math.tanh(v * (load ? 2.1 : 1.1)));
  const honk = filterLoop(intake, () => chain(biquad('band', 240 + 260 * high, 1.8), biquad('peak', 620, 2, 6)));
  const ticks = filterLoop(clatter, () => chain(biquad('high', 1800), biquad('peak', 3900, 2, 7), biquad('low', 9000)));
  const air = filterLoop(noise(length, rng), () => chain(biquad('band', 1500 + 2200 * high, 0.7)));
  const mixed = mix([bark, 1], [level(honk, 0.2), load ? 0.75 : 0.2], [level(ticks, 0.1), 0.45 + 0.5 * high],
    [level(air, 0.08), (load ? 0.9 : 0.4) * high]);
  const settled = filterLoop(mixed, () => biquad('high', 35));
  return { samples: level(settled, 0.2), rpm: exactRpm };
}
