import { MAX_STEPS_PER_FRAME, PHYSICS_DT } from './config.ts';

/** Absorbs float drift so that 60 fps gives exactly 2 steps per frame. */
const EPSILON = 1e-9;

/**
 * Turns uneven frame times into fixed physics steps.
 * Render between the last two states using `alpha` (0 = previous, 1 = current).
 */
export class FixedLoop {
  alpha = 0;
  stepCount = 0;
  /** Seconds thrown away because a frame was too slow to catch up. */
  droppedSeconds = 0;

  private accumulator = 0;
  private readonly step: (dt: number) => void;

  constructor(step: (dt: number) => void) {
    this.step = step;
  }

  /** Returns how many physics steps ran. */
  advance(frameSeconds: number): number {
    // Browser timestamps can jump backwards slightly; never run time in reverse.
    if (frameSeconds > 0) this.accumulator += frameSeconds;

    let steps = 0;
    while (this.accumulator >= PHYSICS_DT - EPSILON && steps < MAX_STEPS_PER_FRAME) {
      this.step(PHYSICS_DT);
      this.accumulator -= PHYSICS_DT;
      this.stepCount++;
      steps++;
    }

    if (this.accumulator >= PHYSICS_DT - EPSILON) {
      const kept = this.accumulator % PHYSICS_DT;
      this.droppedSeconds += this.accumulator - kept;
      this.accumulator = kept;
    }
    this.alpha = Math.min(1, Math.max(0, this.accumulator / PHYSICS_DT));
    return steps;
  }
}
