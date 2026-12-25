import type { BikeSim } from '../bike/physics.ts';
import type { FixedLoop } from '../core/loop.ts';
import type { RollingStats } from '../core/stats.ts';

/** What tools/shot.ts and tools/perf.ts read from the page. */
export interface RidgelineHooks {
  ready: boolean;
  error: string | null;
  gpuName: string;
  /** Frames over 50 ms, recorded only with ?perf. `at` is page time in ms. */
  freezes: { at: number; ms: number }[];
  loop?: FixedLoop;
  frameMs?: RollingStats;
  physicsMs?: RollingStats;
  /** Whole frame of JavaScript work, including physics. */
  cpuMs?: RollingStats;
  gpuMs?: RollingStats;
  sim?: BikeSim;
  /** Set by tools/play.ts: the test rider takes over the bars. */
  autopilot?: boolean;
  render?: { drawCalls: number; triangles: number };
}

declare global {
  interface Window {
    ridgeline: RidgelineHooks;
  }
}
