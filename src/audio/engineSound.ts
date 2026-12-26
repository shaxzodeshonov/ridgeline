import { config } from '../core/config.ts';
import { clamp } from '../core/vec.ts';
import { Glide, Loop, luck, type Mixer } from './mixer.ts';

export interface EngineLoopFile { file: string; rpm: number }
export interface EngineLoops { on: EngineLoopFile[]; off: EngineLoopFile[] }

const MIN_RATE = 0.8;
const MAX_RATE = 1.25;

/**
 * Volume of loop `index` at this rpm: the two nearest loops share it with equal power.
 * Pure, so tests can check it.
 */
export function loopShare(rpms: readonly number[], index: number, rpm: number): number {
  const mine = rpms[index]!;
  const below = rpms[index - 1];
  const above = rpms[index + 1];
  // Even musical steps, so the crossfade sits in the middle for the ear.
  const place = (from: number, to: number): number => clamp(Math.log(rpm / from) / Math.log(to / from), 0, 1);
  if (rpm < mine) return below === undefined ? 1 : Math.sin((place(below, mine) * Math.PI) / 2);
  return above === undefined ? 1 : Math.cos((place(mine, above) * Math.PI) / 2);
}

export const loopRate = (loopRpm: number, rpm: number): number => clamp(rpm / loopRpm, MIN_RATE, MAX_RATE);

export interface EngineInput {
  rpm: number;
  /** 0 = throttle closed, 1 = fully open. */
  load: number;
  gear: number;
  limiting: boolean;
  running: boolean;
}

/** Recorded-style loops at several rpm, in a throttle-on and a throttle-off set. */
export class EngineSound {
  private readonly mixer: Mixer;
  private readonly sets: { rpms: number[]; loops: Loop[] }[];
  private readonly stutter: Glide;
  private readonly helmet: BiquadFilterNode;
  private readonly tone: Glide;
  private load = 0;
  private lastGear = 1;
  private lastLoad = 0;
  private popSeconds = 0;
  private cutSeconds = 0;
  private limitSeconds = 0;
  private time = 0;
  private running = false;

  constructor(mixer: Mixer, files: EngineLoops) {
    this.mixer = mixer;
    const { context } = mixer;
    // The loops go through their own small chain: rev limiter stutter, then the helmet.
    const stutter = new GainNode(context, { gain: 1 });
    this.helmet = new BiquadFilterNode(context, { type: 'lowpass', frequency: 5000, Q: 0.5 });
    const boost = new BiquadFilterNode(context, { type: 'lowshelf', frequency: 160, gain: 4 });
    stutter.connect(this.helmet).connect(boost).connect(mixer.input('engine'));
    this.stutter = new Glide(stutter.gain, context, 0.006);
    this.tone = new Glide(this.helmet.frequency, context, 0.05);
    const through = { context, buffer: (name: string) => mixer.buffer(name), input: () => stutter } as unknown as Mixer;
    this.sets = [files.on, files.off].map((set) => ({
      rpms: set.map((f) => f.rpm),
      loops: set.map((f) => new Loop(through, f.file, 'engine', 0.015)),
    }));
  }

  update(engine: EngineInput, dt: number): void {
    const { mixer } = this;
    this.time += dt;
    if (engine.running !== this.running) {
      this.running = engine.running;
      mixer.play(engine.running ? 'start' : 'stop', 'engine', 0.7);
    }
    this.load += (engine.load - this.load) * (1 - Math.exp(-dt / 0.06));

    if (engine.gear !== this.lastGear) {
      this.lastGear = engine.gear;
      this.cutSeconds = config.engine.shiftCutMs / 1000;
      mixer.playAny('shift', 3, 'engine', 0.35);
    }
    this.cutSeconds -= dt;
    if (engine.limiting) this.limitSeconds = 0.12;
    this.limitSeconds -= dt;
    let gate = this.cutSeconds > 0 ? 0.45 : 1;
    if (this.limitSeconds > 0) gate *= Math.sin(this.time * 2 * Math.PI * 19) > -0.1 ? 1 : 0.2;
    if (!engine.running) gate = 0;
    this.stutter.to(gate);

    // Letting go of the throttle at high rpm: fuel burns in the pipe.
    if (engine.load < 0.08 && this.lastLoad >= 0.08 && engine.rpm > 5000) this.popSeconds = 0.9;
    this.lastLoad = engine.load;
    if (engine.load > 0.15 || engine.rpm < 3500) this.popSeconds = 0;
    if (this.popSeconds > 0) {
      this.popSeconds -= dt;
      if (luck.next() < dt * config.sound.popsPerSecond) {
        mixer.playAny('pop', 6, 'engine', config.sound.pops * (0.4 + 0.6 * luck.next()), 0.18);
      }
    }

    this.tone.to(config.sound.helmetHz * (0.7 + 0.3 * this.load));
    const { sets, load } = this;
    for (let s = 0; s < 2; s++) {
      const { rpms, loops } = sets[s]!;
      const share = s === 0 ? Math.sin((load * Math.PI) / 2) : 0.8 * Math.cos((load * Math.PI) / 2);
      // Working harder is also louder.
      const volume = share * (0.42 + 0.72 * clamp(engine.rpm / config.engine.limitRpm, 0, 1));
      for (let i = 0; i < loops.length; i++) {
        loops[i]!.gain.to(volume * loopShare(rpms, i, engine.rpm));
        loops[i]!.rate.to(loopRate(rpms[i]!, engine.rpm));
      }
    }
  }
}
