import type { Input } from '../core/input.ts';
import type { FixedLoop } from '../core/loop.ts';
import type { RollingStats } from '../core/stats.ts';
import type { CubeSim } from './cube.ts';

const UPDATE_MS = 200;

export interface OverlaySources {
  loop: FixedLoop;
  input: Input;
  cube: CubeSim;
  frameMs: RollingStats;
  physicsMs: RollingStats;
  gpuName: string;
}

/** Live numbers in the corner. Text changes 5 times a second, not every frame. */
export class Overlay {
  readonly element = document.createElement('pre');
  private readonly sources: OverlaySources;
  private lastTime = 0;
  private lastSteps = 0;

  constructor(sources: OverlaySources) {
    this.sources = sources;
    this.element.className = 'overlay';
    document.body.append(this.element);
  }

  update(now: number): void {
    const elapsed = now - this.lastTime;
    if (elapsed < UPDATE_MS) return;
    const { loop, input, cube, frameMs, physicsMs, gpuName } = this.sources;
    const hz = ((loop.stepCount - this.lastSteps) / elapsed) * 1000;
    this.lastTime = now;
    this.lastSteps = loop.stepCount;

    const c = input.controls;
    const typical = frameMs.percentile(0.5);
    this.element.textContent = [
      `graphics   ${gpuName}`,
      `frames     ${typical > 0 ? (1000 / typical).toFixed(0) : '-'} fps, slowest 1% ${frameMs.percentile(0.99).toFixed(1)} ms`,
      `physics    ${hz.toFixed(0)} Hz, ${physicsMs.percentile(0.95).toFixed(2)} ms, dropped ${loop.droppedSeconds.toFixed(2)} s`,
      `cube       ${cube.current.speed.toFixed(1)} m/s${cube.auto ? ' (driving itself)' : ''}`,
      ``,
      `throttle   ${bar(c.throttle)}`,
      `front brake${bar(c.frontBrake)}`,
      `rear brake ${bar(c.rearBrake)}`,
      `steer      ${centreBar(c.steer)}`,
      `lean       ${centreBar(c.lean)}`,
      `gamepad     ${input.padConnected ? 'connected' : 'none'}`,
    ].join('\n');
  }
}

function bar(value: number): string {
  const filled = Math.round(value * 10);
  return ' [' + '#'.repeat(filled) + '.'.repeat(10 - filled) + ']';
}

function centreBar(value: number): string {
  const slot = Math.round((value + 1) * 5);
  return ' [' + '.'.repeat(slot) + '|' + '.'.repeat(10 - slot) + ']';
}
