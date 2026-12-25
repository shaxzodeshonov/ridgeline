import type { BikeState } from '../bike/physics.ts';
import type { Controls } from '../core/input.ts';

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

  constructor(known: boolean) {
    this.known = known;
  }

  update(state: BikeState, controls: Controls, crashed: boolean, mud: number, pad: boolean, seconds: number): string | null {
    if (crashed) {
      this.crashTime += seconds;
      return this.crashTime < 6 ? (pad ? 'Y: back to the checkpoint' : 'C: back to the checkpoint') : null;
    }
    // Mud can come at any time, and riding blind is no fun, so this one always shows.
    if (mud > 0.1) return pad ? 'X: wipe the visor' : 'F: wipe the visor';
    if (this.known) return null;
    if (state.speed > 5) this.gone = true;
    if (!this.gone) return pad ? 'Hold the right trigger to ride' : 'Hold W to ride';
    if (Math.abs(controls.steer) > 0.3) this.steered += seconds;
    if (this.steered < 0.6) return pad ? 'Left stick: steer' : 'A and D: steer';
    if (controls.frontBrake > 0 || controls.rearBrake > 0) this.braked += seconds;
    if (this.braked < 0.3) return pad ? 'Left trigger: front brake. A: rear brake' : 'S: front brake. Space: rear brake';
    if (Math.abs(controls.lean) > 0.3) this.leaned += seconds;
    if (this.leaned < 0.3) return pad ? 'Left stick up and down: lean, also in the air' : 'Up and down arrows: lean, also in the air';
    if (this.leaned < 99) { this.leaned = 99; this.finished = true; }
    return null;
  }
}
