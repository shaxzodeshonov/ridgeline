import { describe, expect, it } from 'vitest';
import { config } from '../src/core/config.ts';
import { GhostRecorder, ghostAt, packGhost, unpackGhost } from '../src/game/ghost.ts';
import { clock, difference, Run } from '../src/game/run.ts';
import { DEFAULT_SETTINGS, Saves, type Store } from '../src/game/saves.ts';
import { pickPreset, ResolutionControl } from '../src/view/resolution.ts';
import { VisorModel } from '../src/weather/visorModel.ts';

const DT = 1 / 120;
const memory = (): Store & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
};

describe('run clock', () => {
  it('counts down, takes splits and finishes', () => {
    const run = new Run(9);
    run.restart(true);
    let steps = 0;
    while (run.phase === 'countdown') { run.step(0, 0, 2500, DT); steps++; }
    expect(steps * DT).toBeCloseTo(3, 1);
    for (let s = 0; run.phase === 'riding'; s += 0.1) run.step(Math.min(9, Math.floor(s / 250)), s, 2500, DT);
    expect(run.splits).toHaveLength(10);
    expect(run.finishedNow).toBe(true);
    expect(run.splits[0]).toBeCloseTo(2500 * DT, 1);
    expect(run.splits[9]).toBe(run.time);
    const time = run.time;
    run.step(9, 2600, 2500, DT);
    expect(run.time).toBe(time);
  });

  it('does not finish without the checkpoints', () => {
    const run = new Run(9);
    run.restart(false);
    for (let i = 0; i < 1000; i++) run.step(3, 2600, 2500, DT);
    expect(run.phase).toBe('riding');
  });

  it('restarts in under a second', () => {
    expect(config.run.restartSeconds).toBeLessThan(1);
  });

  it('writes times without ever showing 60 seconds', () => {
    expect(clock(187.42)).toBe('3:07.42');
    expect(clock(59.999)).toBe('1:00.00');
    expect(difference(1.2)).toBe('+1.20');
    expect(difference(-0.351)).toBe('-0.35');
    expect(difference(-0.001)).toBe('+0.00');
  });
});

describe('ghost', () => {
  it('survives packing and follows the ride', () => {
    const recorder = new GhostRecorder();
    for (let i = 0; i < 120 * 200; i++) recorder.step({ x: i * 0.1, y: 160 - i * 0.01, z: -i * 0.05, heading: Math.sin(i / 900), lean: 0.2 }, DT);
    const text = packGhost(recorder.data);
    expect(text.length).toBeLessThan(100_000);
    const data = unpackGhost(text)!;
    expect(data).toEqual(recorder.data);
    const pose = { x: 0, y: 0, z: 0, heading: 0, lean: 0 };
    expect(ghostAt(data, 100, pose)).toBe(true);
    expect(pose.x).toBeCloseTo(1200, 0);
    expect(pose.lean).toBeCloseTo(0.2, 3);
    expect(ghostAt(data, 300, pose)).toBe(false);
  });

  it('rejects broken text', () => {
    expect(unpackGhost('')).toBeNull();
    expect(unpackGhost('1,2,3')).toBeNull();
    expect(unpackGhost('1,2,!,4,5')).toBeNull();
  });
});

describe('saves', () => {
  it('leaves wiping to the player, also for someone who saved the old automatic wipe', () => {
    const store = memory();
    store.data.set('ridgeline-settings', '{"autoWipe":true}');
    expect(new Saves(store).settings().wipeForMe).toBe(false);
    new Saves(store).saveSettings({ ...DEFAULT_SETTINGS, wipeForMe: true });
    expect(new Saves(store).settings().wipeForMe).toBe(true);
  });

  it('keeps settings and the best run', () => {
    const store = memory();
    new Saves(store).saveSettings({ ...DEFAULT_SETTINGS, volume: 0.3, quality: 'low' });
    new Saves(store).saveBest({ time: 190.5, splits: [20, 40], ghost: '1,2,3,4,5' });
    expect(new Saves(store).settings()).toMatchObject({ volume: 0.3, quality: 'low' });
    expect(new Saves(store).best()).toEqual({ time: 190.5, splits: [20, 40], ghost: '1,2,3,4,5' });
  });

  it('ignores nonsense and works without storage', () => {
    const store = memory();
    store.data.set('ridgeline-settings', '{"volume":99,"quality":"ultra","ghost":"yes"}');
    store.data.set('ridgeline-best-1', '{"time":-4}');
    expect(new Saves(store).settings()).toEqual(DEFAULT_SETTINGS);
    expect(new Saves(store).best()).toBeNull();
    expect(new Saves(null).settings()).toEqual(DEFAULT_SETTINGS);
    const full: Store = { getItem: () => null, setItem: () => { throw new Error('full'); } };
    expect(() => new Saves(full).saveBest({ time: 1, splits: [], ghost: null })).not.toThrow();
  });
});

describe('visor', () => {
  it('mud hides the view until it is wiped', () => {
    const visor = new VisorModel();
    for (let i = 0; i < 600; i++) visor.step(1, 0, 10, false, 1 / 60);
    const dirty = visor.mud;
    expect(dirty).toBeGreaterThan(0.08);
    for (let i = 0; i < 300; i++) visor.step(0, 0, 10, false, 1 / 60);
    expect(visor.mud).toBeCloseTo(dirty, 5);
    visor.step(0, 0, 10, true, 0);
    for (let i = 0; i < 60; i++) visor.step(0, 0, 10, false, 1 / 60);
    expect(visor.mud).toBe(0);
  });

  it('counts down to a wipe once there is mud, and starts over when it is clean', () => {
    const visor = new VisorModel();
    const full = config.weather.autoWipeSeconds;
    for (let i = 0; i < 600; i++) visor.step(0, 1, 10, false, 1 / 60);
    expect(visor.wipeIn).toBe(full);
    for (let i = 0; i < 60; i++) visor.step(1, 0, 10, false, 1 / 60);
    expect(visor.wipeIn).toBeLessThan(full);
    for (let i = 0; i < full * 60; i++) visor.step(0, 0, 10, false, 1 / 60);
    expect(visor.wipeIn).toBe(0);
    visor.step(0, 0, 10, true, 0);
    for (let i = 0; i < 60; i++) visor.step(0, 0, 10, false, 1 / 60);
    expect(visor.wipeIn).toBe(full);
  });

  it('rain dries by itself', () => {
    const visor = new VisorModel();
    for (let i = 0; i < 120; i++) visor.step(0, 1, 5, false, 1 / 60);
    expect(visor.spots.some((s) => s.on)).toBe(true);
    expect(visor.mud).toBe(0);
    for (let i = 0; i < 300; i++) visor.step(0, 0, 5, false, 1 / 60);
    expect(visor.spots.some((s) => s.on)).toBe(false);
  });
});

describe('picture quality', () => {
  it('lowers the resolution when slow, never below 60%, and comes back', () => {
    const control = new ResolutionControl();
    for (let i = 0; i < 2000; i++) control.frame(30);
    expect(control.scale).toBe(ResolutionControl.MIN);
    for (let i = 0; i < 10_000; i++) control.frame(16.6);
    expect(control.scale).toBe(1);
  });

  it('picks a preset', () => {
    expect(pickPreset(16.6, 3)).toBe('high');
    expect(pickPreset(16.6, 10)).toBe('medium');
    expect(pickPreset(33, 25)).toBe('low');
    expect(pickPreset(16.6, null)).toBe('medium');
    expect(pickPreset(30, null)).toBe('low');
  });
});
