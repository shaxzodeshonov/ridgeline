import type { BikeState } from '../bike/physics.ts';
import { Effort } from './effort.ts';
import type { Mixer } from './mixer.ts';

/** Breathing that follows the effort, grunts on landings, a gasp on a close call, a groan on a crash. */
export class RiderSound {
  readonly effort = new Effort();
  private readonly mixer: Mixer;
  private nextBreath = 1;
  private lastAir = 0;
  private wasCrashed = false;
  private gaspWait = 0;
  /** Seconds until the voice is free again. One mouth, one sound. */
  private busy = 0;

  constructor(mixer: Mixer) {
    this.mixer = mixer;
  }

  update(state: BikeState, crashed: boolean, seconds: number): void {
    const { effort, mixer } = this;
    this.busy -= seconds;
    this.gaspWait -= seconds;
    this.nextBreath -= seconds;
    if (crashed) {
      if (!this.wasCrashed) this.say('groan', 1);
      this.wasCrashed = true;
      this.lastAir = 0;
      return;
    }
    this.wasCrashed = false;
    effort.update(Math.abs(state.speed), state.slideAngle, state.airTime > 0.2, seconds);

    if (this.lastAir > 0.25 && state.airTime === 0) {
      const into = state.impact;
      effort.hit(into);
      if (into > 6.5) this.say('gruntHard', 1);
      else if (into > 4) this.say('gruntMedium', 0.9);
      else if (into > 1.8) this.say('gruntSoft', 0.8);
    }
    this.lastAir = state.airTime;

    // Nearly down: a big slide or a deep lean.
    const close = Math.abs(state.slideAngle) > 0.62 || Math.abs(state.lean) > 0.98;
    if (close && state.speed > 7 && this.gaspWait <= 0) {
      this.say('gasp', 0.9);
      this.gaspWait = 3;
    }
    if (this.nextBreath <= 0 && this.busy <= 0) {
      const length = mixer.play(effort.breath, 'rider', 0.5 + 0.5 * effort.value);
      this.nextBreath = Math.max(length + 0.12, effort.pause);
    }
  }

  private say(name: 'groan' | 'gasp' | 'gruntSoft' | 'gruntMedium' | 'gruntHard', gain: number): void {
    if (this.busy > 0 && name !== 'groan') return;
    this.busy = this.mixer.play(name, 'rider', gain) + 0.15;
    this.nextBreath = Math.max(this.nextBreath, this.busy);
  }
}
