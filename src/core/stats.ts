/** Fixed-size rolling window of numbers. Pushing never allocates. */
export class RollingStats {
  count = 0;
  private readonly samples: Float32Array;
  private readonly sorted: Float32Array;
  private index = 0;

  constructor(size: number) {
    this.samples = new Float32Array(size);
    this.sorted = new Float32Array(size);
  }

  push(value: number): void {
    this.samples[this.index] = value;
    this.index = (this.index + 1) % this.samples.length;
    if (this.count < this.samples.length) this.count++;
  }

  reset(): void {
    this.count = 0;
    this.index = 0;
  }

  /** `p` from 0 to 1. Sorts a copy, so call it a few times a second at most. */
  percentile(p: number): number {
    if (this.count === 0) return 0;
    this.sorted.fill(Infinity);
    for (let i = 0; i < this.count; i++) this.sorted[i] = this.samples[i]!;
    this.sorted.sort();
    return this.sorted[Math.min(this.count - 1, Math.floor(p * this.count))]!;
  }
}
