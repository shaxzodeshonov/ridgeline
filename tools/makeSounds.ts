/**
 * npm run sounds: renders every sound in the game into public/assets/audio.
 * All of them are made from maths, so they have no license. To use recordings instead,
 * replace the files, and for engine loops also the rpm values in engine.json.
 */
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { saveWav } from './sound/dsp.ts';
import { engineLoop } from './sound/engine.ts';
import { breath, gasp, grunt } from './sound/voice.ts';
import { shots, tyreLoops, weatherLoops } from './sound/world.ts';

const DIR = 'public/assets/audio';
mkdirSync(DIR, { recursive: true });
for (const file of readdirSync(DIR)) if (file.endsWith('.wav')) rmSync(`${DIR}/${file}`);

/** Neighbours are close enough that pitch never moves past 0.8 to 1.25. */
const ENGINE_RPM = [1800, 2800, 4200, 6200, 8400, 10800];
const engine: { on: { file: string; rpm: number }[]; off: { file: string; rpm: number }[] } = { on: [], off: [] };
for (const [i, rpm] of ENGINE_RPM.entries()) {
  for (const set of ['on', 'off'] as const) {
    const loop = engineLoop(rpm, set === 'on' ? 1 : 0, 10 + i * 2 + (set === 'on' ? 0 : 1));
    const file = `engine-${set}-${rpm}`;
    saveWav(`${DIR}/${file}.wav`, loop.samples);
    engine[set].push({ file, rpm: Math.round(loop.rpm * 100) / 100 });
  }
}
writeFileSync(`${DIR}/engine.json`, `${JSON.stringify(engine, null, 2)}\n`);

for (const [name, loop] of Object.entries(tyreLoops())) saveWav(`${DIR}/tyre-${name}.wav`, loop);
for (const [name, loop] of Object.entries(weatherLoops())) saveWav(`${DIR}/${name}.wav`, loop);
for (const [name, shot] of Object.entries(shots())) saveWav(`${DIR}/${name}.wav`, shot);
for (let i = 1; i <= 5; i++) {
  for (const [name, effort] of [['calm', 0], ['working', 0.5], ['hard', 1]] as const) {
    saveWav(`${DIR}/breath-in-${name}${i}.wav`, breath(false, effort, 200 + i * 7 + effort * 40), true);
    saveWav(`${DIR}/breath-out-${name}${i}.wav`, breath(true, effort, 300 + i * 7 + effort * 40), true);
  }
  for (const [name, strength] of [['light', 0.1], ['medium', 0.5], ['heavy', 1]] as const) {
    saveWav(`${DIR}/grunt-${name}${i}.wav`, grunt(strength, 400 + i * 11 + strength * 50), true);
  }
  saveWav(`${DIR}/gasp${i}.wav`, gasp(500 + i), true);
  saveWav(`${DIR}/groan${i}.wav`, grunt(0.9, 600 + i, true), true);
}
const files = readdirSync(DIR).filter((f) => f.endsWith('.wav'));
const bytes = files.reduce((sum, f) => sum + statSync(`${DIR}/${f}`).size, 0);
console.log(`${files.length} sounds, ${(bytes / 1e6).toFixed(1)} MB`);
