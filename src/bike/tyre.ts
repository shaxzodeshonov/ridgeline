import { config } from '../core/config.ts';

/**
 * Share of the available grip a tyre gives at slip `s`, where 1 is the best slip.
 * Rises smoothly to 1, then fades to `slideGrip` so a slide can be saved.
 */
export function gripCurve(s: number): number {
  if (s <= 1) return s * (1.5 - 0.5 * s * s);
  const { slideGrip, slideFade } = config.tyres;
  const t = Math.min(1, (s - 1) / slideFade);
  return 1 - (1 - slideGrip) * t * t * (3 - 2 * t);
}

/** The slip that gives this share of the grip, below the peak. Exact inverse of `gripCurve`. */
export function slipForGrip(share: number): number {
  return 2 * Math.sin(Math.asin(Math.min(1, Math.max(-1, share))) / 3);
}
