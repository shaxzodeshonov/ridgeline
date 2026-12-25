import { config } from '../core/config.ts';

export type Breath = 'breathCalm' | 'breathWork' | 'breathHard';

/** How hard the rider is working, from 0 to 1. Rises fast and calms down slowly. */
export class Effort {
  value = 0;

  reset(): void {
    this.value = 0;
  }

  update(speed: number, slide: number, airborne: boolean, seconds: number): void {
    const target = Math.min(1, (speed / 34) * 0.75 + Math.min(1, Math.abs(slide) / 0.5) * 0.4 + (airborne ? 0.3 : 0));
    const { effortRiseSeconds, effortFallSeconds } = config.sound;
    const time = target > this.value ? effortRiseSeconds : effortFallSeconds;
    this.value += (target - this.value) * (1 - Math.exp(-seconds / Math.max(0.05, time)));
  }

  /** `into` is the landing speed in m/s. */
  hit(into: number): void {
    this.value = Math.min(1, this.value + into * 0.04);
  }

  get breath(): Breath {
    return this.value < 0.3 ? 'breathCalm' : this.value < 0.6 ? 'breathWork' : 'breathHard';
  }

  /** Seconds between breaths. */
  get pause(): number {
    return 3.4 - 2.5 * this.value;
  }
}
