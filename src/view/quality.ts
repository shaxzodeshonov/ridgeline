import type { Quality } from '../game/saves.ts';

export interface QualityLevel {
  /** Most screen pixels per CSS pixel. */
  pixelRatio: number;
  ambientOcclusion: boolean;
  bloom: boolean;
  shadowSize: number;
  /** Where each shadow step ends, as a share of `shadowReach`. */
  shadowSteps: readonly number[];
  shadowReach: number;
  /** Share of the grass and other small things. */
  plants: number;
  /** Metres: full trees, simple trees, flat pictures. */
  treesNear: number;
  treesMiddle: number;
  treesFar: number;
  anisotropy: number;
}

export const LEVELS: Readonly<Record<Quality, QualityLevel>> = {
  high: {
    pixelRatio: 1.5, ambientOcclusion: true, bloom: true, shadowSize: 2048, shadowSteps: [0.06, 0.28, 1], shadowReach: 130,
    plants: 1, treesNear: 34, treesMiddle: 95, treesFar: 520, anisotropy: 8,
  },
  medium: {
    pixelRatio: 1, ambientOcclusion: false, bloom: true, shadowSize: 1536, shadowSteps: [0.16, 1], shadowReach: 90,
    plants: 0.55, treesNear: 22, treesMiddle: 65, treesFar: 420, anisotropy: 4,
  },
  low: {
    pixelRatio: 0.75, ambientOcclusion: false, bloom: false, shadowSize: 1024, shadowSteps: [1], shadowReach: 40,
    plants: 0.25, treesNear: 12, treesMiddle: 40, treesFar: 300, anisotropy: 2,
  },
};

/** What the 3-second test means. `ms` is the average frame on High. A 60 Hz screen never shows less than 16.7. */
export const pickQuality = (ms: number): Quality => (ms <= 17.6 ? 'high' : ms <= 30 ? 'medium' : 'low');

/** Longest frame that still feels like 60 per second, with a little room for screen timing. */
const SLOW_MS = 18.2;

/** Draws fewer pixels while the graphics chip is too slow, from 100% down to 60%. */
export class DynamicResolution {
  scale = 1;
  /** Never goes back to a size that was too slow. */
  private ceiling = 1;
  private total = 0;
  private frames = 0;
  private calm = 0;
  private sinceRaise = Infinity;
  /** Frame time at full size, to see whether fewer pixels help at all. */
  private atFull = 0;
  private useless = false;

  /** Returns true when `scale` changed. */
  frame(ms: number): boolean {
    // A single long stop, such as a hidden tab, says nothing about speed.
    if (ms > 250 || this.useless) return false;
    this.total += ms;
    this.frames++;
    if (this.total < 1000) return false;
    const usual = this.total / this.frames;
    this.sinceRaise += this.total;
    this.total = this.frames = 0;
    if (usual > SLOW_MS) {
      this.calm = 0;
      if (this.scale === 1) this.atFull = usual;
      if (this.scale <= 0.6) {
        // A slow screen or processor: fewer pixels only make it ugly.
        if (usual < this.atFull * 0.95) return false;
        this.useless = true;
        return this.set(1);
      }
      if (this.sinceRaise < 4000) this.ceiling = Math.max(0.6, this.scale - 0.1);
      return this.set(this.scale - (usual > SLOW_MS * 1.5 ? 0.2 : 0.1));
    }
    if (++this.calm < 6 || this.scale >= this.ceiling) return false;
    this.calm = 0;
    this.sinceRaise = 0;
    return this.set(Math.min(this.ceiling, this.scale + 0.1));
  }

  private set(scale: number): boolean {
    const next = Math.round(Math.min(1, Math.max(0.6, scale)) * 10) / 10;
    if (next === this.scale) return false;
    this.scale = next;
    return true;
  }
}
