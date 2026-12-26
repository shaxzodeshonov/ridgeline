import { config } from '../core/config.ts';
import { Rng } from '../core/rng.ts';
import { clamp } from '../core/vec.ts';

/** Picks between sound variations. */
export const luck = new Rng(1);

export const GROUPS = ['engine', 'tyres', 'rider', 'weather', 'ui'] as const;
export type Group = (typeof GROUPS)[number];

const FOLDER = `${import.meta.env.BASE_URL}assets/audio/`;

/** A sound value that glides to its target. Skips tiny changes, so calling it every frame is cheap. */
export class Glide {
  private last = NaN;
  private readonly param: AudioParam;
  private readonly context: BaseAudioContext;
  private readonly seconds: number;

  constructor(param: AudioParam, context: BaseAudioContext, seconds = 0.03) {
    this.param = param;
    this.context = context;
    this.seconds = seconds;
  }

  to(value: number): void {
    if (Math.abs(value - this.last) <= Math.abs(this.last) * 0.004 + 1e-4) return;
    this.last = value;
    this.param.setTargetAtTime(value, this.context.currentTime, this.seconds);
  }
}

/** A looping sound that is always running and only changes volume and speed. */
export class Loop {
  readonly gain: Glide;
  readonly rate: Glide;

  constructor(mixer: Mixer, name: string, group: Group, seconds = 0.05) {
    const { context } = mixer;
    const source = new AudioBufferSourceNode(context, { buffer: mixer.buffer(name), loop: true });
    const volume = new GainNode(context, { gain: 0 });
    source.connect(volume).connect(mixer.input(group));
    // Started at a random place, so two loops never beat together.
    source.start(0, luck.next() * (source.buffer?.duration ?? 0));
    this.gain = new Glide(volume.gain, context, seconds);
    this.rate = new Glide(source.playbackRate, context, 0.02);
  }
}

/** Groups of sounds, a crash muffler, and a limiter so nothing ever distorts. */
export class Mixer {
  readonly context: AudioContext;
  readonly meter: AnalyserNode;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly inputs = {} as Record<Group, GainNode>;
  private readonly volumes = {} as Record<Group, Glide>;
  private readonly muffler: BiquadFilterNode;
  private readonly muffle: Glide;
  private readonly master: Glide;
  private readonly lastVariant = new Map<string, number>();
  /** Groups to hear alone, for the audio test page. Empty = all. */
  readonly solo = new Set<Group>();

  constructor() {
    const context = new AudioContext({ latencyHint: 'interactive' });
    this.context = context;
    const master = new GainNode(context, { gain: 0 });
    this.muffler = new BiquadFilterNode(context, { type: 'lowpass', frequency: 20000 });
    const limiter = new DynamicsCompressorNode(context, { threshold: -8, knee: 4, ratio: 16, attack: 0.002, release: 0.12 });
    this.meter = new AnalyserNode(context, { fftSize: 4096, smoothingTimeConstant: 0 });
    this.muffler.connect(master).connect(limiter).connect(this.meter).connect(context.destination);
    for (const group of GROUPS) {
      const input = new GainNode(context, { gain: 0 });
      // Menu sounds stay clear while the rider lies in the dirt.
      input.connect(group === 'ui' ? master : this.muffler);
      this.inputs[group] = input;
      this.volumes[group] = new Glide(input.gain, context, 0.05);
    }
    this.muffle = new Glide(this.muffler.frequency, context, 0.06);
    this.master = new Glide(master.gain, context, 0.05);
  }

  /** Fetches and decodes sounds. A missing file throws, so a bad build is noticed at once. */
  async load(names: readonly string[]): Promise<void> {
    await Promise.all(names.filter((name) => !this.buffers.has(name)).map(async (name) => {
      const response = await fetch(`${FOLDER}${name}.wav`);
      if (!response.ok) throw new Error(`Sound "${name}" is missing (${response.status}).`);
      this.buffers.set(name, await this.context.decodeAudioData(await response.arrayBuffer()));
    }));
  }

  buffer(name: string): AudioBuffer {
    const buffer = this.buffers.get(name);
    if (!buffer) throw new Error(`Sound "${name}" is not loaded.`);
    return buffer;
  }

  input(group: Group): GainNode {
    return this.inputs[group];
  }

  /** `muffled` from 0 (clear) to 1 (after a crash). */
  update(muffled: number): void {
    const s = config.sound;
    this.master.to(s.volume);
    this.volumes.engine.to(this.heard('engine') * s.engine);
    this.volumes.tyres.to(this.heard('tyres') * s.tyres);
    this.volumes.rider.to(this.heard('rider') * s.rider);
    this.volumes.weather.to(this.heard('weather') * s.weather);
    this.volumes.ui.to(this.heard('ui') * s.ui);
    this.muffle.to(20000 * (s.crashMuffleHz / 20000) ** clamp(muffled, 0, 1));
  }

  private heard(group: Group): number {
    return this.solo.size === 0 || this.solo.has(group) ? 1 : 0;
  }

  /** Plays a sound once. */
  play(name: string, group: Group, volume = 1, rate = 1, delay = 0): AudioBufferSourceNode {
    const { context } = this;
    const source = new AudioBufferSourceNode(context, { buffer: this.buffer(name), playbackRate: rate });
    const gain = new GainNode(context, { gain: volume });
    source.connect(gain).connect(this.inputs[group]);
    source.onended = () => gain.disconnect();
    source.start(context.currentTime + delay);
    return source;
  }

  /** Plays one of name1 to nameN, never the same one twice in a row. */
  playAny(name: string, count: number, group: Group, volume = 1, spread = 0.05, delay = 0): AudioBufferSourceNode {
    const last = this.lastVariant.get(name) ?? 0;
    let pick = 1 + Math.floor(luck.next() * (last > 0 ? count - 1 : count));
    if (last > 0 && pick >= last) pick++;
    this.lastVariant.set(name, pick);
    return this.play(`${name}${pick}`, group, volume, 1 + (luck.next() * 2 - 1) * spread, delay);
  }
}
