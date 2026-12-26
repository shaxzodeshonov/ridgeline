import { describe, expect, it } from 'vitest';
import { heightAt } from '../src/world/mountain.ts';
import { buildPatch, buildTile, CELLS, TILE_VERTICES, tileIndex } from '../src/world/terrainTile.ts';
import { createTrailPoint, toTrail, trailX, trailZ } from '../src/world/trail.ts';

describe('visible ground', () => {
  it('has exactly the height the physics uses', () => {
    const [x0, z0] = [Math.floor(trailX(372) / 16) * 16, Math.floor(trailZ(372) / 16) * 16];
    const tile = buildTile(x0, z0, 16);
    for (let v = 0; v < (CELLS + 1) ** 2; v += 7) {
      const [x, y, z] = tile.position.subarray(v * 3, v * 3 + 3);
      expect(y).toBeCloseTo(heightAt(x0 + x!, z0 + z!), 3);
    }
    expect(tile.high).toBeGreaterThan(tile.low);
  });

  it('close up, the flat triangles stay within 3 cm of the real ground on the trail', () => {
    let worst = 0;
    for (const s of [374, 380, 900, 1300, 1986, 2125]) {
      const [x0, z0] = [Math.floor(trailX(s) / 0.25) * 0.25, Math.floor(trailZ(s) / 0.25) * 0.25];
      const middle = (heightAt(x0, z0) + heightAt(x0 + 0.25, z0 + 0.25) + heightAt(x0 + 0.25, z0) + heightAt(x0, z0 + 0.25)) / 4;
      worst = Math.max(worst, Math.abs(middle - heightAt(x0 + 0.125, z0 + 0.125)));
    }
    expect(worst).toBeLessThan(0.03);
  });

  it('only uses points that exist, and faces up', () => {
    const index = tileIndex();
    expect(Math.max(...index)).toBe(TILE_VERTICES - 1);
    const { position: p } = buildTile(0, -512, 64);
    const [a, b, c] = [index[0]! * 3, index[1]! * 3, index[2]! * 3];
    const up = (p[b + 2]! - p[a + 2]!) * (p[c]! - p[a]!) - (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!);
    expect(up).toBeGreaterThan(0);
  });

  it('grows plants beside the trail, never big ones on it, and the same ones every time', () => {
    const [x, z] = [Math.floor(trailX(200) / 16) * 16, Math.floor(trailZ(200) / 16) * 16];
    const patch = buildPatch(x, z);
    expect(patch.grass.length / 8).toBeGreaterThan(100);
    expect(buildPatch(x, z)).toEqual(patch);
    const point = createTrailPoint();
    for (let i = 0; i < patch.grass.length; i += 8) {
      toTrail(patch.grass[i]!, patch.grass[i + 2]!, point);
      expect(Math.abs(point.d)).toBeGreaterThan(2.5);
    }
  });
});
