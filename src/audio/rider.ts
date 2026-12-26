import type { BikeState } from '../bike/physics.ts';
import { clamp } from '../core/vec.ts';
import { luck, type Mixer } from './mixer.ts';

export type BreathLevel = 'calm' | 'working' | 'hard';

/** 0 to 1. Rises quickly with work and falls slowly, like a real heart rate. */
export class Effort {
  value = 0;

  update(speed: number, impact: number, slide: number, dt: number): void {
    const work = clamp(speed / 26, 0, 1) * 0.55 + clamp(Math.abs(slide) / 0.5, 0, 1) * 0.35 + clamp(impact / 7, 0, 1) * 0.9;
    const target = clamp(work, 0, 1);
    this.value += (target - this.value) * (1 - Math.exp(-dt / (target > this.value ? 3.5 : 11)));
  }

  get level(): BreathLevel {
    return this.value < 0.28 ? 'calm' : this.value < 0.55 ? 'working' : 'hard';
  }

  /** Time for one breath in and out. */
  get breathSeconds(): number {
    return 4 - 2.7 * clamp(this.value / 0.8, 0, 1);
  }
}

/** Breathing, grunts and gasps. */
export class RiderSound {
  readonly effort = new Effort();
  private readonly mixer: Mixer;
  private untilBreath = 1;
  private breathingIn = true;
  private lastImpact = 0;
  private wasCrashed = false;
  private gaspWait = 0;
  private voiceBusy = 0;

  constructor(mixer: Mixer) {
    this.mixer = mixer;
  }

  update(state: BikeState, crashed: boolean, dt: number): void {
    const { mixer, effort } = this;
    effort.update(Math.abs(state.speed), state.impact, state.slideAngle, dt);
    this.voiceBusy -= dt;
    this.gaspWait -= dt;

    if (crashed && !this.wasCrashed) {
      mixer.play('crash', 'tyres', 1);
      this.say('groan', 0.9, 1.4, 0.18);
    }
    this.wasCrashed = crashed;

    const hit = state.impact;
    if (hit > this.lastImpact + 1.5 && hit > 2.6 && !crashed) {
      const strength = hit < 4.5 ? 'light' : hit < 7 ? 'medium' : 'heavy';
      this.say(`grunt-${strength}`, clamp(hit / 9, 0.35, 1), 0.5, 0.03);
    }
    this.lastImpact = hit;

    // A slide that nearly got away, or a front wheel that let go.
    const scare = Math.abs(state.slideAngle) > 0.62 || (state.frontSlip > 2.2 && state.speed > 9);
    if (scare && this.gaspWait <= 0 && !crashed) {
      this.gaspWait = 6;
      this.say('gasp', 0.6, 0.5);
    }

    this.untilBreath -= dt;
    if (this.untilBreath > 0 || this.voiceBusy > 0 || crashed) return;
    const { level, breathSeconds } = effort;
    mixer.playAny(`breath-${this.breathingIn ? 'in' : 'out'}-${level}`, 5, 'rider', 0.35 + 0.65 * effort.value, 0.05);
    this.untilBreath = breathSeconds * (this.breathingIn ? 0.42 : 0.58) * (0.92 + luck.next() * 0.16);
    this.breathingIn = !this.breathingIn;
  }

  private say(name: string, volume: number, seconds: number, delay = 0): void {
    if (this.voiceBusy > 0.15 && name !== 'groan') return;
    this.mixer.playAny(name, 5, 'rider', volume, 0.05, delay);
    this.voiceBusy = seconds;
    this.untilBreath = Math.max(this.untilBreath, seconds);
    // Whatever just knocked the air out, the next breath goes in.
    this.breathingIn = true;
  }
}
