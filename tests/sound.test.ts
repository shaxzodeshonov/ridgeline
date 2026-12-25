import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Effort } from '../src/audio/effort.ts';
import { createEngineMix, engineMix } from '../src/audio/engineMix.ts';
import { CLICK_LIMIT, measureRpm, seamClick } from '../src/audio/loopCheck.ts';
import { Picker } from '../src/audio/picker.ts';
import { allFiles, ENGINE_RPMS, engineLoop, loopFiles, shots } from '../src/audio/soundList.ts';
import { Rng } from '../src/core/rng.ts';
import { readWav } from '../tools/sound/wav.ts';

const file = (name: string): string => `public/assets/audio/${name}.wav`;

describe('engine crossfade', () => {
  it('keeps the loudness and the pitch limits at every rpm', () => {
    const mix = createEngineMix();
    for (let rpm = 1800; rpm <= 11000; rpm += 10) {
      engineMix(rpm, mix);
      expect(mix.lowGain ** 2 + mix.highGain ** 2).toBeCloseTo(1, 6);
      // A loop that can be heard plays at the true rpm, not at a clamped one.
      if (mix.lowGain > 0.02) expect(ENGINE_RPMS[mix.low]! * mix.lowRate, `low at ${rpm}`).toBeCloseTo(rpm, 0);
      if (mix.highGain > 0.02) expect(ENGINE_RPMS[mix.low + 1]! * mix.highRate, `high at ${rpm}`).toBeCloseTo(rpm, 0);
    }
  });

  it('never jumps between loops', () => {
    const mix = createEngineMix();
    const gains = (rpm: number): number[] => {
      engineMix(rpm, mix);
      return ENGINE_RPMS.map((_, i) => (i === mix.low ? mix.lowGain : i === mix.low + 1 ? mix.highGain : 0));
    };
    let before = gains(1800);
    for (let rpm = 1801; rpm <= 11000; rpm++) {
      const now = gains(rpm);
      now.forEach((g, i) => expect(Math.abs(g - before[i]!)).toBeLessThan(0.02));
      before = now;
    }
  });
});

describe('sound files', () => {
  it('are all there', () => {
    expect(allFiles.filter((name) => !existsSync(file(name)))).toEqual([]);
  });

  it('are listed in ASSETS.md', () => {
    expect(readFileSync('ASSETS.md', 'utf8')).toContain('audio/*.wav');
  });

  it.each(loopFiles)('%s repeats without a click', (name) => {
    expect(seamClick(readWav(file(name)).samples)).toBeLessThan(CLICK_LIMIT);
  });

  it.each(ENGINE_RPMS.flatMap((rpm) => [['on', rpm], ['off', rpm]] as const))('engine %s %i has the rpm in its name', (load, rpm) => {
    const { samples, rate } = readWav(file(engineLoop(load, rpm)));
    expect(Math.abs(measureRpm(samples, rate) / rpm - 1)).toBeLessThan(0.02);
  });

  it('the click check catches a bad loop', () => {
    const { samples } = readWav(file('engine-on-3800'));
    expect(seamClick(samples.slice(0, samples.length - 137))).toBeGreaterThan(CLICK_LIMIT);
  });
});

describe('rider', () => {
  it('has at least 5 variations and never repeats one', () => {
    for (const name of ['breathCalm', 'breathWork', 'breathHard', 'gruntSoft', 'gruntMedium', 'gruntHard', 'gasp', 'groan'] as const) {
      expect(shots[name].length).toBeGreaterThanOrEqual(5);
    }
    const picker = new Picker(5, new Rng(1));
    const seen = new Set<number>();
    for (let i = 0, last = -1; i < 500; i++) {
      const pick = picker.next();
      expect(pick).not.toBe(last);
      expect(pick).toBeLessThan(5);
      seen.add(last = pick);
    }
    expect(seen.size).toBe(5);
  });

  it('breathes harder and faster at speed, and calms down again', () => {
    const effort = new Effort();
    const calm = effort.pause;
    for (let i = 0; i < 1200; i++) effort.update(27, 0.3, false, 1 / 60);
    expect(effort.breath).toBe('breathHard');
    expect(effort.pause).toBeLessThan(calm / 1.8);
    for (let i = 0; i < 3600; i++) effort.update(0, 0, false, 1 / 60);
    expect(effort.breath).toBe('breathCalm');
  });
});
