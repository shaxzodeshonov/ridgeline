import { Rng } from '../core/rng.ts';

/** Decides when lightning strikes and how bright it is right now. */
export class Lightning {
  brightness = 0;
  /** Metres away. Set on the frame it strikes, 0 on every other. */
  struck = 0;
  private readonly rng = new Rng(13);
  private wait = 4;
  private age = 9;
  private size = 1;

  update(storm: number, seconds: number): void {
    this.struck = 0;
    this.age += seconds;
    if (storm > 0.05) {
      this.wait -= seconds * storm;
      if (this.wait <= 0) {
        this.wait = this.rng.range(4, 11);
        this.strike(this.rng.range(250, 2200));
      }
    }
    // Two or three flickers, not one smooth fade.
    const t = this.age;
    const flicker = Math.exp(-t * 14) + (t > 0.13 ? 0.8 * Math.exp(-(t - 0.13) * 10) : 0) + (t > 0.3 ? 0.4 * Math.exp(-(t - 0.3) * 6) : 0);
    this.brightness = t < 2 ? flicker * this.size : 0;
  }

  strike(distance: number): void {
    this.struck = distance;
    this.age = 0;
    this.size = Math.max(0.3, 1 - distance / 3000);
  }
}
