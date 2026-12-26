import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../src/bike/physics.ts';
import { PHYSICS_DT } from '../src/core/config.ts';
import { createControls } from '../src/core/input.ts';
import { TrailPilot } from '../src/debug/trailPilot.ts';
import { forced, presets, weatherAt } from '../src/weather/weather.ts';
import { heightAt, mountainWorld, objects, surfaceAt, surfaceOnTrail } from '../src/world/mountain.ts';
import { CLEAR } from '../src/world/objects.ts';
import { createSurface, SURFACES } from '../src/world/surfaces.ts';
import { along, createTrailPoint, lineCurve, lineHeading, lineX, lineZ, locate, puddles, TRAIL_LENGTH, trailJumps, whoops } from '../src/world/trail.ts';
import { freeSims, makeSim } from './bikeHelpers.ts';

const place = (s: number, u: number): [number, number] => {
  const h = along(lineHeading, s);
  return [along(lineX, s) + Math.cos(h) * u, along(lineZ, s) - Math.sin(h) * u];
};

describe('trail line', () => {
  it('finds its own places again', () => {
    const out = createTrailPoint();
    for (let s = 0; s < TRAIL_LENGTH; s += 3.7) {
      for (const u of [-9, -3, 0, 2, 8]) {
        expect(locate(...place(s, u), out)).toBe(true);
        expect(Math.abs(out.s - s), `s ${s} u ${u}`).toBeLessThan(0.35);
        expect(Math.abs(out.u - u), `s ${s} u ${u}`).toBeLessThan(0.1);
      }
    }
  });

  it('has jumps only on straight ground', () => {
    for (const j of trailJumps) {
      for (let s = j.s - 5; s < j.s + j.ramp + j.top + j.landing; s++) {
        expect(Math.abs(along(lineCurve, s)), `jump at ${j.s}, s ${s}`).toBeLessThan(0.008);
      }
    }
  });
});

describe('mountain', () => {
  it('has no steps a wheel could trip over', () => {
    // Where you ride, then the banks beside it.
    const worst = [0, 0];
    const where = ['', ''];
    for (let s = -20; s < TRAIL_LENGTH + 60; s += 0.4) {
      for (let u = -12; u <= 12; u += 0.8) {
        const [x, z] = place(s, u);
        const h = heightAt(x, z);
        const slope = Math.max(Math.abs(heightAt(x + 0.02, z) - h), Math.abs(heightAt(x, z + 0.02) - h)) / 0.02;
        const zone = Math.abs(u) < 5 ? 0 : 1;
        if (slope > worst[zone]!) { worst[zone] = slope; where[zone] = `s ${s.toFixed(1)}, u ${u.toFixed(1)}`; }
      }
    }
    expect(worst[0], `steepest on the trail at ${where[0]}`).toBeLessThan(1.1);
    expect(worst[1], `steepest beside it at ${where[1]}`).toBeLessThan(1.8);
  });

  it('has every surface, and water in every puddle', () => {
    const out = createSurface();
    const found = new Set<string>();
    for (let s = 0; s < TRAIL_LENGTH; s += 2) { surfaceOnTrail(s, 0, out); found.add(out.name); }
    expect([...found].sort()).toEqual([...SURFACES].sort());
    for (const p of puddles) { surfaceOnTrail(p.s, p.u, out); expect(out.name, `puddle at ${p.s}`).toBe('puddle'); }
  });

  it('has no bump rows in corners, where the wheels would lose their grip', () => {
    for (const w of whoops) for (let s = w.s; s < w.s + w.count * w.spacing; s++) {
      expect(Math.abs(along(lineCurve, s)), `bumps at ${s}`).toBeLessThan(0.006);
    }
  });

  it('keeps solid objects off the trail', () => {
    const out = createTrailPoint();
    expect(objects.solid.length).toBeGreaterThan(200);
    for (const o of objects.solid) {
      if (locate(o.x, o.z, out)) expect(Math.abs(out.u) - o.halfX).toBeGreaterThan(CLEAR - 1.6);
    }
  });
});

describe('weather', () => {
  it('gets worse on the way down', () => {
    expect({ ...weatherAt(0) }).toEqual(presets.sunset);
    expect(weatherAt(400).wind).toBeCloseTo(presets.windy.wind, 5);
    expect(weatherAt(950).fog).toBeCloseTo(presets.fog.fog, 5);
    expect(weatherAt(1600).rain).toBeCloseTo(1, 5);
    expect(weatherAt(2300).light).toBeCloseTo(presets.night.light, 5);
  });

  it('makes dry ground slippery when rain is forced', () => {
    const out = createSurface();
    const [x, z] = place(100, 0);
    surfaceAt(x, z, out);
    const dry = out.grip;
    forced.name = 'rain';
    surfaceAt(x, z, out);
    forced.name = null;
    expect(out.grip).toBeLessThan(dry * 0.9);
  });
});

describe('riding the whole mountain', () => {
  beforeAll(initPhysics);
  afterAll(freeSims);

  it('a careful rider reaches the finish past every checkpoint, twice the same', () => {
    const run = (): { seconds: number; x: number; z: number; crashes: number; checkpoint: number; faults: number } => {
      const sim = makeSim(mountainWorld);
      const pilot = new TrailPilot();
      const controls = createControls();
      let steps = 0;
      while (pilot.s < TRAIL_LENGTH && steps < 120 * 400) {
        pilot.drive(sim, controls);
        sim.step(controls, PHYSICS_DT);
        steps++;
      }
      const { x, z } = sim.current;
      return { seconds: steps * PHYSICS_DT, x, z, crashes: sim.crashes, checkpoint: sim.checkpoint, faults: sim.faults };
    };
    const first = run();
    expect(first.crashes).toBe(0);
    expect(first.faults).toBe(0);
    expect(first.checkpoint).toBe(mountainWorld.checkpoints.length - 1);
    // Roadmap section 1: a run takes 3 to 4 minutes.
    expect(first.seconds).toBeGreaterThan(150);
    expect(first.seconds).toBeLessThan(260);
    expect(run()).toEqual(first);
  }, 60_000);

  it('wind pushes the bike sideways', () => {
    const drift = (wind: number): number => {
      const sim = makeSim({
        heightAt: () => 0, surfaceAt: (_x, _z, out) => { out.grip = 0.85; }, obstacles: [], limit: Infinity,
        checkpoints: [{ name: 'a', x: 0, z: 0, heading: 0 }], windAt: (_x, _z, _t, out) => { out.x = wind; out.z = 0; },
      });
      const controls = createControls();
      controls.throttle = 0.5;
      for (let i = 0; i < 480; i++) sim.step(controls, PHYSICS_DT);
      return sim.current.x;
    };
    expect(Math.abs(drift(0))).toBeLessThan(0.05);
    expect(drift(7)).toBeGreaterThan(0.3);
  });
});
