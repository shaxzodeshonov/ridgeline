/**
 * Every tuning number in the game lives here and shows up in the debug panel.
 * Units: metres, kilograms, seconds, newtons, unless the name says otherwise.
 */

/** Fixed by design, not tuning: changing these changes every recorded run. */
export const PHYSICS_HZ = 120;
export const PHYSICS_DT = 1 / PHYSICS_HZ;
export const MAX_STEPS_PER_FRAME = 5;

export const config = {
  input: {
    /** Time for keyboard steering to go from centre to full lock. */
    steerRampMs: 150,
    stickDeadzone: 0.12,
    triggerDeadzone: 0.04,
    /** Holding Y this long restarts the run; a shorter press goes to the checkpoint. */
    holdToRestartMs: 500,
  },
  /** Phase 0 stand-in for the bike. Replaced in Phase 1. */
  cube: {
    acceleration: 9,
    brakeDeceleration: 14,
    drag: 0.35,
    maxSpeed: 20,
    turnRate: 1.8,
    autoSpeed: 8,
    autoSteer: 0.35,
    areaHalfSize: 90,
  },
  camera: {
    fov: 60,
    height: 5,
    distance: 9,
  },
};

export type Config = typeof config;

/** Slider limits for the debug panel: [min, max, step]. */
export const configRanges: {
  [G in keyof Config]: { [K in keyof Config[G]]: readonly [number, number, number] };
} = {
  input: {
    steerRampMs: [0, 500, 10],
    stickDeadzone: [0, 0.4, 0.01],
    triggerDeadzone: [0, 0.3, 0.01],
    holdToRestartMs: [200, 1500, 50],
  },
  cube: {
    acceleration: [1, 30, 0.5],
    brakeDeceleration: [1, 30, 0.5],
    drag: [0, 2, 0.05],
    maxSpeed: [5, 40, 1],
    turnRate: [0.2, 5, 0.1],
    autoSpeed: [0, 20, 0.5],
    autoSteer: [-1, 1, 0.05],
    areaHalfSize: [20, 200, 10],
  },
  camera: {
    fov: [40, 110, 1],
    height: [1, 20, 0.5],
    distance: [3, 30, 0.5],
  },
};
