import { PHYSICS_DT } from '../src/core/config.ts';
import { createControls, type Controls } from '../src/core/input.ts';
import { BikeSim, type BikeWorld } from '../src/bike/physics.ts';
import { setSurface, type SurfaceName } from '../src/world/surfaces.ts';

/** Endless ground of one surface. `slope` is the rise per metre while riding towards -Z. */
export function plainWorld(surface: SurfaceName = 'packed', extra: Partial<BikeWorld> = {}, slope = 0): BikeWorld {
  return {
    heightAt: (_x, z) => -z * slope,
    surfaceAt: (_x, _z, out) => setSurface(out, surface),
    obstacles: [],
    checkpoints: [{ name: 'start', x: 0, z: 0, heading: 0 }],
    isInside: () => true,
    ...extra,
  };
}

const sims: BikeSim[] = [];
export function makeSim(world: BikeWorld): BikeSim {
  const sim = new BikeSim(world);
  sims.push(sim);
  return sim;
}
export function freeSims(): void {
  for (const sim of sims.splice(0)) sim.free();
}

export type Drive = (controls: Controls, seconds: number, sim: BikeSim) => void;

/** Runs until time is up or `drive` (or `until`) says stop. Returns the seconds that passed. */
export function ride(sim: BikeSim, seconds: number, drive?: Drive, until?: (sim: BikeSim) => boolean): number {
  const controls = createControls();
  const steps = Math.round(seconds / PHYSICS_DT);
  for (let i = 0; i < steps; i++) {
    drive?.(controls, i * PHYSICS_DT, sim);
    sim.step(controls, PHYSICS_DT);
    if (until?.(sim)) return (i + 1) * PHYSICS_DT;
  }
  return seconds;
}

/** A simple throttle and brake hand that holds a speed. */
export function holdSpeed(controls: Controls, sim: BikeSim, target: number): void {
  const error = target - sim.current.speed;
  controls.throttle = Math.min(1, Math.max(0, 0.12 + error * 0.4));
  controls.frontBrake = error < -1 ? 0.3 : 0;
}

export const degrees = (radians: number): number => (radians * 180) / Math.PI;
