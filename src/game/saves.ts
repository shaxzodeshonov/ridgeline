import { PRESETS, type Preset } from '../view/quality.ts';

/** Best run and settings in the browser's storage. Everything read back is checked, never trusted. */
export interface Settings {
  /** 'auto' picks one from a short test. */
  quality: Preset | 'auto';
  volume: number;
  cameraShake: number;
  horizonLock: number;
  fieldOfView: number;
  /** Follows the trail and slows down for corners. 0 = off. */
  ridingHelp: number;
  /** The rider wipes the visor after a few seconds of mud. Off: the owner wants to do it. Was `autoWipe`, on by default; old saves are ignored. */
  wipeForMe: boolean;
  landingHelp: number;
  automaticGears: boolean;
  ghost: boolean;
}
export const DEFAULT_SETTINGS: Settings = {
  quality: 'auto', volume: 0.8, cameraShake: 1, horizonLock: 0, fieldOfView: 85, ridingHelp: 0.8, wipeForMe: false, landingHelp: 0.5, automaticGears: true, ghost: true,
};
export interface Best { time: number; splits: number[]; ghost: string | null }

/** The part of localStorage used here, so tests can pass a plain object. */
export interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void }

/** A new layout of the trail makes old times unfair, so raise this with it. */
export const TRACK_VERSION = 2;
const SETTINGS = 'ridgeline-settings';
const BEST = `ridgeline-best-${TRACK_VERSION}`;
const PICKED = 'ridgeline-picked-quality';
const SEEN = 'ridgeline-seen-hints';

export class Saves {
  private readonly store: Store | null;
  constructor(store: Store | null) {
    this.store = store;
  }

  private read(key: string): unknown {
    try {
      return JSON.parse(this.store?.getItem(key) ?? 'null');
    } catch {
      return null;
    }
  }
  /** False when the browser refuses, for example in a private window. */
  private write(key: string, value: unknown): boolean {
    try {
      this.store?.setItem(key, JSON.stringify(value));
      return this.store !== null;
    } catch {
      return false;
    }
  }

  settings(): Settings {
    const saved = this.read(SETTINGS);
    const out = { ...DEFAULT_SETTINGS };
    if (typeof saved !== 'object' || saved === null) return out;
    const from = saved as Partial<Record<keyof Settings, unknown>>;
    const number = (key: 'volume' | 'cameraShake' | 'horizonLock' | 'ridingHelp' | 'landingHelp' | 'fieldOfView', min: number, max: number): void => {
      const v = from[key];
      if (typeof v === 'number' && v >= min && v <= max) out[key] = v;
    };
    number('volume', 0, 1); number('cameraShake', 0, 1); number('horizonLock', 0, 1); number('ridingHelp', 0, 1); number('landingHelp', 0, 1); number('fieldOfView', 60, 110);
    if (from.quality === 'auto' || PRESETS.includes(from.quality as Preset)) out.quality = from.quality as Settings['quality'];
    if (typeof from.automaticGears === 'boolean') out.automaticGears = from.automaticGears;
    if (typeof from.wipeForMe === 'boolean') out.wipeForMe = from.wipeForMe;
    if (typeof from.ghost === 'boolean') out.ghost = from.ghost;
    return out;
  }
  saveSettings(settings: Settings): void {
    this.write(SETTINGS, settings);
  }

  best(): Best | null {
    const saved = this.read(BEST) as Partial<Best> | null;
    if (typeof saved !== 'object' || saved === null) return null;
    const { time, splits, ghost } = saved;
    if (typeof time !== 'number' || !(time > 0) || !Array.isArray(splits) || !splits.every((v) => typeof v === 'number')) return null;
    return { time, splits, ghost: typeof ghost === 'string' ? ghost : null };
  }
  saveBest(best: Best): void {
    // The time matters more than the ghost, if there is only room for one.
    if (!this.write(BEST, best)) this.write(BEST, { ...best, ghost: null });
  }

  picked(): Preset | null {
    const saved = this.read(PICKED);
    return PRESETS.includes(saved as Preset) ? (saved as Preset) : null;
  }
  savePicked(preset: Preset): void {
    this.write(PICKED, preset);
  }

  hintsSeen(): boolean {
    return this.read(SEEN) === true;
  }
  saveHintsSeen(): void {
    this.write(SEEN, true);
  }
}

export function openSaves(): Saves {
  try {
    return new Saves(window.localStorage);
  } catch {
    return new Saves(null);
  }
}
