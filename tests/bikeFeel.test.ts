import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { gearRatio } from '../src/bike/engine.ts';
import { initPhysics } from '../src/bike/physics.ts';
import { config, PHYSICS_DT } from '../src/core/config.ts';
import { createControls } from '../src/core/input.ts';
import { Autopilot } from '../src/debug/autopilot.ts';
import { SURFACES } from '../src/world/surfaces.ts';
import { fieldWorld } from '../src/world/testField.ts';
import { degrees, freeSims, holdSpeed, makeSim, plainWorld, ride } from './bikeHelpers.ts';

/** Rules from ROADMAP.md section 3 that its own test list does not cover. */

beforeAll(initPhysics);
afterEach(freeSims);

const wall = (z: number) => ({ x: 0, z, halfX: 5, halfY: 2, halfZ: 0.5, heading: 0 });

describe('crashing', () => {
  it('crashes into a solid object above 5 m/s, then returns to the checkpoint', () => {
    const sim = makeSim(plainWorld('packed', { obstacles: [wall(-30)] }));
    ride(sim, 15, (c) => { c.throttle = 1; }, () => sim.crashes > 0);
    expect(sim.crashReason).toBe('object');
    expect(sim.crashed).toBe(true);
    const seconds = ride(sim, 5, undefined, () => !sim.crashed);
    expect(seconds).toBeCloseTo(config.crash.tumbleSeconds, 1);
    expect(Math.hypot(sim.current.x, sim.current.z)).toBeLessThan(0.1);
  });

  it('only bumps a solid object at walking pace', () => {
    const sim = makeSim(plainWorld('packed', { obstacles: [wall(-6)] }));
    ride(sim, 6, (c) => holdSpeed(c, sim, 3));
    expect(sim.crashes).toBe(0);
    expect(sim.current.z).toBeGreaterThan(-5);
  });

  it('crashes when it lands faster than 11 m/s into the ground, and not when slower', () => {
    for (const [height, crashes] of [[8, 1], [4, 0]] as const) {
      const sim = makeSim(plainWorld('packed', { heightAt: (_x, z) => (z > -20 ? 0 : -height) }));
      ride(sim, 8, (c) => holdSpeed(c, sim, 12), () => sim.crashes > 0);
      expect(sim.crashes, `${height} m drop`).toBe(crashes);
      if (crashes) expect(sim.crashReason).toBe('hard landing');
    }
  });

  it('crashes when it lands at a bad angle', () => {
    const sim = makeSim(plainWorld('packed', { heightAt: (_x, z) => (z > -30 ? 0 : -5) }));
    ride(sim, 8, (c) => { holdSpeed(c, sim, 14); if (!sim.grounded) c.lean = 1; }, () => sim.crashes > 0);
    expect(sim.crashReason).toBe('bad angle');
  });
});

describe('restarting', () => {
  it('goes back to the start in one step without a smeared frame', () => {
    const sim = makeSim(plainWorld());
    ride(sim, 4, (c) => { c.throttle = 1; });
    sim.step({ ...createControls(), restart: true }, PHYSICS_DT);
    expect(sim.previous).toEqual(sim.current);
    expect(Math.hypot(sim.current.x, sim.current.z)).toBeLessThan(0.01);
    expect(sim.current.speed).toBe(0);
  });

  it('rides exactly the same after a restart as in a new game', () => {
    const drive = (c: { throttle: number; steer: number }, t: number): void => { c.throttle = 1; c.steer = Math.sin(t); };
    const fresh = makeSim(plainWorld());
    ride(fresh, 5, drive);
    const used = makeSim(plainWorld());
    ride(used, 3, drive);
    used.step({ ...createControls(), restart: true }, PHYSICS_DT);
    ride(used, 5, drive);
    expect(used.current).toEqual(fresh.current);
  });
});

describe('sliding', () => {
  /** Full throttle and full steering from 10 m/s, like holding W and D. */
  const slide = (surface: 'packed' | 'loose', seconds = 3) => {
    const sim = makeSim(plainWorld(surface));
    ride(sim, 15, (c) => holdSpeed(c, sim, 10), () => sim.current.speed >= 9.8);
    let widest = 0;
    ride(sim, seconds, (c) => { c.throttle = 1; c.frontBrake = 0; c.steer = 1; }, () => {
      widest = Math.max(widest, Math.abs(degrees(sim.current.slideAngle)));
      return false;
    });
    return { sim, widest, end: Math.abs(degrees(sim.current.slideAngle)) };
  };

  it('holds a power slide on loose dirt without spinning round', () => {
    const { sim, widest, end } = slide('loose', 5);
    expect(end).toBeGreaterThan(12);
    expect(widest).toBeLessThan(55);
    expect(sim.crashes).toBe(0);
  });

  it('slides more on loose dirt than on packed dirt', () => {
    expect(slide('loose').end).toBeGreaterThan(slide('packed').end + 3);
  });

  it('straightens up again after letting go', () => {
    const { sim } = slide('loose');
    ride(sim, 1.5);
    expect(Math.abs(degrees(sim.current.slideAngle))).toBeLessThan(4);
    expect(sim.crashes).toBe(0);
  });

  it('raises the rpm when the rear wheel spins', () => {
    /** Highest rpm compared with what the ground speed alone would give in that gear. */
    const extraRpm = (surface: 'packed' | 'mud', throttle: number): number => {
      const sim = makeSim(plainWorld(surface));
      ride(sim, 20, (c) => holdSpeed(c, sim, 8), () => sim.current.speed >= 7.9);
      ride(sim, 0.5);
      let most = 0;
      ride(sim, 0.8, (c) => { c.throttle = throttle; }, () => {
        const { speed, gear, rpm } = sim.current;
        const rolling = (speed / config.body.rearWheelRadius) * gearRatio(gear) * (60 / (Math.PI * 2));
        most = Math.max(most, rpm / rolling);
        return false;
      });
      return most;
    };
    expect(extraRpm('packed', 0.1)).toBeLessThan(1.1);
    expect(extraRpm('mud', 1)).toBeGreaterThan(1.35);
  });
});

describe('in the air', () => {
  /** Rides off a ledge and reports the pitch reached just before landing. */
  const airPitch = (hold: { throttle?: number; rearBrake?: number; lean?: number }): number => {
    const sim = makeSim(plainWorld('packed', { heightAt: (_x, z) => (z > -30 ? 0 : -6) }));
    ride(sim, 8, (c) => holdSpeed(c, sim, 12), () => sim.current.airTime > 0.05);
    ride(sim, 0.6, (c) => { c.throttle = 0; c.frontBrake = 0; Object.assign(c, hold); });
    return degrees(sim.current.pitch);
  };

  it('throttle lifts the nose, rear brake drops it, and leaning turns it', () => {
    const neutral = airPitch({});
    expect(airPitch({ throttle: 1 })).toBeGreaterThan(neutral + 2);
    expect(airPitch({ rearBrake: 1 })).toBeLessThan(neutral - 2);
    expect(airPitch({ lean: 1 })).toBeLessThan(neutral - 10);
    expect(airPitch({ lean: -1 })).toBeGreaterThan(neutral + 10);
  });
});

describe('getting around', () => {
  it.each(SURFACES)('pulls away from a standstill on %s', (surface) => {
    const sim = makeSim(plainWorld(surface));
    ride(sim, 6, (c) => { c.throttle = 1; });
    expect(sim.current.speed).toBeGreaterThan(3);
  });

  it('climbs the 30 degree side of the hill with a run-up', () => {
    const sim = makeSim({ ...fieldWorld, checkpoints: [{ name: 'east of the hill', x: 137, z: 0, heading: Math.PI / 2 }] });
    ride(sim, 10, (c) => { c.throttle = 1; }, () => sim.current.x < 112);
    expect(sim.current.x).toBeLessThan(112);
    expect(sim.current.y).toBeGreaterThan(8);
    expect(sim.crashes).toBe(0);
  });

  it('shifts itself up and back down, and by hand in manual mode', () => {
    const sim = makeSim(plainWorld());
    ride(sim, 6, (c) => { c.throttle = 1; });
    expect(sim.current.gear).toBe(5);
    ride(sim, 5, (c) => { c.throttle = 0; c.frontBrake = 1; });
    expect(sim.current.gear).toBeLessThanOrEqual(2);

    config.engine.automaticGears = 0;
    try {
      const manual = makeSim(plainWorld());
      ride(manual, 3, (c) => { c.throttle = 1; });
      expect(manual.current.gear).toBe(1);
      expect(manual.current.speed).toBeLessThan(13);
      manual.step({ ...createControls(), shiftUp: true }, PHYSICS_DT);
      expect(manual.current.gear).toBe(2);
    } finally {
      config.engine.automaticGears = 1;
    }
  });

  it('can ride a whole lap of the test field without crashing', () => {
    const sim = makeSim(fieldWorld);
    const pilot = new Autopilot();
    const seconds = ride(sim, 150, (c) => pilot.drive(sim, c), () => pilot.laps > 0 || sim.crashes > 0);
    expect(sim.crashReason).toBe('');
    expect(pilot.laps).toBe(1);
    expect(seconds).toBeLessThan(120);
  }, 30_000);
});

describe('test field jumps are fair', () => {
  /** Rides straight at a jump and holds a speed, or keeps W down when `speed` is null. */
  const jump = (startZ: number, endZ: number, speed: number | null, throttleInAir: boolean) => {
    const sim = makeSim({ ...fieldWorld, checkpoints: [{ name: 'run-up', x: 0, z: startZ, heading: 0 }] });
    let longest = 0;
    ride(sim, 20, (c) => {
      if (speed === null) c.throttle = 1;
      else holdSpeed(c, sim, speed);
      if (sim.current.airTime > 0.1) { c.throttle = throttleInAir ? 1 : 0; c.frontBrake = 0; }
    }, () => {
      longest = Math.max(longest, sim.current.airTime);
      return sim.crashes > 0 || sim.current.z < endZ;
    });
    return { crashes: sim.crashes, reason: sim.crashReason, longest };
  };

  it.each([6, 10, 14, 18, null])('both jumps at %s m/s with hands off in the air', (speed) => {
    const result = jump(108, -60, speed, false);
    expect(result.crashes, result.reason).toBe(0);
    if (speed === null || speed >= 14) expect(result.longest).toBeGreaterThan(0.6);
  });

  it.each([10, 14, 18, null])('both jumps at %s m/s with the throttle held open', (speed) => {
    const result = jump(108, -60, speed, true);
    expect(result.crashes, result.reason).toBe(0);
  });
});
