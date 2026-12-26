import type { Controls } from '../core/input.ts';

type Parts = readonly (string | { key: string })[];
interface Hint {
  id: string;
  /** True while the player needs to know this. */
  when: (h: HintState) => boolean;
  /** True while the player does it. */
  doing: (c: Controls) => boolean;
  keys: Parts;
  pad: Parts;
}
export interface HintState { s: number; speed: number; crashes: number; dirt: number; riding: boolean }

const HINTS: readonly Hint[] = [
  { id: 'throttle', when: () => true, doing: (c) => c.throttle > 0.5, keys: ['Hold ', { key: 'W' }, ' to ride'], pad: ['Hold ', { key: 'RT' }, ' to ride'] },
  { id: 'steer', when: (h) => h.speed > 4, doing: (c) => Math.abs(c.steer) > 0.3, keys: ['Steer with ', { key: 'A' }, ' and ', { key: 'D' }], pad: ['Steer with the ', { key: 'left stick' }] },
  { id: 'brake', when: (h) => h.s > 60, doing: (c) => c.frontBrake > 0.2, keys: ['Slow down with ', { key: 'S' }, '. ', { key: 'Space' }, ' slides the rear'], pad: ['Slow down with ', { key: 'LT' }, '. ', { key: 'A' }, ' slides the rear'] },
  { id: 'lean', when: (h) => h.s > 335 && h.s < 420, doing: (c) => Math.abs(c.lean) > 0.3, keys: ['On jumps, shift your weight with ', { key: '↑' }, ' and ', { key: '↓' }], pad: ['On jumps, shift your weight with the ', { key: 'left stick' }, ' up and down'] },
  { id: 'wipe', when: (h) => h.dirt > 0.12, doing: (c) => c.wipe, keys: ['Wipe your visor with ', { key: 'F' }], pad: ['Wipe your visor with ', { key: 'X' }] },
  { id: 'restart', when: (h) => h.crashes > 0, doing: (c) => c.checkpoint || c.restart, keys: [{ key: 'C' }, ' goes back to the checkpoint, ', { key: 'R' }, ' starts over'], pad: [{ key: 'Y' }, ' goes back to the checkpoint, hold it to start over'] },
];
/** Seconds of doing it until the hint has done its job, and the longest it stays. */
const LEARNED = 0.5;
const LONGEST = 8;

/** Picks the one hint that is needed right now. Each disappears for good once it has been used. */
export class Hints {
  current: string | null = null;
  private readonly done: Set<string>;
  private readonly practised = new Map<string, number>();
  private shown = 0;
  onDone: ((all: string[]) => void) | null = null;

  constructor(done: readonly string[]) {
    this.done = new Set(done);
  }

  step(controls: Controls, state: HintState, dt: number): void {
    if (!state.riding) {
      this.current = null;
      return;
    }
    let show: string | null = null;
    for (const hint of HINTS) {
      if (this.done.has(hint.id)) continue;
      if (hint.doing(controls)) {
        const time = (this.practised.get(hint.id) ?? 0) + dt;
        this.practised.set(hint.id, time);
        // Presses such as the wipe last a single step.
        if (time > LEARNED || hint.id === 'wipe' || hint.id === 'restart') this.finish(hint.id);
      } else if (!show && hint.when(state)) show = hint.id;
    }
    if (show !== this.current) this.shown = 0;
    else if (show && (this.shown += dt) > LONGEST && show !== 'throttle') this.finish(show);
    this.current = show;
  }

  private finish(id: string): void {
    this.done.add(id);
    this.onDone?.([...this.done]);
  }

  parts(pad: boolean): Parts | null {
    const hint = HINTS.find((h) => h.id === this.current);
    return hint ? (pad ? hint.pad : hint.keys) : null;
  }
}
