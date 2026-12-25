import { describe, expect, it } from 'vitest';
import { config, configRanges, PHYSICS_DT } from '../src/core/config.ts';
import { createControls } from '../src/core/input.ts';
import { Rng } from '../src/core/rng.ts';
import { RollingStats } from '../src/core/stats.ts';
import { CubeSim } from '../src/debug/cube.ts';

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

describe('CubeSim', () => {
  const drive = (seed: number): CubeSim => {
    const cube = new CubeSim();
    const rng = new Rng(seed);
    const controls = createControls();
    for (let i = 0; i < 12000; i++) {
      if (i % 30 === 0) {
        controls.throttle = rng.next();
        controls.frontBrake = rng.next() > 0.8 ? 1 : 0;
        controls.steer = rng.range(-1, 1);
      }
      cube.step(controls, PHYSICS_DT);
    }
    return cube;
  };

  it('ends in the same place for the same recorded input', () => {
    expect(drive(5).current).toEqual(drive(5).current);
    expect(drive(5).current).not.toEqual(drive(6).current);
  });

  it('turns right for positive steering', () => {
    const cube = new CubeSim();
    const controls = createControls();
    controls.throttle = 1;
    controls.steer = 1;
    for (let i = 0; i < 60; i++) cube.step(controls, PHYSICS_DT);
    expect(cube.current.x).toBeGreaterThan(0);
    expect(cube.current.z).toBeLessThan(0);
  });

  it('resets without a smeared frame', () => {
    const cube = drive(5);
    cube.step({ ...createControls(), restart: true }, PHYSICS_DT);
    expect(cube.previous).toEqual(cube.current);
    expect(cube.current.x).toBe(0);
  });
});
