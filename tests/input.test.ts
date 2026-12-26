import { beforeEach, describe, expect, it } from 'vitest';
import { config, PHYSICS_DT } from '../src/core/config.ts';
import { applyDeadzone, Input, type PadLike } from '../src/core/input.ts';

const button = (value = 0) => ({ pressed: value > 0.5, value });

function pad(options: { axes?: number[]; buttons?: Record<number, number>; mapping?: string } = {}): PadLike {
  return {
    connected: true,
    mapping: options.mapping ?? 'standard',
    axes: options.axes ?? [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => button(options.buttons?.[i])),
  };
}

let input: Input;
beforeEach(() => { input = new Input(); });

const run = (seconds: number): void => {
  for (let i = 0; i < Math.round(seconds / PHYSICS_DT); i++) input.step(PHYSICS_DT);
};

describe('keyboard', () => {
  it('ramps steering to full lock in the configured time, gently at first', () => {
    input.keyDown('KeyD');
    const ramp = config.input.steerRampMs / 1000;
    run(ramp / 2);
    expect(input.controls.steer).toBeCloseTo(0.5 ** config.input.steerCurve, 1);
    run(ramp / 2 + PHYSICS_DT);
    expect(input.controls.steer).toBe(1);
    input.keyUp('KeyD');
    run(ramp + PHYSICS_DT);
    expect(input.controls.steer).toBe(0);
  });

  it('a quick tap turns the bars only a little', () => {
    input.keyDown('KeyD');
    run(0.1);
    expect(input.controls.steer).toBeGreaterThan(0.03);
    expect(input.controls.steer).toBeLessThan(0.2);
    input.keyUp('KeyD');
    run(0.1);
    expect(input.controls.steer).toBe(0);
  });

  it('changing sides goes through the middle quickly', () => {
    input.keyDown('KeyA');
    run(1);
    input.keyUp('KeyA');
    input.keyDown('KeyD');
    run(config.input.steerReturnMs / 1000 + 0.05);
    expect(input.controls.steer).toBeGreaterThan(0);
  });

  it('steers left with A, and centres when A and D are both held', () => {
    input.keyDown('KeyA');
    run(0.5);
    expect(input.controls.steer).toBe(-1);
    input.keyDown('KeyD');
    run(0.5);
    expect(input.controls.steer).toBe(0);
  });

  it('maps throttle, both brakes and lean', () => {
    for (const key of ['KeyW', 'KeyS', 'Space', 'ArrowUp']) expect(input.keyDown(key)).toBe(true);
    const c = input.step(PHYSICS_DT);
    expect([c.throttle, c.frontBrake, c.rearBrake, c.lean]).toEqual([1, 1, 1, 1]);
  });

  it('reports a press for one step only, even with key repeat', () => {
    input.keyDown('KeyR');
    input.keyDown('KeyR');
    expect(input.step(PHYSICS_DT).restart).toBe(true);
    input.keyDown('KeyR');
    expect(input.step(PHYSICS_DT).restart).toBe(false);
  });

  it('does not lose a tap that ends before the next step', () => {
    input.keyDown('KeyF');
    input.keyUp('KeyF');
    expect(input.step(PHYSICS_DT).wipe).toBe(true);
  });

  it('releases held keys when focus is lost, and leaves other keys to the browser', () => {
    input.keyDown('KeyW');
    input.releaseAll();
    expect(input.step(PHYSICS_DT).throttle).toBe(0);
    expect(input.keyDown('F5')).toBe(false);
    expect(input.keyDown('constructor')).toBe(false);
  });
});

describe('gamepad', () => {
  it('reads triggers and stick, with stick up as lean forward', () => {
    input.pollGamepads([null, pad({ axes: [1, -1], buttons: { 7: 1, 6: 0.5, 0: 1 } })]);
    const c = input.step(PHYSICS_DT);
    expect(c.throttle).toBe(1);
    expect(c.frontBrake).toBeCloseTo(0.48, 1);
    expect(c.rearBrake).toBe(1);
    expect(c.steer).toBe(1);
    expect(c.lean).toBe(1);
  });

  it('ignores stick drift and unknown layouts', () => {
    input.pollGamepads([pad({ axes: [0.08, -0.08] })]);
    expect(input.step(PHYSICS_DT).steer).toBe(0);
    input.pollGamepads([pad({ mapping: '', axes: [1, 1] })]);
    expect(input.padConnected).toBe(false);
  });

  it('has no jump at the edge of the dead zone', () => {
    expect(applyDeadzone(0.121, 0.12)).toBeLessThan(0.01);
    expect(applyDeadzone(-1, 0.12)).toBe(-1);
  });

  it('short Y goes to the checkpoint, held Y restarts once', () => {
    const held = [pad({ buttons: { 3: 1 } })];
    const none = [pad()];
    input.pollGamepads(held);
    run(0.1);
    input.pollGamepads(none);
    let c = input.step(PHYSICS_DT);
    expect([c.checkpoint, c.restart]).toEqual([true, false]);

    let restarts = 0;
    let checkpoints = 0;
    input.pollGamepads(held);
    for (let i = 0; i < 240; i++) {
      c = input.step(PHYSICS_DT);
      if (c.restart) restarts++;
    }
    input.pollGamepads(none);
    if (input.step(PHYSICS_DT).checkpoint) checkpoints++;
    expect([restarts, checkpoints]).toEqual([1, 0]);
  });

  it('lets go of everything when unplugged', () => {
    input.pollGamepads([pad({ axes: [1, 0], buttons: { 7: 1, 3: 1 } })]);
    input.pollGamepads([null]);
    const c = input.step(PHYSICS_DT);
    expect([c.throttle, c.steer, c.checkpoint]).toEqual([0, 0, false]);
  });
});

describe('on-screen controls', () => {
  it('steers gently near the centre and never leans by accident', () => {
    const input = new Input();
    input.touchStick(0.5, 0.3);
    const c = input.step(1 / 120);
    expect(c.steer).toBeGreaterThan(0.1);
    expect(c.steer).toBeLessThan(0.45);
    expect(c.lean).toBe(0);
    input.touchStick(-1, -1);
    input.step(1 / 120);
    expect(c.steer).toBeCloseTo(-1);
    expect(c.lean).toBeCloseTo(-1);
  });
  it('maps the pedals, and lets go of everything when a menu opens', () => {
    const input = new Input();
    input.touchPedals(true, true, false);
    input.press('wipe');
    const c = input.step(1 / 120);
    expect([c.throttle, c.rearBrake, c.wipe]).toEqual([1, 1, true]);
    expect(c.frontBrake).toBeGreaterThan(0.4);
    input.touchPedals(false, false, true);
    input.step(1 / 120);
    expect([c.throttle, c.frontBrake, c.rearBrake, c.wipe]).toEqual([0, 0, 1, false]);
    input.clear();
    expect(input.step(1 / 120).rearBrake).toBe(0);
  });
});
