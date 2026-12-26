import { config } from '../core/config.ts';
import { smooth } from '../world/surfaces.ts';

/**
 * One set of numbers for everything the weather touches: light, fog, rain, wind, grip and sound.
 * It changes smoothly along the trail. No Three.js here, because the physics uses it too.
 */
export interface Weather {
  /** Brightness and colour of the sun or moon. */
  sun: number; sunR: number; sunG: number; sunB: number;
  /** Tint of the photographed sky, and how much cloud covers it. */
  skyR: number; skyG: number; skyB: number;
  cloud: number; cloudR: number; cloudG: number; cloudB: number;
  /** 1 / distance in metres where the fog has taken about 60% of the view. */
  fog: number; fogR: number; fogG: number; fogB: number;
  /** Fog colour towards the sun. */
  glowR: number; glowG: number; glowB: number;
  /** Extra soft light from above. */
  fill: number;
  exposure: number;
  /** 0 to 1. */
  rain: number; wetness: number; storm: number; lightning: number;
  forest: number;
  headlight: number;
  /** Side wind in m/s, positive pushes to the right, and how gusty it is. */
  wind: number; gusts: number;
}

/** The look and the danger of each section, in the order of `sections` in trail.ts. */
export const PRESETS: readonly Weather[] = [
  // Ridge: sunset, dry, long views and a strong wind from the left.
  {
    sun: 7.5, sunR: 1, sunG: 0.62, sunB: 0.33, skyR: 0.62, skyG: 0.6, skyB: 0.66,
    cloud: 0, cloudR: 0.5, cloudG: 0.45, cloudB: 0.45,
    fog: 0.0005, fogR: 0.3, fogG: 0.33, fogB: 0.44, glowR: 1.0, glowG: 0.5, glowB: 0.24,
    fill: 0, exposure: 1.1, rain: 0, wetness: 0, storm: 0, lightning: 0, forest: 0.12, headlight: 0, wind: 9, gusts: 0.7,
  },
  // Forest: the last sun between the trees and fog that hides the next corner.
  {
    sun: 3.6, sunR: 1, sunG: 0.66, sunB: 0.38, skyR: 0.5, skyG: 0.52, skyB: 0.58,
    cloud: 0.25, cloudR: 0.36, cloudG: 0.37, cloudB: 0.4,
    fog: 0.0105, fogR: 0.3, fogG: 0.33, fogB: 0.36, glowR: 0.7, glowG: 0.44, glowB: 0.25,
    fill: 0.15, exposure: 1.2, rain: 0, wetness: 0.15, storm: 0.05, lightning: 0, forest: 1, headlight: 0, wind: 2, gusts: 0.4,
  },
  // Mud valley: heavy rain under a grey sky.
  {
    sun: 0.2, sunR: 0.75, sunG: 0.8, sunB: 0.9, skyR: 0.3, skyG: 0.33, skyB: 0.38,
    cloud: 1, cloudR: 0.25, cloudG: 0.28, cloudB: 0.32,
    fog: 0.0085, fogR: 0.2, fogG: 0.225, fogB: 0.255, glowR: 0.23, glowG: 0.25, glowB: 0.28,
    fill: 0.55, exposure: 1.4, rain: 1, wetness: 1, storm: 0.45, lightning: 0.15, forest: 0.25, headlight: 0.35, wind: 4, gusts: 0.8,
  },
  // Night descent: storm, wet rock, and only the headlight and the lightning.
  {
    sun: 0.16, sunR: 0.45, sunG: 0.6, sunB: 1, skyR: 0.02, skyG: 0.03, skyB: 0.05,
    cloud: 1, cloudR: 0.012, cloudG: 0.017, cloudB: 0.028,
    fog: 0.0075, fogR: 0.009, fogG: 0.012, fogB: 0.019, glowR: 0.01, glowG: 0.013, glowB: 0.02,
    fill: 0.02, exposure: 1.7, rain: 0.8, wetness: 1, storm: 1, lightning: 1, forest: 0.1, headlight: 1, wind: 7, gusts: 1,
  },
];

const KEYS = Object.keys(PRESETS[0]!) as (keyof Weather)[];

/** Where each section's weather takes over, and over how many metres. */
const CHANGES = [{ at: 590, over: 150 }, { at: 1190, over: 190 }, { at: 1880, over: 220 }] as const;

export const createWeather = (): Weather => ({ ...PRESETS[0]! });

/** Weather at one place on the trail. `forced` picks one section's weather everywhere. */
export function weatherAt(s: number, out: Weather, forced = -1): Weather {
  Object.assign(out, PRESETS[forced >= 0 ? forced : 0]);
  if (forced >= 0) return out;
  for (let i = 0; i < CHANGES.length; i++) {
    const { at, over } = CHANGES[i]!;
    const t = smooth((s - at + over / 2) / over);
    if (t <= 0) break;
    const next = PRESETS[i + 1]!;
    if (t >= 1) Object.assign(out, next);
    else for (const key of KEYS) out[key] += (next[key] - out[key]) * t;
  }
  return out;
}

/** What the weather does to the tyres: wet ground holds less. */
export const wetGrip = (w: Weather): number => 1 - w.wetness * config.weather.wetGripLoss;

/** Side wind right now: a steady part and gusts that come and go. Repeats exactly for the same time. */
export function windNow(w: Weather, time: number): number {
  const gust = Math.sin(time * 0.7) * 0.5 + Math.sin(time * 1.73 + 1) * 0.35 + Math.sin(time * 3.1 + 2) * 0.15;
  return w.wind * (1 + w.gusts * gust);
}
