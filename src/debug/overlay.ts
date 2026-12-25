import type { BikeSim } from '../bike/physics.ts';
import type { Input } from '../core/input.ts';
import type { FixedLoop } from '../core/loop.ts';
import type { RollingStats } from '../core/stats.ts';

const UPDATE_MS = 100;
/** Frame statistics sort thousands of numbers, so they refresh less often. */
const STATS_EVERY = 5;

export interface OverlaySources {
  loop: FixedLoop;
  input: Input;
  sim: BikeSim;
  checkpointNames: readonly string[];
  frameMs: RollingStats;
  physicsMs: RollingStats;
  gpuName: string;
}

/** Live numbers in the corner. Text changes 10 times a second, not every frame. */
export class Overlay {
  readonly element = document.createElement('pre');
  private readonly sources: OverlaySources;
  private lastTime = 0;
  private statsTime = 0;
  private lastSteps = 0;
  private updates = 0;
  private header = '';
  private lastAir = 0;
  private flight = 0;
  private hardest = 0;

  constructor(sources: OverlaySources) {
    this.sources = sources;
    this.element.className = 'overlay';
    document.body.append(this.element);
  }

  /** Call every frame: short events such as landings would be missed otherwise. */
  update(now: number): void {
    const { sim } = this.sources;
    const s = sim.current;
    if (s.airTime > 0.1) this.flight = s.airTime;
    else if (this.flight > 0 && s.airTime === 0) {
      this.lastAir = this.flight;
      this.hardest = s.impact;
      this.flight = 0;
    }
    if (now - this.lastTime < UPDATE_MS) return;
    this.lastTime = now;
    if (this.updates++ % STATS_EVERY === 0) this.updateHeader(now);

    const c = this.sources.input.controls;
    this.element.textContent = [
      this.header,
      ``,
      `speed       ${pad(s.speed, 1)} m/s  ${pad(s.speed * 3.6, 0)} km/h`,
      `rpm         ${pad(s.rpm, 0)}  gear ${s.gear}`,
      `lean        ${pad(degrees(s.lean), 0)}°   pitch ${pad(degrees(s.pitch), 0)}°`,
      `slide angle ${pad(degrees(s.slideAngle), 0)}°   handlebar ${pad(degrees(s.handlebar), 0)}°`,
      `surface     ${sim.surfaceName}`,
      `             front    rear`,
      `wheel load  ${pad(s.frontLoad, 0)} N ${pad(s.rearLoad, 0)} N`,
      `slip        ${pad(s.frontSlip, 2)}  ${pad(s.rearSlip, 2)}   (over 1 = sliding)`,
      `suspension  ${pad(s.frontCompression * 100, 0)} cm ${pad(s.rearCompression * 100, 0)} cm`,
      `air         ${s.airTime.toFixed(1)} s, last jump ${this.lastAir.toFixed(1)} s, landed at ${this.hardest.toFixed(1)} m/s`,
      `crashes     ${sim.crashes}${sim.crashReason ? ` (last: ${sim.crashReason})` : ''}`,
      `checkpoint  ${sim.checkpoint + 1} ${this.sources.checkpointNames[sim.checkpoint] ?? ''}`,
      ``,
      `throttle   ${bar(c.throttle)}`,
      `front brake${bar(c.frontBrake)}`,
      `rear brake ${bar(c.rearBrake)}`,
      `steer      ${centreBar(c.steer)}`,
      `rider lean ${centreBar(c.lean)}`,
    ].join('\n');
  }

  private updateHeader(now: number): void {
    const { loop, input, frameMs, physicsMs, gpuName } = this.sources;
    const hz = ((loop.stepCount - this.lastSteps) / Math.max(1, now - this.statsTime)) * 1000;
    this.statsTime = now;
    this.lastSteps = loop.stepCount;
    const typical = frameMs.percentile(0.5);
    this.header = [
      gpuName,
      `${typical > 0 ? (1000 / typical).toFixed(0) : '-'} fps, slowest 1% ${frameMs.percentile(0.99).toFixed(1)} ms`,
      `physics ${hz.toFixed(0)} Hz, ${physicsMs.percentile(0.95).toFixed(2)} ms, dropped ${loop.droppedSeconds.toFixed(2)} s`,
      `gamepad ${input.padConnected ? 'connected' : 'none'}`,
    ].join('\n');
  }
}

const degrees = (radians: number): number => (radians * 180) / Math.PI;

/** Fixed width, so the columns do not jump about. */
function pad(value: number, decimals: number): string {
  const text = value.toFixed(decimals);
  return (Number(text) === 0 ? text.replace('-', '') : text).padStart(6);
}

function bar(value: number): string {
  const filled = Math.round(value * 10);
  return ' [' + '#'.repeat(filled) + '.'.repeat(10 - filled) + ']';
}

function centreBar(value: number): string {
  const slot = Math.round((value + 1) * 5);
  return ' [' + '.'.repeat(slot) + '|' + '.'.repeat(10 - slot) + ']';
}
