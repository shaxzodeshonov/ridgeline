import { smooth } from '../world/surfaces.ts';

/** One set of numbers describes the weather anywhere on the trail. Physics, view and sound all read it. */
export interface Weather {
  /** Share of light lost per metre, times 1000. */
  fog: number;
  /** 0 to 1. */
  rain: number;
  /** Side wind in m/s, positive to the right. */
  wind: number;
  wetness: number;
  /** Daylight, from 0 to 1. */
  light: number;
  /** 0 = clear sunset, 1 = grey cloud. */
  cloud: number;
  /** Chance of lightning, from 0 to 1. */
  storm: number;
  /** Fog and sky colour, 0 to 1 each. */
  red: number; green: number; blue: number;
}

export const presets = {
  sunset: { fog: 1.6, rain: 0, wind: 0, wetness: 0, light: 1, cloud: 0, storm: 0, red: 0.86, green: 0.6, blue: 0.42 },
  windy: { fog: 1.8, rain: 0, wind: 7, wetness: 0, light: 0.95, cloud: 0.05, storm: 0, red: 0.84, green: 0.61, blue: 0.46 },
  fog: { fog: 17, rain: 0, wind: 0, wetness: 0.25, light: 0.62, cloud: 0.7, storm: 0, red: 0.6, green: 0.62, blue: 0.6 },
  rain: { fog: 8, rain: 1, wind: 3, wetness: 1, light: 0.42, cloud: 1, storm: 0.15, red: 0.36, green: 0.4, blue: 0.43 },
  night: { fog: 7, rain: 0.65, wind: -4, wetness: 1, light: 0.03, cloud: 1, storm: 1, red: 0.016, green: 0.022, blue: 0.034 },
} satisfies Record<string, Weather>;
export type PresetName = keyof typeof presets;

/** From here on, this weather. In between it blends over `over` metres. */
const PLAN: readonly { s: number; over: number; name: PresetName }[] = [
  { s: 270, over: 60, name: 'windy' }, { s: 540, over: 60, name: 'sunset' }, { s: 640, over: 160, name: 'fog' },
  { s: 1230, over: 180, name: 'rain' }, { s: 1900, over: 220, name: 'night' },
];
const KEYS = Object.keys(presets.sunset) as (keyof Weather)[];

/** Set from the debug keys to try any weather anywhere. */
export const forced: { name: PresetName | null } = { name: null };

const result: Weather = { ...presets.sunset };
/** The answer is reused by the next call, so read it at once. */
export function weatherAt(s: number): Weather {
  if (forced.name) return Object.assign(result, presets[forced.name]);
  Object.assign(result, presets.sunset);
  for (let i = 0; i < PLAN.length; i++) {
    const step = PLAN[i]!;
    const t = smooth((s - step.s) / step.over + 0.5);
    if (t === 0) break;
    const next: Weather = presets[step.name];
    for (let k = 0; k < KEYS.length; k++) result[KEYS[k]!] += (next[KEYS[k]!] - result[KEYS[k]!]) * t;
  }
  return result;
}
