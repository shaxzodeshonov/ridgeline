/** npm run sounds:check   Tests every loop for clicks and measures the rpm of every engine loop. */
import { existsSync } from 'node:fs';
import { allFiles, ENGINE_RPMS, engineLoop, loopFiles } from '../../src/audio/soundList.ts';
import { CLICK_LIMIT, measureRpm, peak, seamClick } from '../../src/audio/loopCheck.ts';
import { RATE, readWav } from './wav.ts';

const path = (name: string): string => `public/assets/audio/${name}.wav`;
const problems: string[] = allFiles.filter((name) => !existsSync(path(name))).map((name) => `${name} is missing`);
const labels = new Map(ENGINE_RPMS.flatMap((rpm) => [[engineLoop('on', rpm), rpm], [engineLoop('off', rpm), rpm]] as const));
console.log('loop                 seconds  peak   seam   rpm in name  measured');
for (const name of loopFiles.filter((n) => existsSync(path(n)))) {
  const { samples, rate } = readWav(path(name));
  const click = seamClick(samples);
  const label = labels.get(name);
  const rpm = label ? measureRpm(samples, rate) : 0;
  console.log(`${name.padEnd(20)} ${(samples.length / rate).toFixed(2).padStart(7)} ${peak(samples).toFixed(2).padStart(5)} `
    + `${click.toFixed(2).padStart(6)} ${label ? String(label).padStart(12) + rpm.toFixed(0).padStart(10) : ''}`);
  if (rate !== RATE) problems.push(`${name} is ${rate} Hz, not ${RATE}`);
  if (click > CLICK_LIMIT) problems.push(`${name} clicks when it repeats`);
  if (peak(samples) > 0.99) problems.push(`${name} is clipped`);
  if (label && Math.abs(rpm / label - 1) > 0.02) problems.push(`${name} measures ${rpm.toFixed(0)} rpm`);
}
for (const problem of problems) console.log(`PROBLEM ${problem}`);
console.log(problems.length ? `${problems.length} problems` : 'No clicks, every rpm matches.');
if (problems.length) process.exitCode = 1;
