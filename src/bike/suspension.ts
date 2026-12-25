import { config } from '../core/config.ts';

/** The bump stop works over this last share of the travel. */
const BUMP_STOP_SHARE = 0.2;

/** Spring squash of a bike standing still. */
export function sag(gravity: number): number {
  return (config.body.mass * gravity) / 2 / config.suspension.spring;
}

/**
 * Force along the fork in newtons. `compression` in metres, `speed` positive while squashing.
 * Never negative, because the ground cannot pull a wheel down.
 */
export function suspensionForce(compression: number, speed: number): number {
  if (compression <= 0) return 0;
  const s = config.suspension;
  let force = s.spring * compression + (speed > 0 ? s.compressionDamping : s.reboundDamping) * speed;
  const zone = s.travel * BUMP_STOP_SHARE;
  const into = (compression - (s.travel - zone)) / zone;
  if (into > 0) {
    // Squared inside the travel, then straight, so an extreme hit cannot make it explode.
    const stop = s.bumpStop * (into < 1 ? into * into : 2 * into - 1);
    force += speed > 0 ? stop : stop * s.bumpStopReturn;
  }
  return force > 0 ? force : 0;
}
