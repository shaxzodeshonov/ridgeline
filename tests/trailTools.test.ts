import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createBikeState } from '../src/bike/physics.ts';
import { createControls } from '../src/core/input.ts';
import { trailShape, type Design } from '../src/debug/trailDesign.ts';
import { Hints } from '../src/game/hints.ts';
import { credits } from '../src/ui/credits.ts';
import { Lightning } from '../src/weather/lightning.ts';
import { layout, trailJumps } from '../src/world/trail.ts';

const real = (): Design => ({ layout: layout.map(([l, t]) => [l, t]), jumps: trailJumps.map((j) => ({ ...j })) });

describe('trail editor', () => {
  it('finds nothing wrong with the real trail', () => {
    expect(trailShape(real()).problems).toEqual([]);
  });
  it('names each kind of mistake', () => {
    const short = real();
    short.layout[0]![0] -= 10;
    expect(trailShape(short).problems.join()).toContain('2490 m');
    const tight = real();
    tight.layout[4] = [55, 300];
    expect(trailShape(tight).problems.join()).toMatch(/tightest bend/);
    const bent = real();
    bent.jumps[0]!.s = 75;
    expect(trailShape(bent).problems.join()).toMatch(/jump at 75 m/);
  });
});

describe('first-run hints', () => {
  it('shows each control until it has been used, then stops', () => {
    const hints = new Hints(false);
    const state = createBikeState();
    const c = createControls();
    const show = (seconds: number): string | null => hints.update(state, c, false, 0, 'keys', seconds);
    expect(show(0.1)).toMatch(/W/);
    state.speed = 8;
    expect(show(0.1)).toMatch(/A and D/);
    c.steer = 1;
    expect(show(1)).toMatch(/brake/);
    c.frontBrake = 1;
    expect(show(1)).toMatch(/lean/);
    c.lean = -1;
    expect(show(1)).toBeNull();
    expect(hints.finished).toBe(true);
    expect(hints.update(state, c, false, 0.5, 'keys', 0.1)).toMatch(/wipe/);
    expect(hints.update(state, c, true, 0, 'pad', 0.1)).toMatch(/^Y/);
    expect(hints.update(state, c, true, 0, 'touch', 0.1)).toMatch(/Checkpoint/);
  });
});

describe('lightning', () => {
  it('only strikes in a storm, and every flash fades', () => {
    const calm = new Lightning();
    let calmStrikes = 0;
    for (let i = 0; i < 3600; i++) { calm.update(0, 1 / 60); if (calm.struck) calmStrikes++; }
    expect(calmStrikes).toBe(0);
    const storm = new Lightning();
    let strikes = 0;
    for (let i = 0; i < 3600; i++) { storm.update(1, 1 / 60); if (storm.struck) strikes++; }
    expect(strikes).toBeGreaterThan(4);
    expect(strikes).toBeLessThan(16);
    for (let i = 0; i < 180; i++) storm.update(0, 1 / 60);
    expect(storm.brightness).toBe(0);
  });
});

describe('credits', () => {
  it('match ASSETS.md', () => {
    const text = readFileSync('ASSETS.md', 'utf8');
    for (const c of credits) expect(text).toContain(`${c.what} | ${c.who} | ${c.license}`);
    const table = text.slice(text.indexOf('## Credits screen')).split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| What'));
    expect(table).toHaveLength(credits.length);
  });
});
