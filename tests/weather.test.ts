import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createBikeState, initPhysics } from '../src/bike/physics.ts';
import { config, PHYSICS_DT } from '../src/core/config.ts';
import { createControls } from '../src/core/input.ts';
import { TrailPilot } from '../src/debug/autopilot.ts';
import { createWeather, PRESETS, weatherAt, wetGrip, windNow, type Weather } from '../src/weather/weather.ts';
import { Visor } from '../src/weather/visor.ts';
import { courseWorld } from '../src/world/course.ts';
import { trailHeading } from '../src/world/trail.ts';
import { freeSims, makeSim } from './bikeHelpers.ts';

beforeAll(initPhysics);
afterEach(freeSims);

describe('weather along the trail', () => {
  it('changes smoothly, without a jump anywhere', () => {
    const [a, b] = [createWeather(), createWeather()];
    const keys = Object.keys(PRESETS[0]!) as (keyof Weather)[];
    const span = keys.map((k) => Math.max(...PRESETS.map((p) => p[k])) - Math.min(...PRESETS.map((p) => p[k])) || 1);
    for (let s = 0; s < 2500; s += 2) {
      weatherAt(s, a);
      weatherAt(s + 2, b);
      keys.forEach((k, i) => expect(Math.abs(a[k] - b[k]) / span[i]!, `${k} at ${s} m`).toBeLessThan(0.05));
    }
  });

  it('gives every section its own weather, and can be forced', () => {
    for (const [s, i] of [[300, 0], [900, 1], [1550, 2], [2200, 3]] as const) expect(weatherAt(s, createWeather())).toEqual(PRESETS[i]);
    expect(weatherAt(300, createWeather(), 3)).toEqual(PRESETS[3]);
  });

  it('makes wet ground slippery', () => {
    expect(wetGrip(PRESETS[0]!)).toBe(1);
    expect(wetGrip(PRESETS[2]!)).toBeCloseTo(1 - config.weather.wetGripLoss);
  });
});

/** How far to the right of a straight line the bike ends up after riding with hands off. */
function drift(wind: boolean): number {
  const sim = makeSim(courseWorld);
  sim.goTo(0);
  const controls = createControls();
  const weather = weatherAt(0, createWeather());
  const h = trailHeading(0);
  const [x0, z0] = [sim.current.x, sim.current.z];
  for (let i = 0; i < 3 / PHYSICS_DT; i++) {
    controls.throttle = 0.5;
    const push = wind ? windNow(weather, i * PHYSICS_DT) : 0;
    sim.conditions.windX = Math.cos(h) * push;
    sim.conditions.windZ = -Math.sin(h) * push;
    sim.step(controls, PHYSICS_DT);
  }
  return (sim.current.x - x0) * Math.cos(h) - (sim.current.z - z0) * Math.sin(h);
}

describe('weather against the rider', () => {
  it('blows the bike off its line on the ridge', () => {
    expect(drift(true) - drift(false)).toBeGreaterThan(0.8);
  });

  it('can still be ridden: the pilot finishes in full weather', () => {
    const sim = makeSim(courseWorld);
    const controls = createControls();
    const pilot = new TrailPilot();
    const weather = createWeather();
    let crashes = 0;
    for (let i = 0; i < 260 / PHYSICS_DT && pilot.at.s < 2495; i++) {
      weatherAt(pilot.at.s, weather);
      const h = trailHeading(pilot.at.s);
      const push = windNow(weather, i * PHYSICS_DT);
      sim.conditions.grip = wetGrip(weather);
      sim.conditions.windX = Math.cos(h) * push;
      sim.conditions.windZ = -Math.sin(h) * push;
      const before = sim.crashed;
      pilot.drive(sim, controls);
      sim.step(controls, PHYSICS_DT);
      if (sim.crashed && !before) crashes++;
    }
    expect(pilot.at.s).toBeGreaterThan(2494);
    expect(crashes).toBeLessThanOrEqual(1);
  }, 40_000);
});

describe('visor', () => {
  const state = { ...createBikeState(), speed: 14, rearSpin: 14 / config.body.rearWheelRadius, impact: 0 };
  const ride = (visor: Visor, surface: 'mud' | 'packed', weather: Weather, seconds: number): void => {
    for (let i = 0; i < seconds / PHYSICS_DT; i++) visor.step(state, surface, true, weather, PHYSICS_DT);
  };

  it('fills with mud in the valley and stays almost clean on the ridge', () => {
    const [muddy, clean] = [new Visor(), new Visor()];
    ride(muddy, 'mud', PRESETS[2]!, 12);
    ride(clean, 'packed', PRESETS[0]!, 12);
    expect(muddy.dirt).toBeGreaterThan(0.3);
    expect(clean.dirt).toBeLessThan(0.05);
  });

  it('is clean again after a wipe, which costs a moment of steering', () => {
    const visor = new Visor();
    ride(visor, 'mud', PRESETS[2]!, 12);
    const before = visor.dirt;
    visor.wipe();
    expect(visor.steering).toBeLessThan(1);
    ride(visor, 'packed', PRESETS[0]!, config.visor.wipeSeconds + 0.05);
    expect(visor.dirt).toBeLessThan(before * 0.2);
    expect(visor.steering).toBe(1);
  });

  it('collects drops only when it rains', () => {
    const visor = new Visor();
    ride(visor, 'packed', PRESETS[0]!, 5);
    expect(visor.water).toBe(0);
    ride(visor, 'packed', PRESETS[2]!, 6);
    expect(visor.water).toBeGreaterThan(0.7);
  });
});
