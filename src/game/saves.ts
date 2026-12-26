import { config, configRanges } from '../core/config.ts';
import { SPLITS } from './run.ts';

export type Quality = 'low' | 'medium' | 'high';
export const QUALITIES: readonly Quality[] = ['low', 'medium', 'high'];

export interface Settings {
  /** Null until the first-start test has picked one. */
  quality: Quality | null;
  volume: number;
  /** 0 = none, 1 = full. */
  ridingHelp: number;
  fieldOfView: number;
  cameraShake: number;
  horizonLock: number;
  motionBlur: boolean;
  ghost: boolean;
  miles: boolean;
}
export interface Best { time: number; splits: number[]; ghost: string }

/** The part of localStorage we use, so tests can pass a plain object. */
export interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void }

const KEY = 'ridgeline-save-1';
const defaults = (): Settings => ({
  quality: null, volume: config.sound.volume, ridingHelp: config.help.amount, fieldOfView: config.comfort.fieldOfView, cameraShake: config.comfort.cameraShake,
  horizonLock: config.comfort.horizonLock, motionBlur: true, ghost: true, miles: false,
});

/** Best time, ghost, settings and which hints are done. Works without storage too; it just forgets. */
export class Saves {
  settings = defaults();
  best: Best | null = null;
  hints: string[] = [];
  private readonly store: Store | null;

  constructor(store: Store | null) {
    this.store = store;
    try {
      const raw: unknown = JSON.parse(store?.getItem(KEY) ?? 'null');
      if (raw && typeof raw === 'object') this.read(raw as Record<string, unknown>);
    } catch {
      // A damaged save starts fresh.
    }
  }

  private read(raw: Record<string, unknown>): void {
    const from = (raw.settings ?? {}) as Record<string, unknown>;
    const to = this.settings as unknown as Record<string, unknown>;
    const limits: Record<string, readonly [number, number, number]> = { ...configRanges.comfort, volume: configRanges.sound.volume, ridingHelp: configRanges.help.amount };
    for (const [key, value] of Object.entries(this.settings)) {
      const saved = from[key];
      if (key === 'quality') {
        if (QUALITIES.includes(saved as Quality)) to[key] = saved;
      } else if (typeof saved === typeof value) {
        const range = limits[key];
        to[key] = range ? Math.min(range[1], Math.max(range[0], Number.isFinite(saved) ? saved as number : value as number)) : saved;
      }
    }
    const best = raw.best as Best | null | undefined;
    if (best && Number.isFinite(best.time) && Array.isArray(best.splits) && best.splits.length === SPLITS && best.splits.every(Number.isFinite) && typeof best.ghost === 'string') {
      this.best = { time: best.time, splits: best.splits, ghost: best.ghost };
    }
    if (Array.isArray(raw.hints)) this.hints = raw.hints.filter((h): h is string => typeof h === 'string');
  }

  /** Puts the player's settings into config. */
  apply(): void {
    const { settings } = this;
    config.sound.volume = settings.volume;
    config.help.amount = settings.ridingHelp;
    config.comfort.fieldOfView = settings.fieldOfView;
    config.comfort.cameraShake = settings.cameraShake;
    config.comfort.horizonLock = settings.horizonLock;
  }

  write(): void {
    try {
      this.store?.setItem(KEY, JSON.stringify({ settings: this.settings, best: this.best, hints: this.hints }));
    } catch {
      // Full or forbidden storage: the game goes on without saving.
    }
  }

  /** Returns true when this is a new best. */
  finish(time: number, splits: readonly number[], ghost: () => string): boolean {
    if (this.best && this.best.time <= time) return false;
    this.best = { time, splits: [...splits], ghost: ghost() };
    this.write();
    return true;
  }
}

/** Private windows can throw just for touching localStorage. */
export function browserStore(): Store | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}
