import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../src/bike/physics.ts';
import { PHYSICS_DT } from '../src/core/config.ts';
import { createControls } from '../src/core/input.ts';
import { TrailPilot } from '../src/debug/autopilot.ts';
import { courseWorld } from '../src/world/course.ts';
import { heightAt, layersAt, LAYERS, surfaceAt } from '../src/world/mountain.ts';
import { scatter } from '../src/world/scatter.ts';
import { createSurface } from '../src/world/surfaces.ts';
import {
  createTrailPoint, toTrail, trailBend, trailCheckpoints, trailHalfWidth, trailHeading, trailX, trailZ, TRAIL_LENGTH,
} from '../src/world/trail.ts';
import { freeSims, makeSim, plainWorld } from './bikeHelpers.ts';

beforeAll(initPhysics);
afterEach(freeSims);

describe('the trail', () => {
  it('finds its own way back: every place on it knows its distance', () => {
    const p = createTrailPoint();
    for (let s = 1; s < TRAIL_LENGTH; s += 0.73) {
      for (const d of [-9, -2.5, 0, 3.1, 9]) {
        const h = trailHeading(s);
        toTrail(trailX(s) + Math.cos(h) * d, trailZ(s) - Math.sin(h) * d, p);
        expect(p.near).toBe(true);
        expect(Math.abs(p.s - s)).toBeLessThan(0.35);
        expect(Math.abs(p.d - d)).toBeLessThan(0.1);
      }
    }
  });

  it('has no steps in the ground, in any direction', () => {
    let worst = 0;
    for (let s = 1; s < TRAIL_LENGTH; s += 0.31) {
      const h = trailHeading(s);
      for (let d = -20; d <= 20; d += 1.7) {
        const x = trailX(s) + Math.cos(h) * d;
        const z = trailZ(s) - Math.sin(h) * d;
        const y = heightAt(x, z);
        worst = Math.max(worst, Math.abs(heightAt(x + 0.01, z) - y), Math.abs(heightAt(x, z + 0.01) - y));
      }
    }
    // 1 cm sideways never changes the height by more than 2 cm.
    expect(worst).toBeLessThan(0.02);
  });

  it('has a checkpoint every 250 m and corners a dirt bike can take', () => {
    expect(trailCheckpoints).toHaveLength(10);
    for (let s = 0; s < TRAIL_LENGTH; s++) expect(Math.abs(trailBend(s))).toBeLessThan(1 / 15);
  });

  it('uses every surface', () => {
    const seen = new Set<string>();
    const ground = createSurface();
    for (let s = 0; s < TRAIL_LENGTH; s++) {
      surfaceAt(trailX(s), trailZ(s), ground);
      seen.add(ground.name);
    }
    expect([...seen].sort()).toEqual(['loose', 'mud', 'packed', 'puddle', 'rock', 'roots']);
  });

  it('is drawn with layers that add up to 1', () => {
    const layers = new Float32Array(LAYERS.length);
    for (const s of [40, 590, 700, 1265, 1900, 2300]) {
      for (const d of [0, 3, 8, 60, 300]) {
        layersAt(trailX(s) + d, trailZ(s), 0.3, layers);
        expect(layers.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
      }
    }
  });
});

describe('trees and rocks', () => {
  it('never stand on the trail', () => {
    const p = createTrailPoint();
    for (const o of scatter) {
      toTrail(o.x, o.z, p);
      if (p.near) expect(Math.abs(p.d)).toBeGreaterThan(trailHalfWidth(p.s) + 0.4);
    }
  });

  it('a crash into a tree stops the bike', () => {
    const tree = scatter.find((o) => o.kind === 'fir' && o.away < 12 && o.scale > 0.6)!;
    const sim = makeSim({ ...plainWorld(), obstacles: courseWorld.obstacles, checkpoints: [{ name: 'tree', x: tree.x, z: tree.z + 14, heading: 0 }] });
    const controls = createControls();
    controls.throttle = 1;
    for (let i = 0; i < 600 && !sim.crashed; i++) sim.step(controls, PHYSICS_DT);
    expect(sim.crashReason).toBe('object');
  });
});

// Two halves, so they can be told apart when one fails.
describe('a careful rider gets down the mountain', () => {
  it.each([[0, 1250], [5, TRAIL_LENGTH]])('from checkpoint %i to %i m without crashing', (from, to) => {
    const sim = makeSim(courseWorld);
    const pilot = new TrailPilot();
    const controls = createControls();
    sim.goTo(from);
    let steps = 0;
    do {
      pilot.drive(sim, controls);
      sim.step(controls, PHYSICS_DT);
    } while (pilot.at.s < to && ++steps < 120 * 150);
    expect(sim.crashes).toBe(0);
    expect(sim.faults).toBe(0);
    expect(pilot.at.s).toBeGreaterThanOrEqual(to);
    expect(sim.checkpoint).toBeGreaterThan(from);
  }, 30_000);
});
