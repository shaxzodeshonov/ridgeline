import { Rng } from '../../src/core/rng.ts';
import {
  addAt, biquad, chain, fade, fill, filterLoop, filterOnce, level, mix, noise, peak, RATE, seconds, times, wobble,
} from './dsp.ts';

type Loop = Float32Array;

/** Random little knocks: stones, drops, bubbles. `perSecond` of them, wrapped into a loop. */
function knocks(length: number, rng: Rng, perSecond: number, ring: (rng: Rng) => { hz: number; decay: number; noise: number }): Loop {
  const out = new Float32Array(length);
  const count = Math.round((length / RATE) * perSecond);
  for (let k = 0; k < count; k++) {
    const { hz, decay, noise: rough } = ring(rng);
    const part = fill(Math.round((RATE * 5) / decay), (_i, t) =>
      ((1 - rough) * Math.sin(2 * Math.PI * hz * t) + rough * (rng.next() * 2 - 1)) * Math.exp(-t * decay));
    addAt(out, part, rng.next() * length, rng.next() ** 2.2, true);
  }
  return out;
}

const bandLoop = (length: number, rng: Rng, hz: number, q: number): Loop => filterLoop(noise(length, rng), () => biquad('band', hz, q));

export function tyreLoops(): Record<string, Loop> {
  const n = RATE * 2;
  const r = (seed: number): Rng => new Rng(seed);
  const packed = mix(
    [level(filterLoop(noise(n, r(1)), () => chain(biquad('low', 420), biquad('high', 60))), 0.2), 1],
    [level(bandLoop(n, r(2), 1500, 0.6), 0.1), 0.45],
    [level(knocks(n, r(3), 90, (g) => ({ hz: g.range(900, 2600), decay: 380, noise: 0.6 })), 0.1), 0.5],
  );
  const loose = mix(
    [level(filterLoop(noise(n, r(4)), () => biquad('low', 600)), 0.15), 0.7],
    [level(knocks(n, r(5), 900, (g) => ({ hz: g.range(1300, 5200), decay: g.range(300, 900), noise: 0.45 })), 0.2), 1],
    [level(bandLoop(n, r(6), 3200, 0.5), 0.1), 0.6],
  );
  const mud = mix(
    [level(times(filterLoop(noise(n, r(7)), () => chain(biquad('low', 700), biquad('peak', 330, 2, 8))), wobble(n, r(8), 7, 1)), 0.2), 1],
    [level(knocks(n, r(9), 60, (g) => ({ hz: g.range(180, 620), decay: g.range(50, 130), noise: 0.15 })), 0.2), 0.9],
    [level(times(bandLoop(n, r(10), 1700, 0.9), wobble(n, r(11), 9, 1.2)), 0.1), 0.6],
  );
  const rock = mix(
    [level(filterLoop(noise(n, r(12)), () => chain(biquad('band', 750, 0.7))), 0.18), 1],
    [level(knocks(n, r(13), 45, (g) => ({ hz: g.range(420, 1500), decay: g.range(120, 260), noise: 0.3 })), 0.2), 0.8],
    [level(bandLoop(n, r(14), 2600, 0.6), 0.1), 0.7],
  );
  const roots = mix(
    [packed, 0.6],
    [level(knocks(n, r(15), 16, (g) => ({ hz: g.range(110, 260), decay: g.range(35, 70), noise: 0.2 })), 0.22), 1.1],
    [level(knocks(n, r(16), 50, (g) => ({ hz: g.range(700, 1900), decay: 260, noise: 0.8 })), 0.1), 0.6],
  );
  const puddle = mix(
    [level(times(filterLoop(noise(n, r(17)), () => chain(biquad('high', 900), biquad('low', 7000))), wobble(n, r(18), 8, 0.7)), 0.2), 1],
    [level(knocks(n, r(19), 130, (g) => ({ hz: g.range(500, 1900), decay: g.range(60, 160), noise: 0.05 })), 0.15), 0.8],
    [level(filterLoop(noise(n, r(20)), () => biquad('low', 380)), 0.1), 0.7],
  );
  /** Dirt torn up by a spinning or sliding wheel. */
  const slide = mix(
    [level(times(bandLoop(n, r(21), 1050, 0.8), wobble(n, r(22), 14, 0.8)), 0.2), 1],
    [level(knocks(n, r(23), 500, (g) => ({ hz: g.range(700, 3000), decay: 420, noise: 0.7 })), 0.18), 0.9],
    [level(filterLoop(noise(n, r(24)), () => biquad('low', 260)), 0.15), 0.6],
  );
  return Object.fromEntries(Object.entries({ packed, loose, mud, rock, roots, puddle, slide }).map(([k, v]) => [k, level(v, 0.17)]));
}

export function weatherLoops(): Record<string, Loop> {
  const windLength = RATE * 7;
  const wind = level(mix(
    [level(times(filterLoop(noise(windLength, new Rng(31)), () => chain(biquad('low', 520), biquad('high', 70))), wobble(windLength, new Rng(32), 0.7, 0.45)), 0.2), 1],
    [level(times(bandLoop(windLength, new Rng(33), 1300, 0.7), wobble(windLength, new Rng(34), 1.1, 0.7)), 0.1), 0.6],
  ), 0.17);
  const gustLength = RATE * 9;
  const storm = level(mix(
    [level(times(bandLoop(gustLength, new Rng(35), 330, 4), wobble(gustLength, new Rng(36), 0.35, 1.1)), 0.2), 0.8],
    [level(times(bandLoop(gustLength, new Rng(37), 560, 6), wobble(gustLength, new Rng(38), 0.45, 1.3)), 0.2), 0.5],
    [level(times(filterLoop(noise(gustLength, new Rng(39)), () => biquad('low', 300)), wobble(gustLength, new Rng(40), 0.3, 0.7)), 0.2), 1],
  ), 0.17);
  const rainLength = RATE * 5;
  // Fast taps on a hollow shell over a wash of falling rain.
  const rain = level(mix(
    [level(filterLoop(noise(rainLength, new Rng(41)), () => chain(biquad('high', 1400), biquad('low', 8000))), 0.1), 0.8],
    [level(filterLoop(knocks(rainLength, new Rng(42), 230, (g) => ({ hz: g.range(650, 1900), decay: g.range(180, 420), noise: 0.35 })), () => biquad('peak', 900, 1.5, 6)), 0.2), 1],
    [level(knocks(rainLength, new Rng(43), 14, (g) => ({ hz: g.range(300, 620), decay: 110, noise: 0.2 })), 0.15), 0.6],
  ), 0.15);
  const forestLength = RATE * 14;
  const leaves = level(times(filterLoop(noise(forestLength, new Rng(44)), () => chain(biquad('high', 1200), biquad('low', 5200))), wobble(forestLength, new Rng(45), 0.3, 0.7)), 0.06);
  const birds = new Float32Array(forestLength);
  const rng = new Rng(46);
  for (let b = 0; b < 9; b++) {
    const start = rng.next() * forestLength;
    const far = rng.range(0.25, 1);
    const pitch = rng.range(2300, 4600);
    const notes = Math.floor(rng.range(2, 7));
    const bend = rng.range(-900, 900);
    for (let k = 0; k < notes; k++) {
      let phase = 0;
      const long = rng.range(0.05, 0.13);
      const chirp = fill(Math.round(long * RATE), (_i, t) => {
        phase += (pitch + bend * (t / long) + 220 * Math.sin(t * 190)) / RATE;
        return Math.sin(phase * Math.PI * 2) * Math.sin((t / long) * Math.PI) ** 2;
      });
      addAt(birds, chirp, start + k * RATE * 0.17, far * 0.1, true);
    }
  }
  const forest = mix([leaves, 1], [birds, 1]);
  const chainLength = RATE * 2;
  const chainLoop = level(filterLoop(knocks(chainLength, new Rng(47), 70, (g) => ({ hz: g.range(2400, 5200), decay: g.range(240, 600), noise: 0.4 })), () => biquad('high', 1500)), 0.1);
  return { wind, storm, rain, forest, chain: chainLoop };
}

export function shots(): Record<string, Float32Array> {
  const out: Record<string, Float32Array> = {};
  const burst = (long: number, seed: number, decay: number, f: () => (x: number) => number): Float32Array => {
    const rng = new Rng(seed);
    const filter = f();
    return fill(Math.round(long * RATE), (_i, t) => filter(rng.next() * 2 - 1) * Math.exp(-t * decay));
  };
  const thump = (hz: number, decay: number, long = 0.25): Float32Array => fill(Math.round(long * RATE), (_i, t) => Math.sin(2 * Math.PI * hz * t * (1 - t * 0.9)) * Math.exp(-t * decay));

  for (let i = 1; i <= 6; i++) {
    const rng = new Rng(100 + i);
    const f = rng.range(0.85, 1.2);
    // Unburnt fuel going off in the pipe: a crack with a hollow ring.
    out[`pop${i}`] = peak(fade(mix(
      [burst(0.16, 110 + i, 55 * f, () => chain(biquad('band', 700 * f, 0.7), biquad('peak', 1900 * f, 1.5, 8))), 1],
      [thump(150 * f, 32), 0.35],
    ), 0.0005, 0.03), 0.85);
  }
  for (let i = 1; i <= 3; i++) {
    out[`shift${i}`] = peak(fade(mix(
      [burst(0.09, 120 + i, 110, () => biquad('band', 1900 + i * 160, 2)), 1], [thump(190 + i * 12, 60, 0.12), 0.7],
      [Float32Array.from([...seconds(0.035), ...burst(0.05, 130 + i, 160, () => biquad('band', 3100, 3))]), 0.6],
    ), 0.0008, 0.02), 0.6);
    out[`clunk${i}`] = peak(fade(mix(
      [thump(78 + i * 7, 20, 0.3), 1], [burst(0.12, 140 + i, 60, () => biquad('band', 620 + i * 90, 1.2)), 0.8],
      [burst(0.05, 143 + i, 140, () => biquad('band', 2500, 2)), 0.35],
    ), 0.001, 0.05), 0.8);
    out[`splash${i}`] = peak(fade(mix(
      [burst(0.7, 150 + i, 6, () => chain(biquad('high', 700), biquad('low', 6000))), 1],
      [filterOnce(knocks(Math.round(RATE * 0.7), new Rng(155 + i), 120, (g) => ({ hz: g.range(500, 1700), decay: 90, noise: 0.05 })), biquad('high', 300)), 0.35],
    ), 0.012, 0.2), 0.7);
    out[`wipe${i}`] = peak(fade(fill(Math.round(RATE * 0.32), ((rng, a, b) => (_i: number, t: number) => {
      const u = t / 0.32;
      const x = rng.next() * 2 - 1;
      return (a(x) * (1 - u) + b(x) * u) * Math.sin(u * Math.PI) ** 0.7;
    })(new Rng(160 + i), biquad('band', 900, 1.5), biquad('band', 1700, 1.5))), 0.01, 0.04), 0.5);
    const rng = new Rng(170 + i);
    const long = 6.5;
    const rumble = biquad('low', 150 - i * 20);
    const crackle = biquad('band', 900, 0.6);
    const hits = Array.from({ length: 9 }, () => ({ at: rng.next() ** 1.6 * 4, gain: rng.range(0.3, 1), decay: rng.range(0.9, 2.4) }));
    out[`thunder${i}`] = peak(fade(fill(Math.round(long * RATE), (_i, t) => {
      const x = rng.next() * 2 - 1;
      let roll = 0;
      for (const h of hits) if (t > h.at) roll += h.gain * Math.min(1, (t - h.at) * 12) * Math.exp(-(t - h.at) * h.decay);
      return rumble(x) * roll * 4 + crackle(x) * Math.exp(-t * 5) * 0.8;
    }), 0.004, 1.2), 0.9);
  }
  out.crash = peak(fade(mix(
    [thump(62, 11, 0.6), 1], [burst(0.9, 181, 7, () => chain(biquad('band', 480, 0.6))), 1.1],
    [filterOnce(knocks(Math.round(RATE * 0.9), new Rng(182), 40, (g) => ({ hz: g.range(500, 2900), decay: g.range(25, 90), noise: 0.25 })), biquad('high', 300)), 0.28],
  ), 0.001, 0.25), 0.95);
  // Two kicks of the starter, then the first bangs.
  const start = new Float32Array(Math.round(RATE * 1.1));
  for (let k = 0; k < 7; k++) addAt(start, burst(0.07, 190 + k, 45, () => biquad('band', 420 + k * 25, 1.4)), RATE * (0.05 + k * 0.095), 0.6);
  for (let k = 0; k < 6; k++) addAt(start, thump(118, 34, 0.12), RATE * (0.68 + k * 0.066), 0.5 + k * 0.1);
  out.start = peak(fade(start, 0.002, 0.1), 0.7);
  const stop = new Float32Array(Math.round(RATE * 0.8));
  for (let k = 0, at = 0; k < 6; k++, at += 0.06 + k * 0.022) addAt(stop, thump(105 - k * 6, 30, 0.16), RATE * at, 1 - k * 0.15);
  out.stop = peak(fade(stop, 0.002, 0.2), 0.6);
  const beep = (hz: number, long: number): Float32Array => fade(fill(Math.round(long * RATE), (_i, t) => 0.4 * (Math.sin(2 * Math.PI * hz * t) + 0.25 * Math.sin(4 * Math.PI * hz * t))), 0.004, long * 0.6);
  out.count = beep(520, 0.16);
  out.go = beep(1040, 0.42);
  out.split = mix([beep(780, 0.12), 0.8], [Float32Array.from([...seconds(0.09), ...beep(1170, 0.2)]), 0.8]);
  out.click = fade(burst(0.03, 199, 220, () => biquad('band', 1600, 2)).map((v) => v * 1.4), 0.001, 0.01);
  return out;
}
