import type { SurfaceName } from '../world/surfaces.ts';

/**
 * Every sound file in public/assets/audio, without the .wav. To use a real recording, put a file
 * with the same name in that folder, set the rpm here if it is an engine loop, run
 * `npm run sounds:check`, and update ASSETS.md.
 */

/** Neighbours are at most 1.56 times apart, so the pitch is never shifted by more than 25%. */
export const ENGINE_RPMS = [1800, 2600, 3800, 5500, 7900, 10800] as const;
export const engineLoop = (load: 'on' | 'off', rpm: number): string => `engine-${load}-${rpm}`;

const numbered = (name: string, count: number): string[] => Array.from({ length: count }, (_, i) => `${name}-${i + 1}`);

export const shots = {
  start: ['engine-start'],
  stop: ['engine-stop'],
  shift: numbered('shift', 2),
  pop: numbered('pop', 4),
  knock: numbered('knock', 3),
  splash: numbered('splash', 3),
  thunder: numbered('thunder', 3),
  breathCalm: numbered('breath-calm', 5),
  breathWork: numbered('breath-work', 5),
  breathHard: numbered('breath-hard', 5),
  gruntSoft: numbered('grunt-soft', 5),
  gruntMedium: numbered('grunt-medium', 5),
  gruntHard: numbered('grunt-hard', 5),
  gasp: numbered('gasp', 5),
  groan: numbered('groan', 5),
  wipe: ['wipe'],
  tick: ['tick'],
  go: ['go'],
} satisfies Record<string, string[]>;
export type ShotName = keyof typeof shots;

export const tyreLoops: Record<SurfaceName, string> = {
  packed: 'tyre-packed', loose: 'tyre-loose', mud: 'tyre-mud', rock: 'tyre-rock', roots: 'tyre-roots', puddle: 'tyre-puddle',
};
export const loops = ['wind', 'rain', 'forest', 'chain', 'skid'] as const;

export const engineFiles: string[] = ENGINE_RPMS.flatMap((rpm) => [engineLoop('on', rpm), engineLoop('off', rpm)]);
export const loopFiles: string[] = [...engineFiles, ...Object.values(tyreLoops), ...loops];
export const allFiles: string[] = [...loopFiles, ...Object.values(shots).flat()];
