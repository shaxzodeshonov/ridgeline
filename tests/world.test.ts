import { describe, expect, it } from 'vitest';
import { config } from '../src/core/config.ts';
import { FIELD_LIMIT, heightAt } from '../src/world/height.ts';
import { createSurface, SURFACES, surfaceAt } from '../src/world/surfaces.ts';
import { fieldWorld } from '../src/world/testField.ts';

describe('heightAt', () => {
  it('is finite everywhere, also far outside the field', () => {
    for (const [x, z] of [[0, 0], [1e4, -1e4], [-FIELD_LIMIT, FIELD_LIMIT], [500, 3]] as const) {
      expect(Number.isFinite(heightAt(x, z))).toBe(true);
    }
  });

  it('has no steps a wheel could trip over', () => {
    let steepest = 0;
    let where = '';
    for (let x = -FIELD_LIMIT; x < FIELD_LIMIT; x += 0.61) {
      for (let z = -FIELD_LIMIT; z < FIELD_LIMIT; z += 0.61) {
        const h = heightAt(x, z);
        const slope = Math.max(Math.abs(heightAt(x + 0.01, z) - h), Math.abs(heightAt(x, z + 0.01) - h)) / 0.01;
        if (slope > steepest) { steepest = slope; where = `${x.toFixed(1)}, ${z.toFixed(1)}`; }
      }
    }
    expect(steepest, `steepest at ${where}`).toBeLessThan(1.3);
  });
});

describe('surfaceAt', () => {
  const at = (x: number, z: number) => { const s = createSurface(); surfaceAt(x, z, s); return { ...s }; };

  it('has a patch for every surface in the grip table', () => {
    const found = new Set<string>();
    for (let x = -130; x < 0; x += 5) for (let z = -100; z < 100; z += 5) found.add(at(x, z).name);
    expect([...found].sort()).toEqual([...SURFACES].sort());
  });

  it('blends grip over about 1 m at an edge', () => {
    // Walks from packed ground into the mud patch.
    let first = NaN;
    let last = NaN;
    for (let z = 35; z > 5; z -= 0.01) {
      const { grip } = at(-55, z);
      if (Number.isNaN(first) && grip < config.grip.packed - 0.01) first = z;
      if (Number.isNaN(last) && grip < config.grip.mud + 0.01) last = z;
    }
    expect(first - last).toBeGreaterThan(0.6);
    expect(first - last).toBeLessThan(1.4);
  });
});

describe('test field', () => {
  it('has checkpoints and no solid object on top of one', () => {
    for (const c of fieldWorld.checkpoints) {
      for (const o of fieldWorld.obstacles) {
        expect(Math.hypot(o.x - c.x, o.z - c.z), c.name).toBeGreaterThan(4);
      }
    }
  });
});
