import { CHECKPOINT_EVERY, TRAIL_LENGTH } from '../world/trail.ts';

export type RunPhase = 'waiting' | 'countdown' | 'riding' | 'finished';
/** 250 m, 500 m … 2250 m and the finish. */
export const SPLITS = TRAIL_LENGTH / CHECKPOINT_EVERY;

/** One ride from the start to the finish: the clock, split times and crashes. */
export class Run {
  phase: RunPhase = 'waiting';
  /** Seconds since GO. */
  time = 0;
  /** Seconds until GO. */
  countdown = 0;
  crashes = 0;
  /** Time at each split, filled in as they are passed. */
  readonly splits: number[] = [];
  onCount: ((left: number) => void) | null = null;
  onGo: (() => void) | null = null;
  onSplit: ((index: number, time: number) => void) | null = null;
  onFinish: ((time: number) => void) | null = null;

  start(countdown: number): void {
    this.phase = 'countdown';
    this.countdown = countdown;
    this.time = 0;
    this.crashes = 0;
    this.splits.length = 0;
  }

  stop(): void {
    this.phase = 'waiting';
  }

  /** Every physics step. `s` is the distance along the trail. */
  step(s: number, dt: number): void {
    if (this.phase === 'countdown') {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'riding';
        this.onGo?.();
      } else if (Math.ceil(this.countdown) < before) this.onCount?.(Math.ceil(this.countdown));
      return;
    }
    if (this.phase !== 'riding') return;
    this.time += dt;
    // One at a time, so nobody skips a checkpoint by falling down the mountain.
    const next = (this.splits.length + 1) * CHECKPOINT_EVERY;
    if (s < next || s > next + 60) return;
    this.splits.push(this.time);
    if (this.splits.length === SPLITS) {
      this.phase = 'finished';
      this.onFinish?.(this.time);
    } else this.onSplit?.(this.splits.length - 1, this.time);
  }

  /** The checkpoint a crash goes back to. */
  get checkpoint(): number {
    return Math.min(this.splits.length, SPLITS - 1);
  }
}

/** 187.43 → "3:07.4" */
export function clock(seconds: number, digits = 1): string {
  const unit = 10 ** digits;
  const all = Math.floor(seconds * unit + 1e-6);
  const minutes = Math.floor(all / (60 * unit));
  const rest = ((all % (60 * unit)) / unit).toFixed(digits);
  return `${minutes}:${rest.padStart(digits ? 3 + digits : 2, '0')}`;
}

/** −1.234 → "−1.23" */
export const gap = (seconds: number): string => `${seconds < 0 ? '−' : '+'}${Math.abs(seconds).toFixed(2)}`;
