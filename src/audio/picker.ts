import type { Rng } from '../core/rng.ts';

/** Picks one of several variations and never the same one twice in a row. */
export class Picker {
  private last = -1;
  private readonly count: number;
  private readonly rng: Rng;

  constructor(count: number, rng: Rng) {
    this.count = count;
    this.rng = rng;
  }

  next(): number {
    if (this.count < 2) return 0;
    let pick = Math.floor(this.rng.next() * (this.last < 0 ? this.count : this.count - 1));
    if (this.last >= 0 && pick >= this.last) pick++;
    this.last = pick;
    return pick;
  }
}
