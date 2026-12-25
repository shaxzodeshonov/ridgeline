/**
 * npm run sounds
 * Writes every sound in the game into public/assets/audio. They are calculated, not recorded:
 * stand-ins until real recordings take their place. A file listed in KEEP is never overwritten.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { ENGINE_RPMS, engineLoop, loopFiles } from '../../src/audio/soundList.ts';
import { Rng } from '../../src/core/rng.ts';
import { fadeEnds, filter, mix, noise, normalise, seconds, shape, toLoudness, wobble } from './synth.ts';
import { RATE, writeWav } from './wav.ts';

/** Names of files that are now real recordings. */
const KEEP = new Set<string>();
const FOLDER = 'public/assets/audio';
mkdirSync(FOLDER, { recursive: true });
let total = 0;
let count = 0;
function save(name: string, samples: Float32Array): void {
  if (KEEP.has(name)) {
    if (!existsSync(`${FOLDER}/${name}.wav`)) throw new Error(`${name} is in KEEP but the file is missing.`);
    return;
  }
  total += writeWav(`${FOLDER}/${name}.wav`, loopFiles.includes(name) ? samples : fadeEnds(samples));
  count++;
}

// ------------------------------------------------------------------ engine

/** A single cylinder: one bang every two turns, ringing through the exhaust and the airbox. */
function engineCycle(rpm: number, load: boolean, rng: Rng): Float32Array {
  const cycles = Math.max(12, Math.round((1.4 * rpm) / 120));
  const length = Math.round((cycles * 120 * RATE) / rpm);
  const period = length / cycles;
  const bangs = new Float32Array(length);
  const hiss = noise(length, rng);
  for (let c = 0; c < cycles; c++) {
    // No two bangs are the same, more so off the throttle.
    const strength = 1 + (rng.next() - 0.5) * (load ? 0.22 : 0.6);
    const start = c * period + (rng.next() - 0.5) * period * (load ? 0.004 : 0.015);
    const sharp = (load ? 0.0011 : 0.0022) * (1 + 1500 / rpm);
    for (let k = 0; k < period; k++) {
      const t = k / RATE;
      const at = (Math.floor(start) + k + length) % length;
      const blow = (t / sharp) * Math.exp(1 - t / sharp);
      // The intake sucks half a turn before the next bang.
      const phase = k / period;
      const suck = Math.exp(-(((phase - 0.62) / 0.09) ** 2)) * (load ? 0.3 : 0.08);
      bangs[at]! += strength * (blow * (1 + hiss[at]! * (load ? 0.55 : 0.3)) - suck * (0.6 + 0.6 * hiss[at]!));
    }
  }
  const band = (hz: number, q: number): Float32Array => filter(bangs, 'band', hz, q, true);
  const turn = rpm / 60;
  // Valves and gears: a thin whine locked to the crank.
  const whine = Float32Array.from({ length }, (_, i) => {
    const p = (i / length) * cycles * 2 * Math.PI * 2;
    return Math.sin(p * 7) * 0.5 + Math.sin(p * 13) * 0.35 + Math.sin(p * 21 + Math.sin(p)) * 0.25;
  });
  const body = mix(length,
    [filter(bangs, 'low', load ? 320 : 220, 0.9, true), 0.9],
    [band(105, 3), 1.1],
    [band(235, 4), load ? 1.2 : 0.8],
    [band(540, 3.5), load ? 1.1 : 0.45],
    [band(1150, 3), load ? 0.85 : 0.2],
    [band(2600, 2), load ? 0.5 : 0.08],
    [filter(whine, 'low', 5200, 0.7, true), (load ? 0.018 : 0.028) * Math.min(1, turn / 60)],
  );
  const driven = load ? body.map((v) => Math.tanh(v * 1.6)) : body;
  return toLoudness(filter(driven, 'high', 35, 0.7, true), load ? 0.24 : 0.17);
}

for (const rpm of ENGINE_RPMS) {
  save(engineLoop('on', rpm), engineCycle(rpm, true, new Rng(rpm)));
  save(engineLoop('off', rpm), engineCycle(rpm, false, new Rng(rpm + 1)));
}

/** Bangs at a changing rpm, for starting and stopping. */
function bangsAt(length: number, rpmAt: (t: number) => number, gain: (t: number) => number, rng: Rng): Float32Array {
  const out = new Float32Array(length);
  let phase = 0.9;
  let age = 1;
  for (let i = 0; i < length; i++) {
    const t = i / RATE;
    phase += rpmAt(t) / 120 / RATE;
    age += 1 / RATE;
    if (phase >= 1) { phase -= 1; age = 0; }
    out[i] = (age / 0.002) * Math.exp(1 - age / 0.002) * gain(t) * (1 + (rng.next() - 0.5) * 0.6);
  }
  return mix(length, [filter(out, 'low', 300), 1], [filter(out, 'band', 110, 3), 1], [filter(out, 'band', 480, 3), 0.7]);
}
{
  const rng = new Rng(3);
  const n = seconds(1.3);
  const crank = shape(filter(noise(n, rng), 'band', 900, 2), (t) => (t < 0.55 ? 0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 11) : 0));
  const fire = bangsAt(n, (t) => (t < 0.55 ? 500 : 1800 + 1900 * Math.exp(-((t - 0.75) ** 2) / 0.03)), (t) => (t < 0.5 ? 0.25 : 1), rng);
  save('engine-start', normalise(shape(mix(n, [crank, 0.5], [fire, 1]), (t) => (t > 1 ? (1.3 - t) / 0.3 : 1)), 0.7));
  save('engine-stop', normalise(bangsAt(seconds(0.7), (t) => 1700 * Math.max(0.1, 1 - t / 0.6), (t) => 1 - t / 0.7, rng), 0.5));
}

// ------------------------------------------------------------------ bike noises

for (let i = 1; i <= 2; i++) {
  const rng = new Rng(20 + i);
  const n = seconds(0.09);
  const clunk = mix(n, [filter(noise(n, rng), 'band', 1700 + i * 300, 5), 1], [filter(noise(n, rng), 'band', 320, 4), 1.6]);
  save(`shift-${i}`, normalise(shape(clunk, (t) => Math.exp(-t / 0.014)), 0.5));
}
for (let i = 1; i <= 4; i++) {
  const rng = new Rng(30 + i);
  const n = seconds(0.16);
  const bang = noise(n, rng);
  const pop = mix(n, [filter(bang, 'low', 260 + i * 40, 1.5), 1.6], [filter(bang, 'band', 700 + i * 110, 2), 1]);
  save(`pop-${i}`, normalise(shape(pop, (t) => Math.exp(-t / (0.02 + i * 0.004))), 0.6));
}
for (let i = 1; i <= 3; i++) {
  const rng = new Rng(40 + i);
  const n = seconds(0.25);
  const thud = Float32Array.from({ length: n }, (_, k) => Math.sin((2 * Math.PI * (75 + i * 9) * k) / RATE * (1 + 0.4 * Math.exp(-k / 900))));
  save(`knock-${i}`, normalise(mix(n, [shape(thud, (t) => Math.exp(-t / 0.05)), 1],
    [shape(filter(noise(n, rng), 'band', 900, 3), (t) => Math.exp(-t / 0.012)), 1]), 0.7));
}
for (let i = 1; i <= 3; i++) {
  const rng = new Rng(50 + i);
  const n = seconds(0.7);
  const water = noise(n, rng);
  const drops = wobble(n, 60 + i * 9, rng);
  save(`splash-${i}`, normalise(shape(mix(n, [filter(water, 'band', 700, 0.8), 1], [filter(water, 'high', 2600), 0.35]),
    (t, k) => Math.min(1, t / 0.02) * Math.exp(-t / 0.17) * (0.4 + drops[k]!)), 0.7));
}

// ------------------------------------------------------------------ loops

function gritty(name: string, seed: number, low: number, lowGain: number, high: number, highGain: number, lumps: number, depth: number): void {
  const rng = new Rng(seed);
  const n = seconds(2.5);
  const raw = noise(n, rng);
  const lump = wobble(n, lumps, rng);
  const body = mix(n, [filter(raw, 'low', low, 0.8, true), lowGain], [filter(raw, 'band', high, 0.7, true), highGain]);
  save(name, toLoudness(shape(body, (_t, i) => 1 - depth + depth * 2 * lump[i]! ** 2), 0.14));
}
gritty('tyre-packed', 60, 260, 2.2, 1500, 0.5, 90, 0.35);
gritty('tyre-loose', 61, 420, 1.2, 2900, 1.1, 260, 0.6);
gritty('tyre-mud', 62, 300, 2.4, 620, 0.9, 55, 0.75);
gritty('tyre-rock', 63, 180, 1.4, 3600, 0.6, 130, 0.45);
gritty('tyre-roots', 64, 170, 3, 800, 0.5, 26, 0.9);
gritty('tyre-puddle', 65, 700, 1, 2100, 1.3, 120, 0.55);
gritty('skid', 66, 900, 0.5, 3300, 1.4, 340, 0.55);
gritty('wind', 67, 330, 2, 780, 0.6, 7, 0.4);
{
  const rng = new Rng(70);
  const n = seconds(4);
  const drops = new Float32Array(n);
  // Separate taps on a hard shell, over a soft hiss.
  for (let i = 0; i < 1500; i++) {
    const at = Math.floor(rng.next() * n);
    const strength = rng.next() ** 3;
    const hz = rng.range(900, 3200);
    for (let k = 0; k < 420; k++) drops[(at + k) % n]! += strength * Math.sin((2 * Math.PI * hz * k) / RATE) * Math.exp(-k / 70) * Math.min(1, k / 6);
  }
  save('rain', toLoudness(mix(n, [drops, 0.5], [filter(noise(n, rng), 'band', 2300, 0.5, true), 0.35]), 0.12));

  const leaves = wobble(n, 9, rng);
  const forest = shape(filter(noise(n, rng), 'band', 1300, 0.5, true), (_t, i) => 0.4 + 0.6 * leaves[i]!);
  // Two birds, far away.
  for (const [at, hz] of [[0.7, 3100], [2.6, 3900], [2.85, 3700]] as const) {
    for (let k = 0; k < seconds(0.14); k++) {
      const t = k / RATE;
      forest[seconds(at) + k]! += 0.12 * Math.sin(2 * Math.PI * (hz * t + 90 * Math.sin(t * 90))) * Math.sin((Math.PI * t) / 0.14) ** 2;
    }
  }
  save('forest', toLoudness(forest, 0.08));

  const m = seconds(1);
  const links = new Float32Array(m);
  for (let i = 0; i < 40; i++) {
    const at = Math.floor((i / 40) * m);
    const raw = 0.6 + 0.4 * rng.next();
    for (let k = 0; k < 500; k++) links[(at + k) % m]! += raw * (rng.next() * 2 - 1) * Math.exp(-k / 90) * Math.min(1, k / 8);
  }
  save('chain', toLoudness(filter(links, 'band', 2700, 1.4, true), 0.1));
}
for (let i = 1; i <= 3; i++) {
  const rng = new Rng(80 + i);
  const n = seconds(4.5);
  const roll = wobble(n, 26 + i * 5, rng);
  const crack = shape(filter(noise(n, rng), 'band', 900, 0.6), (t) => Math.exp(-t / 0.09) * (i === 3 ? 0.2 : 0.9));
  const rumble = shape(filter(filter(noise(n, rng), 'low', 120, 0.8), 'low', 170), (t, k) => Math.min(1, t / 0.05) * Math.exp(-t / 1.5) * (0.25 + roll[k]!));
  save(`thunder-${i}`, normalise(mix(n, [crack, 0.5], [normalise(rumble, 1), 1]), 0.85));
}

// ------------------------------------------------------------------ rider

/** A breath is shaped noise through a mouth: louder and brighter when working hard. */
function breath(name: string, seed: number, inS: number, outS: number, bright: number, level: number): void {
  const rng = new Rng(seed);
  const gap = 0.06;
  const n = seconds(inS + gap + outS + 0.05);
  const air = noise(n, rng);
  const wide = 0.9 + rng.next() * 0.2;
  const drawIn = shape(mix(n, [filter(air, 'band', 1500 * bright * wide, 1.6), 1], [filter(air, 'band', 3300 * bright * wide, 2.5), 0.5]),
    (t) => (t < inS ? Math.sin((Math.PI * t) / inS) ** 1.4 : 0));
  const letOut = shape(mix(n, [filter(air, 'band', 720 * bright * wide, 1.4), 1.3], [filter(air, 'band', 1900 * bright * wide, 2), 0.5]), (t) => {
    const u = (t - inS - gap) / outS;
    return u > 0 && u < 1 ? Math.min(1, u / 0.12) * (1 - u) ** 1.3 : 0;
  });
  save(name, normalise(mix(n, [drawIn, 0.8], [letOut, 1]), level));
}
/** A voice: a buzzing throat through three mouth shapes, with breath mixed in. */
function voice(name: string, seed: number, length: number, from: number, to: number, mouth: readonly number[], rough: number, level: number): void {
  const rng = new Rng(seed);
  const n = seconds(length);
  const air = noise(n, rng);
  const wob = wobble(n, Math.max(4, Math.round(length * 30)), rng);
  let phase = 0;
  const throat = Float32Array.from({ length: n }, (_, i) => {
    const u = i / n;
    phase += ((from + (to - from) * u) * (1 + (wob[i]! - 0.5) * 0.12)) / RATE;
    const p = phase % 1;
    return (p < 0.6 ? Math.sin((Math.PI * p) / 0.6) ** 2 : 0) - 0.3 + air[i]! * rough;
  });
  const parts = mouth.map((hz, i) => [filter(throat, 'band', hz * (0.94 + rng.next() * 0.12), 6 + i * 2), 1 / (1 + i * 0.7)] as const);
  save(name, normalise(shape(mix(n, ...parts), (t) => Math.min(1, t / 0.025) * Math.exp((-t / length) * 2.2) * Math.min(1, (length - t) / 0.06)), level));
}
for (let i = 1; i <= 5; i++) {
  const vary = 1 + (i - 3) * 0.05;
  breath(`breath-calm-${i}`, 100 + i, 1 * vary, 1.2 * vary, 0.85, 0.3);
  breath(`breath-work-${i}`, 110 + i, 0.55 * vary, 0.7 * vary, 1, 0.45);
  breath(`breath-hard-${i}`, 120 + i, 0.32 * vary, 0.42 * vary, 1.15, 0.65);
  breath(`gasp-${i}`, 130 + i, 0.24 * vary, 0.06, 1.35, 0.7);
  voice(`grunt-soft-${i}`, 140 + i, 0.16 * vary, 118 + i * 3, 96, [480, 1050, 2400], 0.5, 0.35);
  voice(`grunt-medium-${i}`, 150 + i, 0.24 * vary, 132 + i * 4, 98, [560, 1150, 2500], 0.4, 0.55);
  voice(`grunt-hard-${i}`, 160 + i, 0.34 * vary, 158 + i * 5, 104, [660, 1200, 2600], 0.45, 0.8);
  voice(`groan-${i}`, 170 + i, 0.95 * vary, 142 + i * 4, 84, [520, 960, 2350], 0.3, 0.7);
}
{
  const rng = new Rng(200);
  const n = seconds(0.4);
  save('wipe', normalise(shape(filter(noise(n, rng), 'band', 1900, 1.2), (t) => Math.sin((Math.PI * t) / 0.4) ** 0.8 * (0.7 + 0.3 * Math.sin(t * 260))), 0.4));
  const tone = (hz: number, length: number): Float32Array => Float32Array.from({ length: seconds(length) }, (_, i) => {
    const t = i / RATE;
    return (Math.sin(2 * Math.PI * hz * t) + 0.3 * Math.sin(4 * Math.PI * hz * t)) * Math.exp((-t / length) * 4);
  });
  save('tick', normalise(tone(660, 0.18), 0.4));
  save('go', normalise(tone(990, 0.5), 0.5));
}
console.log(`${count} sounds, ${(total / 1e6).toFixed(1)} MB in ${FOLDER}`);
