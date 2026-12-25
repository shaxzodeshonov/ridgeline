import { afterEach, describe, expect, it } from 'vitest';
import { config, configRanges } from '../src/core/config.ts';
import { Rng } from '../src/core/rng.ts';
import { RollingStats } from '../src/core/stats.ts';
import { exportChanges, loadTuning, resetTuning, saveTuning } from '../src/core/tuning.ts';

describe('Rng', () => {
  it('repeats for the same seed and differs for another', () => {
    const take = (seed: number) => { const r = new Rng(seed); return Array.from({ length: 50 }, () => r.next()); };
    expect(take(1)).toEqual(take(1));
    expect(take(1)).not.toEqual(take(2));
  });

  it('stays in range and is roughly even', () => {
    const rng = new Rng(42);
    let sum = 0;
    for (let i = 0; i < 100000; i++) {
      const v = rng.next();
      if (v < 0 || v >= 1) throw new Error(`out of range: ${v}`);
      sum += v;
    }
    expect(sum / 100000).toBeCloseTo(0.5, 2);
  });
});

describe('config', () => {
  it('has a slider for every value, with the default inside its limits', () => {
    for (const [group, values] of Object.entries(config)) {
      const ranges = configRanges[group as keyof typeof config] as Record<string, readonly number[]>;
      expect(Object.keys(ranges).sort()).toEqual(Object.keys(values).sort());
      for (const [key, value] of Object.entries(values)) {
        const [min, max] = ranges[key]!;
        expect(value, `${group}.${key}`).toBeGreaterThanOrEqual(min!);
        expect(value, `${group}.${key}`).toBeLessThanOrEqual(max!);
      }
    }
  });
});

describe('RollingStats', () => {
  it('gives percentiles over the newest samples only', () => {
    const stats = new RollingStats(100);
    expect(stats.percentile(0.5)).toBe(0);
    for (let i = 0; i < 100; i++) stats.push(1000);
    for (let i = 1; i <= 100; i++) stats.push(i);
    expect(stats.percentile(0)).toBe(1);
    expect(stats.percentile(0.95)).toBe(96);
    expect(stats.percentile(1)).toBe(100);
  });
});

describe('tuning export', () => {
  afterEach(resetTuning);

  it('lists only the changed values, laid out like config.ts', () => {
    expect(exportChanges()).toBe('');
    config.steering.leanSeconds = 0.3;
    config.grip.mud = 0.1 + 0.2;
    expect(exportChanges()).toBe(
      '  steering: {\n    leanSeconds: 0.3, // was 0.25\n  },\n  grip: {\n    mud: 0.3, // was 0.4\n  },',
    );
  });

  it('brings changes back after a reload', () => {
    config.steering.leanSeconds = 0.3;
    const saved = saveTuning();
    resetTuning();
    expect(config.steering.leanSeconds).toBe(0.25);
    loadTuning(saved);
    expect(config.steering.leanSeconds).toBe(0.3);
  });

  it('ignores broken, unknown, out of range and outdated values', () => {
    const before = structuredClone(config);
    loadTuning('not json');
    loadTuning(null);
    loadTuning('{"steering.leanSeconds":[99,0.25],"steering.nothing":[1,1],"toString.length":[1,1],"grip.mud":["x",0.4]}');
    // The default in config.ts has changed since this was saved, so config.ts wins.
    loadTuning('{"steering.leanSeconds":[0.3,0.4]}');
    expect(config).toEqual(before);
  });
});
