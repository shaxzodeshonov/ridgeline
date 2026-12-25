import type { Design } from './trailDesign.ts';

const KEY = 'ridgeline-trail-design';

/** Kept apart from the trail itself: ?custom must read this before the trail file loads. */
export function readDesign(): Design | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Design | null;
    const numbers = (list: unknown): boolean => Array.isArray(list) && list.every((v) => Number.isFinite(v));
    if (!d || !Array.isArray(d.layout) || !d.layout.every((p) => numbers(p) && p.length === 2)) return null;
    if (!Array.isArray(d.jumps) || !d.jumps.every((j) => numbers([j.s, j.ramp, j.top, j.landing, j.height]))) return null;
    return d;
  } catch {
    return null;
  }
}
export function storeDesign(design: Design | null): void {
  try {
    if (design) localStorage.setItem(KEY, JSON.stringify(design));
    else localStorage.removeItem(KEY);
  } catch {
    // A private window may refuse; the editor still works until it closes.
  }
}
