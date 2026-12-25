import type { Preset } from './quality.ts';

/** Lowers the resolution when frames are late, and raises it again when there is room. */
export class ResolutionControl {
  scale = 1;
  private sum = 0;
  private frames = 0;
  private calm = 0;
  static readonly MIN = 0.6;

  /** Returns true when the scale changed. `target` is the longest frame that still counts as smooth. */
  frame(ms: number, target = 17.6): boolean {
    // A tab that was hidden, or a freeze, says nothing about the graphics chip.
    if (ms <= 0 || ms > 200) return false;
    this.sum += ms;
    if (++this.frames < 45) return false;
    const average = this.sum / this.frames;
    this.sum = 0;
    this.frames = 0;
    const before = this.scale;
    if (average > target) {
      // Cost follows the number of pixels, which is the square of the scale.
      this.scale = Math.max(ResolutionControl.MIN, this.scale * Math.max(0.8, Math.sqrt(target / average) * 0.98));
      this.calm = 0;
    } else if (++this.calm >= 8 && this.scale < 1) {
      this.scale = Math.min(1, this.scale + 0.05);
      this.calm = 0;
    }
    return Math.abs(before - this.scale) > 1e-6;
  }
}

/**
 * Picks a preset from a few seconds on Medium. `gpuMs` is the real work when the browser tells us;
 * frame time alone cannot show how much room is left, because it waits for the screen.
 */
export function pickPreset(frameMs: number, gpuMs: number | null): Preset {
  if (gpuMs !== null && gpuMs > 0) return gpuMs < 6.5 ? 'high' : gpuMs < 14 ? 'medium' : 'low';
  return frameMs > 22 ? 'low' : frameMs < 9 ? 'high' : 'medium';
}
