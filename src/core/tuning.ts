import { config, configRanges, type Config } from './config.ts';

/** Remembers what the player changed in the tuning panel, and turns it back into config.ts code. */

type Values = Record<string, Record<string, number>>;
const live = config as unknown as Values;
const ranges = configRanges as unknown as Record<string, Record<string, readonly number[]>>;
const defaults: Readonly<Values> = structuredClone(live);

/** Rounds away float noise such as 0.30000000000000004. */
const tidy = (value: number): number => Number(value.toPrecision(6));

export function defaultValue(group: keyof Config, key: string): number {
  return defaults[group]![key]!;
}

/** The changed values only, laid out like config.ts with the old value beside each. Empty if nothing changed. */
export function exportChanges(): string {
  const groups: string[] = [];
  for (const [group, values] of Object.entries(live)) {
    const lines = Object.entries(values)
      .filter(([key, value]) => tidy(value) !== defaults[group]![key])
      .map(([key, value]) => `    ${key}: ${tidy(value)}, // was ${defaults[group]![key]}`);
    if (lines.length > 0) groups.push(`  ${group}: {\n${lines.join('\n')}\n  },`);
  }
  return groups.join('\n');
}

export function resetTuning(): void {
  for (const [group, values] of Object.entries(live)) Object.assign(values, defaults[group]);
}

/** Changes as text to keep between visits. Each one remembers the default it was made against. */
export function saveTuning(): string {
  const saved: Record<string, [value: number, from: number]> = {};
  for (const [group, values] of Object.entries(live)) {
    for (const [key, value] of Object.entries(values)) {
      const from = defaults[group]![key]!;
      if (tidy(value) !== from) saved[`${group}.${key}`] = [tidy(value), from];
    }
  }
  return JSON.stringify(saved);
}

/** Puts saved changes back. Skips any whose default in config.ts has changed since. */
export function loadTuning(text: string | null): void {
  let saved: unknown;
  try {
    saved = JSON.parse(text ?? '{}');
  } catch {
    return;
  }
  if (typeof saved !== 'object' || saved === null) return;
  for (const [path, entry] of Object.entries(saved)) {
    const [group, key] = path.split('.') as [string, string];
    const limits = Object.hasOwn(ranges, group) ? ranges[group]![key] : undefined;
    if (!limits || !Array.isArray(entry)) continue;
    const [value, from] = entry as unknown[];
    if (from !== defaults[group]![key] || typeof value !== 'number') continue;
    if (value >= limits[0]! && value <= limits[1]!) live[group]![key] = value;
  }
}
