import { config } from '../core/config.ts';
import { Rng } from '../core/rng.ts';
import { Picker } from './picker.ts';
import { allFiles, shots, type ShotName } from './soundList.ts';

export const GROUPS = ['engine', 'tyres', 'rider', 'weather', 'ui'] as const;
export type Group = (typeof GROUPS)[number];
/** Seconds for a value to settle. Hides the steps between frames. */
export const SMOOTH = 0.03;

export interface Loop { gain: GainNode; source: AudioBufferSourceNode }

/** Loads the sounds and joins every group into one output with a limiter at the end. */
export class Mixer {
  context: AudioContext | null = null;
  analyser!: AnalyserNode;
  /** Names that did not load. The game plays on without them. */
  readonly missing: string[] = [];
  /** Player volume from the settings, 0 to 1. */
  volume = 1;

  private readonly rng = new Rng(11);
  private readonly pickers = new Map<ShotName, Picker>();
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly groups = {} as Record<Group, GainNode>;
  private muffle!: BiquadFilterNode;
  private master!: GainNode;
  private files: Promise<Map<string, ArrayBuffer>> | null = null;
  private starting: Promise<void> | null = null;

  constructor() {
    for (const name of Object.keys(shots) as ShotName[]) this.pickers.set(name, new Picker(shots[name].length, this.rng));
  }

  get running(): boolean {
    return this.context?.state === 'running' && this.buffers.size > 0;
  }

  /** Downloads without making a sound, so it can happen before the click. */
  preload(): Promise<Map<string, ArrayBuffer>> {
    this.files ??= Promise.all(allFiles.map(async (name) => {
      try {
        const answer = await fetch(`${import.meta.env.BASE_URL}assets/audio/${name}.wav`);
        if (!answer.ok) throw new Error(String(answer.status));
        return [name, await answer.arrayBuffer()] as const;
      } catch {
        this.missing.push(name);
        return null;
      }
    })).then((list) => new Map(list.filter((entry) => entry !== null)));
    return this.files;
  }

  /** Browsers only allow sound after a click, so call this from one. Safe to call again. */
  start(): Promise<void> {
    if (this.starting) {
      void this.context?.resume();
      return this.starting;
    }
    // The files' own rate. On a 44.1 kHz device the browser would otherwise resample each file and add a click at its ends.
    const context = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    this.context = context;
    this.muffle = new BiquadFilterNode(context, { type: 'lowpass', frequency: 20000 });
    this.master = new GainNode(context, { gain: 0 });
    // Stops several loud things at once from crackling.
    const limiter = new DynamicsCompressorNode(context, { threshold: -4, knee: 2, ratio: 20, attack: 0.002, release: 0.12 });
    this.analyser = new AnalyserNode(context, { fftSize: 2048 });
    this.muffle.connect(this.master).connect(limiter).connect(this.analyser).connect(context.destination);
    for (const group of GROUPS) {
      this.groups[group] = new GainNode(context);
      // Menu sounds stay clear when a crash muffles the rest.
      this.groups[group].connect(group === 'ui' ? this.master : this.muffle);
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void context.suspend();
      else void context.resume();
    });
    this.starting = this.preload().then(async (files) => {
      await Promise.all([...files].map(async ([name, data]) => {
        try {
          this.buffers.set(name, await context.decodeAudioData(data));
        } catch {
          this.missing.push(name);
        }
      }));
      this.files = null;
    });
    return this.starting;
  }

  /** Where a group's sounds go in. */
  input(group: Group): GainNode {
    return this.groups[group];
  }

  /** Starts a silent loop. Null when its file is missing. */
  loop(name: string, into: AudioNode): Loop | null {
    const buffer = this.buffers.get(name);
    if (!buffer || !this.context) return null;
    const source = new AudioBufferSourceNode(this.context, { buffer, loop: true });
    const gain = new GainNode(this.context, { gain: 0 });
    source.connect(gain).connect(into);
    // Starting at a random place keeps two loops from repeating together.
    source.start(0, this.rng.next() * buffer.duration);
    return { gain, source };
  }

  /** Plays one variation. Returns its length in seconds. */
  play(name: ShotName, group: Group, gain = 1, rate = 1, delay = 0): number {
    const { context } = this;
    if (!context || !this.running) return 0;
    const buffer = this.buffers.get(shots[name][this.pickers.get(name)!.next()]!);
    if (!buffer) return 0;
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: rate });
    source.connect(new GainNode(context, { gain })).connect(this.groups[group]);
    source.start(context.currentTime + delay);
    return buffer.duration / rate;
  }

  update(muffled: boolean, quiet: boolean): void {
    const { context } = this;
    if (!context) return;
    const now = context.currentTime;
    const s = config.sound;
    this.muffle.frequency.setTargetAtTime(muffled ? s.crashMuffleHz : 20000, now, muffled ? 0.02 : 0.15);
    this.master.gain.setTargetAtTime(s.volume * this.volume, now, SMOOTH);
    for (const group of GROUPS) {
      const level = group === 'ui' || !quiet ? s[group] : 0;
      this.groups[group].gain.setTargetAtTime(level, now, quiet ? 0.12 : SMOOTH);
    }
  }
}
