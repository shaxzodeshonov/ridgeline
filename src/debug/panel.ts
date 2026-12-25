import GUI from 'lil-gui';
import { config, configRanges } from '../core/config.ts';

/** One slider for every number in config.ts. Toggle with the ` key. */
export function createPanel(): GUI {
  const gui = new GUI({ title: 'Tuning (` to hide)' });
  for (const group of Object.keys(config) as (keyof typeof config)[]) {
    const folder = gui.addFolder(group);
    const values = config[group] as Record<string, number>;
    const ranges = configRanges[group] as Record<string, readonly [number, number, number]>;
    for (const key of Object.keys(values)) {
      const [min, max, step] = ranges[key]!;
      folder.add(values, key, min, max, step);
    }
  }
  return gui;
}
