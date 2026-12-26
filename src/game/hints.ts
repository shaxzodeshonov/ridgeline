import type { BikeState } from '../bike/physics.ts';
import type { Controls } from '../core/input.ts';

export type Device = 'keys' | 'pad' | 'touch';

/** Control hints for the first run. Each one stays only until you have done it. */
export class Hints {
  /** Set once, when the basics have been learnt. */
  finished = false;
  private readonly known: boolean;
  private gone = false;
  private steered = 0;
  private leaned = 0;
  private braked = 0;
  private crashTime = 0;
  private device: Device = 'keys';
  private wipeCount = 0;
  private wipeText = '';

  constructor(known: boolean) {
    this.known = known;
  }

  private say(keys: string, pad: string, touch: string): string {
    return this.device === 'touch' ? touch : this.device === 'pad' ? pad : keys;
  }

  update(state: BikeState, controls: Controls, crashed: boolean, mud: number, device: Device, seconds: number, wipeIn: number | null = null): string | null {
    this.device = device;
    if (crashed) {
      this.crashTime += seconds;
      return this.crashTime < 6 ? this.say('C: back to the checkpoint', 'Y: back to the checkpoint', 'Tap Checkpoint to go back') : null;
    }
    // Counts down to the wipe. The text is only made when the number changes.
    if (wipeIn !== null && mud > 0.012) {
      const count = Math.max(1, Math.ceil(wipeIn));
      if (count !== this.wipeCount || !this.wipeText) {
        this.wipeCount = count;
        this.wipeText = `Visor wipes itself in ${count}. ${this.say('F: wipe now', 'X: wipe now', 'Tap Wipe for now')}`;
      }
      return this.wipeText;
    }
    // Mud can come at any time, and riding blind is no fun, so this one always shows.
    if (mud > 0.04) return this.say('F: wipe the visor', 'X: wipe the visor', 'Tap Wipe to clean the visor');
    if (this.known) return null;
    if (state.speed > 5) this.gone = true;
    if (!this.gone) return this.say('Hold W to ride', 'Hold the right trigger to ride', 'Hold Gas to ride');
    if (Math.abs(controls.steer) > 0.3) this.steered += seconds;
    if (this.steered < 0.6) return this.say('A and D: steer', 'Left stick: steer', 'Left thumb: steer');
    if (controls.frontBrake > 0 || controls.rearBrake > 0) this.braked += seconds;
    if (this.braked < 0.3) return this.say('S: front brake. Space: rear brake', 'Left trigger: front brake. A: rear brake', 'Brake slows you down. Slide locks the rear wheel');
    if (Math.abs(controls.lean) > 0.3) this.leaned += seconds;
    if (this.leaned < 0.3) return this.say('Up and down arrows: lean, also in the air', 'Left stick up and down: lean, also in the air', 'Left thumb up and down: lean, also in the air');
    if (this.leaned < 99) { this.leaned = 99; this.finished = true; }
    return null;
  }
}
