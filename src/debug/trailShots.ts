import type { PresetName } from '../weather/weather.ts';

/** Repeatable pictures on the mountain: the test rider rides to `s`, then the picture is taken. */
export interface TrailShot {
  s: number;
  /** Looks from beside the trail instead of from the rider's eyes: metres right, up and ahead of the bike. */
  from?: readonly [number, number, number];
  weather?: PresetName;
  /** Lightning at the moment of the picture. */
  flash?: boolean;
  /** Wait until the bike is in the air. */
  air?: boolean;
}
export const trailShots: Readonly<Record<string, TrailShot>> = {
  'trail-start': { s: 0 },
  'trail-ridge': { s: 185 },
  'trail-jump': { s: 412, air: true },
  'trail-forest': { s: 705 },
  'trail-roots': { s: 944 },
  'trail-mud': { s: 1370 },
  'trail-puddle': { s: 1531 },
  'trail-night': { s: 2100 },
  'trail-storm': { s: 2225, flash: true },
  'trail-finish': { s: 2470 },
  'trail-above': { s: 300, from: [-26, 22, -30] },
};
