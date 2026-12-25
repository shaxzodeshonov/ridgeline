import { SAMPLES, trace, TRAIL_LENGTH, type TrailJump } from '../world/trail.ts';

export interface Design { layout: [number, number][]; jumps: TrailJump[] }

export { readDesign, storeDesign } from './designStore.ts';

/** Traces a design and lists what would ride badly. */
export function trailShape(design: Design): { x: Float64Array; z: Float64Array; starts: number[]; problems: string[] } {
  const [x, z, heading, curve] = [0, 0, 0, 0].map(() => new Float64Array(SAMPLES)) as [Float64Array, Float64Array, Float64Array, Float64Array];
  trace(design.layout, x, z, heading, curve);
  const problems: string[] = [];
  const starts: number[] = [];
  let sum = 0;
  for (const [length] of design.layout) { starts.push(sum); sum += length; }
  if (sum !== TRAIL_LENGTH) problems.push(`The lengths add up to ${sum} m instead of ${TRAIL_LENGTH} m.`);
  let tight = 0;
  for (let i = 0; i < SAMPLES; i++) tight = Math.max(tight, Math.abs(curve[i]!));
  if (tight > 1 / 14) problems.push(`The tightest bend has a radius of ${(1 / tight).toFixed(0)} m; below 14 m is hard to ride.`);
  near: for (let i = 0; i < SAMPLES; i += 5) {
    for (let k = i + 80; k < SAMPLES; k += 5) {
      if (Math.hypot(x[i]! - x[k]!, z[i]! - z[k]!) < 34) {
        problems.push(`The trail comes too close to itself near ${i - 40} m and ${k - 40} m.`);
        break near;
      }
    }
  }
  for (const j of design.jumps) {
    let bend = 0;
    for (let s = j.s - 4; s < j.s + j.ramp + j.top + j.landing; s++) bend = Math.max(bend, Math.abs(curve[Math.round(s) + 40] ?? 0));
    if (bend > 0.006) problems.push(`The jump at ${j.s} m is not on a straight.`);
  }
  return { x, z, starts, problems };
}
