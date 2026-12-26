import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loopRate, loopShare, type EngineLoops } from '../src/audio/engineSound.ts';
import { Effort } from '../src/audio/rider.ts';

const DIR = 'public/assets/audio';
const files = readdirSync(DIR).filter((f) => f.endsWith('.wav'));

function readWav(file: string): { rate: number; samples: Float32Array } {
  const data = readFileSync(`${DIR}/${file}`);
  expect(data.toString('latin1', 0, 4) + data.toString('latin1', 36, 40)).toBe('RIFFdata');
  const samples = new Float32Array((data.length - 44) / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = data.readInt16LE(44 + i * 2) / 32768;
  return { rate: data.readUInt32LE(24), samples };
}

/** Largest jump between neighbouring samples across the seam, against what is normal inside. */
function seamClick(x: Float32Array): number {
  const steps = Array.from({ length: x.length - 1 }, (_, i) => Math.abs(x[i + 1]! - x[i]!)).sort((a, b) => a - b);
  return Math.abs(x[0]! - x[x.length - 1]!) / steps[Math.floor(steps.length * 0.999)]!;
}

/** Bangs per second, from how well the sound matches itself when shifted. */
function measureRpm(x: Float32Array, rate: number, near: number): number {
  const expected = (rate * 120) / near;
  let best = -Infinity;
  let at = 0;
  for (let lag = Math.floor(expected * 0.7); lag <= expected * 1.4; lag++) {
    let sum = 0;
    for (let i = 0; i < 30000; i++) sum += x[i]! * x[(i + lag) % x.length]!;
    if (sum > best) { best = sum; at = lag; }
  }
  return (rate * 120) / at;
}

const engine = JSON.parse(readFileSync(`${DIR}/engine.json`, 'utf8')) as EngineLoops;

describe('sound files', () => {
  it('are not silent, not clipped and have no broken samples', () => {
    expect(files.length).toBeGreaterThan(100);
    for (const file of files) {
      const { samples } = readWav(file);
      let most = 0;
      for (const v of samples) most = Math.max(most, Math.abs(v));
      expect(most, file).toBeGreaterThan(0.1);
      expect(most, file).toBeLessThan(0.999);
    }
  });

  it('loops join up without a click', () => {
    const loops = files.filter((f) => /^(engine|tyre|wind|storm|rain|forest|chain)/.test(f));
    expect(loops.length).toBeGreaterThanOrEqual(24);
    for (const file of loops) expect(seamClick(readWav(file).samples), file).toBeLessThan(1.6);
  }, 40_000);

  it('one-shots start and end quietly', () => {
    for (const file of files.filter((f) => /^(pop|shift|clunk|grunt|groan|gasp|breath|crash|thunder|splash)/.test(f))) {
      const { samples } = readWav(file);
      expect(Math.abs(samples[0]!), file).toBeLessThan(0.03);
      expect(Math.abs(samples.at(-1)!), file).toBeLessThan(0.03);
    }
  });

  it('engine loops really run at the rpm in engine.json', () => {
    for (const { file, rpm } of [...engine.on, ...engine.off]) {
      const { samples, rate } = readWav(`${file}.wav`);
      expect(Math.abs(measureRpm(samples, rate, rpm) / rpm - 1), file).toBeLessThan(0.02);
    }
  }, 40_000);
});

describe('engine crossfade', () => {
  const rpms = engine.on.map((l) => l.rpm);

  it('keeps the same power at every rpm and uses at most two loops', () => {
    for (let rpm = 1200; rpm <= 11500; rpm += 50) {
      const shares = rpms.map((_, i) => loopShare(rpms, i, rpm)).filter((s) => s > 1e-6);
      expect(shares.length).toBeLessThanOrEqual(2);
      expect(shares.reduce((sum, s) => sum + s * s, 0)).toBeCloseTo(1, 5);
    }
  });

  it('keeps the pitch right between idle and the limiter', () => {
    for (let rpm = 1800; rpm <= 11000; rpm += 50) {
      rpms.forEach((loop, i) => {
        // A loop that is mostly in charge must play at the true pitch.
        if (loopShare(rpms, i, rpm) > 0.75) expect(loopRate(loop, rpm) * loop).toBeCloseTo(rpm, 3);
      });
    }
  });
});

describe('rider effort', () => {
  it('rises with hard riding, falls when resting, and breathes faster', () => {
    const effort = new Effort();
    expect(effort.level).toBe('calm');
    const restful = effort.breathSeconds;
    for (let i = 0; i < 1200; i++) effort.update(26, i % 200 === 0 ? 7 : 1, 0.4, 1 / 60);
    expect(effort.level).toBe('hard');
    expect(effort.breathSeconds).toBeLessThan(restful / 2);
    for (let i = 0; i < 3600; i++) effort.update(0, 0, 0, 1 / 60);
    expect(effort.level).toBe('calm');
  });
});
