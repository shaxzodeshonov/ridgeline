import { describe, expect, it } from 'vitest';
import { MAX_STEPS_PER_FRAME, PHYSICS_DT } from '../src/core/config.ts';
import { FixedLoop } from '../src/core/loop.ts';
import { Rng } from '../src/core/rng.ts';

describe('FixedLoop', () => {
  it.each([30, 60, 75, 120, 144, 240])('runs 120 steps per second at %i fps', (fps) => {
    const loop = new FixedLoop(() => {});
    for (let i = 0; i < fps * 60; i++) loop.advance(1 / fps);
    expect(Math.abs(loop.stepCount - 120 * 60)).toBeLessThanOrEqual(1);
    expect(loop.droppedSeconds).toBe(0);
  });

  it('gives exactly 2 steps in every 60 fps frame', () => {
    const loop = new FixedLoop(() => {});
    for (let i = 0; i < 36000; i++) expect(loop.advance(1 / 60)).toBe(2);
  });

  it('keeps the rate with uneven frame times', () => {
    const loop = new FixedLoop(() => {});
    const rng = new Rng(3);
    let total = 0;
    while (total < 60) {
      const frame = rng.range(0.002, 0.035);
      loop.advance(frame);
      total += frame;
    }
    expect(Math.abs(loop.stepCount - total * 120)).toBeLessThanOrEqual(1);
  });

  it('always passes the same step length', () => {
    const lengths = new Set<number>();
    const loop = new FixedLoop((dt) => lengths.add(dt));
    for (const frame of [0.001, 0.016, 0.033, 0.2]) loop.advance(frame);
    expect([...lengths]).toEqual([PHYSICS_DT]);
  });

  it('caps catch-up after a long pause, then carries on normally', () => {
    const loop = new FixedLoop(() => {});
    expect(loop.advance(10)).toBe(MAX_STEPS_PER_FRAME);
    expect(loop.droppedSeconds).toBeCloseTo(10 - MAX_STEPS_PER_FRAME * PHYSICS_DT, 1);
    expect(loop.advance(1 / 60)).toBeLessThanOrEqual(3);
  });

  it('ignores negative and invalid frame times', () => {
    const loop = new FixedLoop(() => {});
    expect(loop.advance(-1)).toBe(0);
    expect(loop.advance(NaN)).toBe(0);
    expect(loop.advance(1 / 60)).toBe(2);
  });

  it('keeps alpha between 0 and 1', () => {
    const loop = new FixedLoop(() => {});
    const rng = new Rng(9);
    for (let i = 0; i < 10000; i++) {
      loop.advance(rng.range(0, 0.06));
      expect(loop.alpha).toBeGreaterThanOrEqual(0);
      expect(loop.alpha).toBeLessThanOrEqual(1);
    }
  });
});
