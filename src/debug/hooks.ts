import type { GameSound } from '../audio/gameSound.ts';
import type { FixedLoop } from '../core/loop.ts';
import type { Session } from '../game/session.ts';
import type { RollingStats } from '../core/stats.ts';

/** What tools/shot.ts and tools/perf.ts read from the page. */
export interface RidgelineHooks {
  ready: boolean;
  error: string | null;
  gpuName: string;
  /** Frames over 50 ms, recorded only with ?perf. `at` is page time in ms. */
  freezes: { at: number; ms: number }[];
  sound?: GameSound;
  /** The menu, clock and results. Null in tools and ?debug. */
  session?: Session | null;
  /** Lets the test rider steer. */
  autopilot?: boolean;
  /** Whole number: how many times faster than real the ride goes. For tests. */
  timeScale?: number;
  /** With ?shot only: sets up one screenshot and resolves when it is on the canvas. */
  shoot?: (name: string) => Promise<void>;
  loop?: FixedLoop;
  frameMs?: RollingStats;
  physicsMs?: RollingStats;
  /** Whole frame of JavaScript work, including physics. */
  cpuMs?: RollingStats;
  gpuMs?: RollingStats;
  render?: { drawCalls: number; triangles: number };
}

declare global {
  interface Window {
    ridgeline: RidgelineHooks;
  }
}
