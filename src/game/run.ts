import { config } from '../core/config.ts';

/** The clock of one run: countdown, split times and the finish. Counts physics time, so it is exact. */
export type RunPhase = 'countdown' | 'riding' | 'finished';

export class Run {
  phase: RunPhase = 'countdown';
  /** Seconds since GO. */
  time = 0;
  /** Seconds left before GO. */
  countdown = 3;
  crashes = 0;
  /** Time at each checkpoint, the finish last. */
  readonly splits: number[] = [];
  /** Set on the step something happened, cleared by the next one. */
  newSplit = false;
  finishedNow = false;
  private readonly checkpoints: number;

  /** `checkpoints` does not count the start. */
  constructor(checkpoints: number) {
    this.checkpoints = checkpoints;
  }

  /** The first start counts down from 3. A restart goes almost at once. */
  restart(first: boolean): void {
    this.phase = 'countdown';
    this.countdown = first ? config.run.countdownSeconds : config.run.restartSeconds;
    this.time = 0;
    this.crashes = 0;
    this.splits.length = 0;
    this.newSplit = this.finishedNow = false;
  }

  /** `checkpoint` is the last one reached, 0 being the start. `s` is metres along the trail. */
  step(checkpoint: number, s: number, length: number, seconds: number): void {
    this.newSplit = this.finishedNow = false;
    if (this.phase === 'finished') return;
    if (this.phase === 'countdown') {
      this.countdown -= seconds;
      if (this.countdown <= 1e-9) this.phase = 'riding';
      return;
    }
    this.time += seconds;
    while (this.splits.length < checkpoint) {
      this.splits.push(this.time);
      this.newSplit = true;
    }
    // Riding wide of the last checkpoint still counts; missing two does not.
    if (s >= length && checkpoint >= this.checkpoints - 1) {
      while (this.splits.length < this.checkpoints) this.splits.push(this.time);
      this.splits.push(this.time);
      this.phase = 'finished';
      this.finishedNow = true;
    }
  }
}

/** 3:07.42 */
export function clock(seconds: number): string {
  const hundredths = Math.round(seconds * 100);
  const minutes = Math.floor(hundredths / 6000);
  const rest = hundredths % 6000;
  return `${minutes}:${String(Math.floor(rest / 100)).padStart(2, '0')}.${String(rest % 100).padStart(2, '0')}`;
}
/** +1.20 or -0.35 */
export function difference(seconds: number): string {
  const rounded = Math.round(seconds * 100) / 100;
  return `${rounded < 0 ? '-' : '+'}${Math.abs(rounded).toFixed(2)}`;
}
