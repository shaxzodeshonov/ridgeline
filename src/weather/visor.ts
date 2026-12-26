import type { BikeState } from '../bike/physics.ts';
import { config } from '../core/config.ts';
import { Rng } from '../core/rng.ts';
import { clamp } from '../core/vec.ts';
import type { SurfaceName } from '../world/surfaces.ts';
import type { Weather } from './weather.ts';

/** How much each kind of ground throws at the rider's face. */
const THROWN: Record<SurfaceName, number> = { packed: 0.03, loose: 0.08, mud: 1, rock: 0.02, roots: 0.05, puddle: 1.6 };

/** What sticks to the visor. No drawing here: `onSplat` tells the view where dirt lands. */
export class Visor {
  /** About how much of the view is covered, 0 to 1. */
  dirt = 0;
  /** Water drops, 0 to 1. */
  water = 0;
  /** 0 to 1 while the glove crosses the visor, 1 when it is not there. */
  sweep = 1;
  /** x and y from 0 to 1, size as a share of the view height, 1 for mud and 0 for dust. */
  onSplat: ((x: number, y: number, size: number, muddy: number) => void) | null = null;
  onWipe: (() => void) | null = null;
  private rng = new Rng(52);
  private owed = 0;
  private lastImpact = 0;

  get wiping(): boolean {
    return this.sweep < 1;
  }

  reset(): void {
    this.dirt = this.water = this.owed = this.lastImpact = 0;
    this.sweep = 1;
    this.rng = new Rng(52);
  }

  wipe(): void {
    if (this.wiping) return;
    this.sweep = 0;
    this.onWipe?.();
  }

  /** Every physics step. */
  step(state: BikeState, surface: SurfaceName, grounded: boolean, weather: Weather, dt: number): void {
    const v = config.visor;
    if (this.wiping) {
      this.sweep = Math.min(1, this.sweep + dt / v.wipeSeconds);
      // Mud smears a little: a wipe never cleans everything.
      this.dirt = Math.max(this.dirt * v.smear, this.dirt - dt / v.wipeSeconds);
      this.water = Math.max(0, this.water - dt / v.wipeSeconds);
    } else {
      this.water += (weather.rain - this.water) * Math.min(1, (dt * weather.rain) / v.wetSeconds);
      if (weather.rain < 0.1) this.water = Math.max(0, this.water - dt / 6);
    }
    const speed = Math.max(0, state.speed);
    const spinning = Math.max(0, state.rearSpin * config.body.rearWheelRadius - speed);
    // Rain turns every kind of dirt into a little mud.
    const thrown = THROWN[surface] * (surface === 'mud' || surface === 'puddle' ? 1 : 0.4 + 0.6 * weather.wetness);
    if (grounded) this.owed += dt * v.splatsPerSecond * thrown * (speed / 12 + spinning / 10);
    if (state.impact > this.lastImpact + 1.5) this.owed += thrown * state.impact * 0.8;
    this.lastImpact = state.impact;
    for (; this.owed >= 1; this.owed--) this.splat(surface);
    // Rain slowly washes it off.
    this.dirt = Math.max(0, this.dirt - dt * weather.rain * v.washPerSecond);
  }

  private splat(surface: SurfaceName): void {
    const { rng } = this;
    const muddy = surface === 'mud' || surface === 'puddle' ? 1 : 0.4;
    // Most of it lands low, where the wheel throws it.
    const y = 1 - Math.sqrt(rng.next()) * 0.95;
    const size = rng.range(0.015, 0.05) * (rng.next() < 0.14 ? 2.6 : 1) * (0.5 + 0.5 * muddy);
    this.dirt = clamp(this.dirt + size * size * 7 * muddy, 0, 1);
    this.onSplat?.(rng.next(), y, size, muddy);
  }

  /** One hand is off the bars while wiping. */
  get steering(): number {
    return this.wiping ? 1 - config.visor.wipeSteerLoss : 1;
  }
}
