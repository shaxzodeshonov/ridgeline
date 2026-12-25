import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../src/bike/physics.ts';
import { config, PHYSICS_DT } from '../src/core/config.ts';
import { createControls } from '../src/core/input.ts';
import { Rng } from '../src/core/rng.ts';
import type { SurfaceName } from '../src/world/surfaces.ts';
import { fieldWorld } from '../src/world/testField.ts';
import { degrees, freeSims, holdSpeed, makeSim, plainWorld, ride } from './bikeHelpers.ts';

/** The physics tests listed in ROADMAP.md section 3. */

beforeAll(initPhysics);
afterEach(freeSims);

const GRAVITY = 9.81;

/** Seconds to go from standing to `speed` at full throttle. */
function timeTo(surface: SurfaceName, speed: number): number {
  const sim = makeSim(plainWorld(surface));
  return ride(sim, 30, (c) => { c.throttle = 1; }, () => sim.current.speed >= speed);
}

/** Path radius of a settled corner: speed divided by how fast the direction of travel turns. */
function cornerRadius(surface: SurfaceName, speed: number, steer: number): { radius: number; lean: number } {
  const sim = makeSim(plainWorld(surface));
  ride(sim, 30, (c) => holdSpeed(c, sim, speed), () => sim.current.speed >= speed - 0.1);
  let direction = 0;
  let turned = 0;
  let travelled = 0;
  let leanSum = 0;
  let samples = 0;
  ride(sim, 8, (c, t) => {
    holdSpeed(c, sim, speed);
    c.steer = steer;
    const now = Math.atan2(sim.current.vx, -sim.current.vz);
    if (t > 3) {
      turned += Math.atan2(Math.sin(now - direction), Math.cos(now - direction));
      travelled += Math.hypot(sim.current.vx, sim.current.vz) * PHYSICS_DT;
      leanSum += sim.current.lean;
      samples++;
    }
    direction = now;
  });
  expect(sim.crashes).toBe(0);
  return { radius: travelled / Math.abs(turned), lean: degrees(leanSum / samples) };
}

describe('standing', () => {
  it('settles at 0.08 to 0.12 m sag within 2 s and stays still', () => {
    const sim = makeSim(plainWorld());
    ride(sim, 2);
    const { x, y, z } = sim.current;
    expect(sim.current.frontCompression).toBeGreaterThan(0.08);
    expect(sim.current.frontCompression).toBeLessThan(0.12);
    expect(sim.current.rearCompression).toBeGreaterThan(0.08);
    expect(sim.current.rearCompression).toBeLessThan(0.12);
    let furthest = 0;
    ride(sim, 10, undefined, () => {
      furthest = Math.max(furthest, Math.hypot(sim.current.x - x, sim.current.y - y, sim.current.z - z));
      return false;
    });
    expect(furthest).toBeLessThan(0.005);
    expect(Math.abs(degrees(sim.current.lean))).toBeLessThan(0.1);
  });
});

describe('going and stopping', () => {
  it('reaches 20 m/s at full throttle on packed dirt without flipping', () => {
    const sim = makeSim(plainWorld());
    let steepest = 0;
    const seconds = ride(sim, 15, (c) => { c.throttle = 1; }, () => {
      steepest = Math.max(steepest, Math.abs(degrees(sim.current.pitch)));
      return sim.current.speed >= 20;
    });
    expect(sim.current.speed).toBeGreaterThanOrEqual(20);
    expect(seconds).toBeLessThan(8);
    expect(steepest).toBeLessThan(35);
    expect(sim.crashes).toBe(0);
    expect(sim.faults).toBe(0);
  });

  it('stops from 20 m/s within 15% of the distance the grip allows', () => {
    const sim = makeSim(plainWorld());
    ride(sim, 15, (c) => { c.throttle = 1; }, () => sim.current.speed >= 20);
    const { x, z } = sim.current;
    const speed = sim.current.speed;
    ride(sim, 10, (c) => { c.frontBrake = 1; c.rearBrake = 1; c.throttle = 0; }, () => sim.current.speed < 0.1);
    const distance = Math.hypot(sim.current.x - x, sim.current.z - z);
    const ideal = speed ** 2 / (2 * config.grip.packed * GRAVITY);
    expect(sim.current.speed).toBeLessThan(0.1);
    expect(distance / ideal).toBeGreaterThan(0.85);
    expect(distance / ideal).toBeLessThan(1.15);
    expect(sim.crashes).toBe(0);
  });
});

describe('corners', () => {
  it('turns with a radius near 25 m at 30 degrees of lean and 12 m/s', () => {
    const { radius, lean } = cornerRadius('packed', 12, 30 / config.steering.maxLeanDeg);
    expect(lean).toBeGreaterThan(29);
    expect(lean).toBeLessThan(31);
    const ideal = 12 ** 2 / (GRAVITY * Math.tan(Math.PI / 6));
    expect(radius / ideal).toBeGreaterThan(0.9);
    expect(radius / ideal).toBeLessThan(1.1);
  });

  it('mud gives a wider corner than packed dirt', () => {
    /** Average radius of the first quarter turn, from the same speed with the same controls. */
    const firstQuarter = (surface: SurfaceName): number => {
      const sim = makeSim(plainWorld(surface));
      ride(sim, 30, (c) => holdSpeed(c, sim, 9), () => sim.current.speed >= 8.9);
      let travelled = 0;
      ride(sim, 10, (c) => { holdSpeed(c, sim, 9); c.steer = 0.8; }, () => {
        travelled += Math.hypot(sim.current.vx, sim.current.vz) * PHYSICS_DT;
        return sim.current.vz >= 0;
      });
      expect(sim.current.vz).toBeGreaterThanOrEqual(0);
      return travelled / (Math.PI / 2);
    };
    expect(firstQuarter('mud')).toBeGreaterThan(firstQuarter('packed') * 1.3);
  });

  it('mud gives slower acceleration than packed dirt', () => {
    expect(timeTo('mud', 10)).toBeGreaterThan(timeTo('packed', 10) * 1.5);
  });
});

/** Changes every control a few times a second, like a child with the keyboard. */
function randomRide(seed: number, minutes: number) {
  const sim = makeSim(fieldWorld);
  const rng = new Rng(seed);
  const controls = createControls();
  const steps = Math.round((minutes * 60) / PHYSICS_DT);
  let lowest = Infinity;
  let finite = true;
  for (let i = 0; i < steps; i++) {
    if (i % 40 === 0) {
      controls.throttle = rng.next() > 0.35 ? rng.next() : 0;
      controls.frontBrake = rng.next() > 0.85 ? rng.next() : 0;
      controls.rearBrake = rng.next() > 0.85 ? 1 : 0;
      controls.steer = rng.next() > 0.5 ? rng.range(-1, 1) : 0;
      controls.lean = rng.range(-1, 1);
    }
    controls.shiftUp = rng.next() > 0.999;
    controls.shiftDown = rng.next() > 0.999;
    controls.checkpoint = rng.next() > 0.9998;
    sim.step(controls, PHYSICS_DT);
    const s = sim.current;
    finite &&= Number.isFinite(s.x + s.y + s.z + s.vx + s.vy + s.vz + s.qx + s.qy + s.qz + s.qw + s.rpm + s.rearSpin);
    lowest = Math.min(lowest, s.y - fieldWorld.heightAt(s.x, s.z));
  }
  return { sim, lowest, finite };
}

describe('long runs', () => {
  it('ends in the same position for the same recorded input', () => {
    const first = randomRide(5, 1).sim.current;
    const second = randomRide(5, 1).sim.current;
    expect(first).toEqual(second);
    expect(randomRide(6, 1).sim.current).not.toEqual(first);
  }, 30_000);

  it('survives 10 minutes of random input without NaN or falling through the ground', () => {
    const { sim, lowest, finite } = randomRide(1, 10);
    expect(finite).toBe(true);
    expect(sim.faults).toBe(0);
    expect(lowest).toBeGreaterThan(0.1);
  }, 60_000);
});
