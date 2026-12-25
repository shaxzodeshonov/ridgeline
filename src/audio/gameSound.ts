import type { BikeSim, BikeState } from '../bike/physics.ts';
import { Ambience } from './ambience.ts';
import { EngineSound } from './engineSound.ts';
import { Mixer } from './mixer.ts';
import { RiderSound } from './rider.ts';
import { TyreSound } from './tyreSound.ts';

/** What the weather adds to the sound. */
export interface AirSound { gust: number; rain: number; forest: number }

/** Everything you hear while riding. */
export class GameSound {
  readonly mixer = new Mixer();
  readonly engine = new EngineSound(this.mixer);
  readonly tyres = new TyreSound(this.mixer);
  readonly rider = new RiderSound(this.mixer);
  readonly ambience = new Ambience(this.mixer);
  private started = false;

  /** Call from a click. Safe to call again. */
  async start(): Promise<void> {
    await this.mixer.start();
    if (this.started) return;
    this.started = true;
    this.engine.start();
    this.tyres.start();
    this.ambience.start();
  }

  update(state: BikeState, sim: BikeSim, air: AirSound, quiet: boolean, seconds: number): void {
    if (!this.started) return;
    const { crashed } = sim;
    this.mixer.update(crashed, quiet);
    this.engine.update(state.rpm, state.throttle, state.gear, sim.engine.limiting, crashed, seconds);
    if (quiet) return;
    this.tyres.update(state, sim.surfaceName, crashed, seconds);
    this.rider.update(state, crashed, seconds);
    this.ambience.update(crashed ? 0 : Math.abs(state.speed), air.gust, air.rain, air.forest);
  }
}
