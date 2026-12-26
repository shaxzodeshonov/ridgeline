import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../src/bike/physics.ts';
import { config, PHYSICS_DT } from '../src/core/config.ts';
import { createControls } from '../src/core/input.ts';
import { RideHelp } from '../src/game/rideHelp.ts';
import { courseWorld } from '../src/world/course.ts';
import { createTrailPoint, toTrail, trailHalfWidth } from '../src/world/trail.ts';
import { freeSims, makeSim } from './bikeHelpers.ts';
import { KeyRider, PEOPLE } from './keyRider.ts';

beforeAll(initPhysics);
const { amount } = config.help;
afterEach(() => {
  config.help.amount = amount;
  freeSims();
});

describe('riding help', () => {
  it.each(PEOPLE)('gets a keyboard rider down in full weather: $reaction s reaction, seed $seed', (person) => {
    const sim = makeSim(courseWorld);
    const rider = new KeyRider(person);
    const help = new RideHelp();
    for (let i = 0; i < 260 / PHYSICS_DT && rider.at.s < 2495; i++) rider.step(sim, (c) => help.step(sim, c));
    expect(rider.at.s).toBeGreaterThan(2494);
    expect(rider.crashes, rider.crashPlaces.join(', ')).toBeLessThanOrEqual(2);
  }, 40_000);

  /** Holds W, and A or D for a moment. Returns metres to the right of the middle just after that. */
  const sideAfter = (steer: number): number => {
    const sim = makeSim(courseWorld);
    const help = new RideHelp();
    const controls = createControls();
    const at = createTrailPoint();
    let after = 0;
    for (let i = 0; i < 9 / PHYSICS_DT; i++) {
      controls.throttle = 1;
      controls.frontBrake = 0;
      controls.steer = i > 5 / PHYSICS_DT && i < 6.2 / PHYSICS_DT ? steer : 0;
      help.step(sim, controls);
      sim.step(controls, PHYSICS_DT);
      if (i === Math.round(6.5 / PHYSICS_DT)) after = toTrail(sim.current.x, sim.current.z, at).d;
    }
    expect(sim.crashes).toBe(0);
    toTrail(sim.current.x, sim.current.z, at);
    expect(Math.abs(at.d), `${at.d}`).toBeLessThan(trailHalfWidth(at.s) + 1);
    return after;
  };

  it('still lets the player choose the side of the trail', () => {
    const [left, right] = [sideAfter(-1), sideAfter(1)];
    expect(right - left).toBeGreaterThan(3);
  });

  it('does not ride by itself: holding W alone leaves the trail', () => {
    const sim = makeSim(courseWorld);
    const help = new RideHelp();
    const controls = createControls();
    const at = createTrailPoint();
    let widest = 0;
    for (let i = 0; i < 45 / PHYSICS_DT; i++) {
      controls.throttle = 1;
      controls.steer = controls.frontBrake = 0;
      help.step(sim, controls);
      sim.step(controls, PHYSICS_DT);
      toTrail(sim.current.x, sim.current.z, at);
      widest = Math.max(widest, Math.abs(at.d) - trailHalfWidth(at.s));
    }
    expect(widest).toBeGreaterThan(0.5);
  });

  it('changes nothing when it is off', () => {
    config.help.amount = 0;
    const sim = makeSim(courseWorld);
    const help = new RideHelp();
    const controls = createControls();
    controls.throttle = 1;
    for (let i = 0; i < 600; i++) {
      controls.steer = 0.3;
      help.step(sim, controls);
      expect(controls.steer).toBe(0.3);
      expect(controls.throttle).toBe(1);
      sim.step(controls, PHYSICS_DT);
    }
  });
});
