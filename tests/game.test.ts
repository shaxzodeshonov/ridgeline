import { describe, expect, it } from 'vitest';
import { createBikeState } from '../src/bike/physics.ts';
import { config } from '../src/core/config.ts';
import { Ghost, GhostRecorder } from '../src/game/ghost.ts';
import { clock, gap, Run, SPLITS } from '../src/game/run.ts';
import { Saves, type Store } from '../src/game/saves.ts';

const DT = 1 / 120;

describe('a run', () => {
  it('counts down, then times ten splits and finishes', () => {
    const run = new Run();
    const log: string[] = [];
    run.onCount = (n) => log.push(String(n));
    run.onGo = () => log.push('go');
    run.onSplit = (i) => log.push(`split ${i}`);
    run.onFinish = () => log.push('finish');
    run.start(3);
    for (let i = 0; i < 3.1 / DT; i++) run.step(0, DT);
    let s = 0;
    while (run.phase === 'riding') run.step(s += 20 * DT, DT);
    expect(log).toEqual(['2', '1', 'go', ...Array.from({ length: SPLITS - 1 }, (_, i) => `split ${i}`), 'finish']);
    expect(run.time).toBeCloseTo(125, 0);
    expect(run.splits).toHaveLength(SPLITS);
  });

  it('does not give splits for shortcuts', () => {
    const run = new Run();
    run.start(0);
    run.step(0, DT);
    run.step(900, DT);
    expect(run.splits).toHaveLength(0);
    run.step(252, DT);
    expect(run.checkpoint).toBe(1);
  });

  it('forgets the last run when it starts again', () => {
    const run = new Run();
    run.start(0);
    run.step(0, DT);
    run.step(251, DT);
    run.crashes = 3;
    run.start(0.7);
    expect([run.time, run.crashes, run.splits.length, run.phase]).toEqual([0, 0, 0, 'countdown']);
  });

  it('writes times the way racers do', () => {
    expect([clock(0), clock(7.25), clock(187.43), clock(59.999, 2), clock(600)]).toEqual(['0:00.0', '0:07.2', '3:07.4', '0:59.99', '10:00.0']);
    expect([gap(-1.234), gap(0.5)]).toEqual(['−1.23', '+0.50']);
  });
});

describe('ghost', () => {
  it('comes back from storage where it was, between the recorded points', () => {
    const recorder = new GhostRecorder();
    const state = createBikeState();
    recorder.start();
    for (let i = 0; i < 10 / DT; i++) {
      state.x = i * DT * 3;
      state.z = -i * DT * 15;
      recorder.step(i * DT, state);
    }
    const ghost = Ghost.load(recorder.save())!;
    const pose = ghost.at(4.03);
    expect(pose.x).toBeCloseTo(12.09, 1);
    expect(pose.z).toBeCloseTo(-60.45, 1);
    expect(ghost.at(999).z).toBeGreaterThan(-151);
  });

  it('ignores damaged recordings', () => {
    for (const text of ['', 'not base64!', btoa('short')]) expect(Ghost.load(text)).toBeNull();
  });
});

describe('saves', () => {
  const memory = (first?: string): Store & { text: string | null } => ({
    text: first ?? null,
    getItem() { return this.text; },
    setItem(_key: string, value: string) { this.text = value; },
  });
  const splits = Array.from({ length: SPLITS }, (_, i) => (i + 1) * 19);

  it('keeps only better times and survives a reload', () => {
    const store = memory();
    const saves = new Saves(store);
    expect(saves.finish(190, splits, () => 'a')).toBe(true);
    expect(saves.finish(195, splits, () => 'b')).toBe(false);
    saves.settings.volume = 0.3;
    saves.write();
    const again = new Saves(store);
    expect(again.best).toEqual({ time: 190, splits, ghost: 'a' });
    expect(again.settings.volume).toBe(0.3);
  });

  it('survives damaged, foreign and missing storage', () => {
    for (const text of ['{', '[]', '5', '{"settings":{"volume":"loud","fieldOfView":9999,"quality":"ultra"},"best":{"time":"x"},"hints":7}']) {
      const saves = new Saves(memory(text));
      expect(saves.best).toBeNull();
      expect(saves.settings.volume).toBe(config.sound.volume);
      expect(saves.settings.fieldOfView).toBeLessThanOrEqual(110);
      expect(saves.settings.quality).toBeNull();
    }
    const throwing: Store = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };
    const saves = new Saves(throwing);
    expect(() => saves.finish(1, splits, () => '')).not.toThrow();
  });
});
