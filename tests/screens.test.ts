import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createControls } from '../src/core/input.ts';
import { Hints, type HintState } from '../src/ui/hints.ts';
import { DynamicResolution, pickQuality } from '../src/view/quality.ts';

const DT = 1 / 120;

describe('hints', () => {
  const state = (): HintState => ({ s: 0, speed: 0, crashes: 0, dirt: 0, riding: true });
  const run = (hints: Hints, seconds: number, now: HintState, press: Partial<ReturnType<typeof createControls>> = {}): void => {
    for (let i = 0; i < seconds / DT; i++) hints.step({ ...createControls(), ...press }, now, DT);
  };

  it('shows the throttle first and drops it once it is used', () => {
    const hints = new Hints([]);
    run(hints, 20, state());
    expect(hints.current).toBe('throttle');
    run(hints, 0.6, state(), { throttle: 1 });
    run(hints, 0.1, state());
    expect(hints.current).toBeNull();
  });

  it('never shows a hint again after it has been learned', () => {
    let saved: string[] = [];
    const hints = new Hints(['throttle', 'steer', 'brake']);
    hints.onDone = (all) => { saved = all; };
    run(hints, 0.1, { ...state(), dirt: 0.5 });
    expect(hints.current).toBe('wipe');
    run(hints, DT, { ...state(), dirt: 0.5 }, { wipe: true });
    expect(saved).toContain('wipe');
    const later = new Hints(saved);
    run(later, 0.1, { ...state(), dirt: 0.9 });
    expect(later.current).toBeNull();
  });
});

describe('quality', () => {
  it('picks by speed, also on a 60 Hz screen', () => {
    expect([7, 16.7, 22, 45].map(pickQuality)).toEqual(['high', 'high', 'medium', 'low']);
  });

  /** Runs a pretend graphics chip and gives back the scale it settles on. */
  const settle = (msAt: (scale: number) => number, seconds = 60): DynamicResolution => {
    const r = new DynamicResolution();
    for (let t = 0; t < seconds * 1000;) {
      const ms = msAt(r.scale);
      r.frame(ms);
      t += ms;
    }
    return r;
  };

  it('stays sharp on a fast computer', () => expect(settle(() => 7).scale).toBe(1));
  it('draws fewer pixels until the game is smooth', () => {
    const { scale } = settle((s) => 22 * s * s);
    expect(22 * scale * scale).toBeLessThan(18.3);
    expect(scale).toBeGreaterThan(0.7);
  });
  it('gives up when fewer pixels do not help', () => expect(settle(() => 25).scale).toBe(1));
  it('stays at the lowest size when that helps but is not enough', () => expect(settle((s) => 50 * s * s + 5).scale).toBe(0.6));
});

describe('credits', () => {
  it('ASSETS.md has a row for every shipped file', () => {
    const list = readFileSync('ASSETS.md', 'utf8');
    const files = readdirSync('public/assets', { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && !f.name.startsWith('.')).map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/'));
    const rows = [...list.matchAll(/^\| `([^`]+)`/gm)].map(([, path]) => new RegExp(`^${path!.replaceAll('.', '\\.').replaceAll('*', '[^/]*')}$`));
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) expect(rows.some((row) => row.test(file)), file).toBe(true);
  });
});
