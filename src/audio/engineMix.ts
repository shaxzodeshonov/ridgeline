import { ENGINE_RPMS } from './soundList.ts';

/** Which loops play at an rpm. Written into the same object, so nothing is created per frame. */
export interface EngineMix {
  /** Index of the lower loop. The upper one is the next. */
  low: number;
  lowGain: number;
  highGain: number;
  lowRate: number;
  highRate: number;
}
export const createEngineMix = (): EngineMix => ({ low: 0, lowGain: 1, highGain: 0, lowRate: 1, highRate: 1 });

const MIN_RATE = 0.8;
const MAX_RATE = 1.25;
const clampRate = (rate: number): number => Math.min(MAX_RATE, Math.max(MIN_RATE, rate));

/** The two loops nearest the rpm, crossfaded so the loudness stays the same. */
export function engineMix(rpm: number, out: EngineMix): EngineMix {
  const last = ENGINE_RPMS.length - 2;
  let low = 0;
  while (low < last && rpm > ENGINE_RPMS[low + 1]!) low++;
  const a = ENGINE_RPMS[low]!;
  const b = ENGINE_RPMS[low + 1]!;
  // Each loop is silent before its pitch would have to move past the limits.
  const from = Math.max(a, b * MIN_RATE);
  const to = Math.min(b, a * MAX_RATE);
  const t = Math.min(1, Math.max(0, from < to ? Math.log(rpm / from) / Math.log(to / from) : rpm < (a + b) / 2 ? 0 : 1));
  out.low = low;
  out.lowGain = Math.cos((t * Math.PI) / 2);
  out.highGain = Math.sin((t * Math.PI) / 2);
  out.lowRate = clampRate(rpm / a);
  out.highRate = clampRate(rpm / b);
  return out;
}
