import type { BikeState } from '../bike/physics.ts';
import type { SurfaceName } from '../world/surfaces.ts';
import { Ambience, type Surroundings } from './ambience.ts';
import { EngineSound, type EngineInput, type EngineLoops } from './engineSound.ts';
import { Mixer } from './mixer.ts';
import { RiderSound } from './rider.ts';
import { TyreSound } from './tyreSound.ts';

const numbered = (name: string, count: number): string[] => Array.from({ length: count }, (_, i) => `${name}${i + 1}`);

const SOUNDS: readonly string[] = [
  'tyre-packed', 'tyre-loose', 'tyre-mud', 'tyre-rock', 'tyre-roots', 'tyre-puddle', 'tyre-slide',
  'wind', 'storm', 'rain', 'forest', 'chain', 'crash', 'start', 'stop', 'count', 'go', 'split', 'click',
  ...numbered('pop', 6), ...numbered('shift', 3), ...numbered('clunk', 3), ...numbered('splash', 3), ...numbered('wipe', 3), ...numbered('thunder', 3),
  ...['calm', 'working', 'hard'].flatMap((level) => [...numbered(`breath-in-${level}`, 5), ...numbered(`breath-out-${level}`, 5)]),
  ...['light', 'medium', 'heavy'].flatMap((level) => numbered(`grunt-${level}`, 5)), ...numbered('gasp', 5), ...numbered('groan', 5),
];

/** What the sound needs to know each frame, besides the bike's own numbers. */
export interface SoundFrame extends Surroundings {
  surface: SurfaceName;
  grounded: boolean;
  crashed: boolean;
  limiting: boolean;
  engineRunning: boolean;
}

/** Everything the player hears. Silent and harmless until `start` has finished. */
export class GameSound {
  mixer: Mixer | null = null;
  /** Set when loading failed. The game goes on without sound. */
  error: string | null = null;
  engine: EngineSound | null = null;
  tyres: TyreSound | null = null;
  rider: RiderSound | null = null;
  ambience: Ambience | null = null;
  private starting: Promise<void> | null = null;
  private muffled = 0;
  private paused = false;
  private readonly engineInput: EngineInput = { rpm: 0, load: 0, gear: 1, limiting: false, running: false };

  get playing(): boolean {
    return this.ambience !== null && this.mixer?.context.state === 'running';
  }

  /** Browsers only allow sound after a click or key press, so call this from one. Safe to repeat. */
  start(): Promise<void> {
    if (this.starting) {
      if (!this.paused) void this.mixer?.context.resume();
      return this.starting;
    }
    const mixer = new Mixer();
    this.mixer = mixer;
    // Resume must be asked for inside the click itself, before anything is awaited.
    void mixer.context.resume();
    document.addEventListener('visibilitychange', () => this.applyPause());
    this.starting = this.load(mixer).catch((error: unknown) => {
      this.error = String(error);
      console.warn('Sound is off:', error);
    });
    return this.starting;
  }

  private async load(mixer: Mixer): Promise<void> {
    const response = await fetch(`${import.meta.env.BASE_URL}assets/audio/engine.json`);
    if (!response.ok) throw new Error('engine.json is missing');
    const loops = await response.json() as EngineLoops;
    await mixer.load([...loops.on, ...loops.off].map((l) => l.file).concat(SOUNDS));
    this.engine = new EngineSound(mixer, loops);
    this.tyres = new TyreSound(mixer);
    this.rider = new RiderSound(mixer);
    this.ambience = new Ambience(mixer);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.applyPause();
  }

  private applyPause(): void {
    if (this.paused || document.hidden) void this.mixer?.context.suspend();
    else void this.mixer?.context.resume();
  }

  update(state: BikeState, frame: SoundFrame, dt: number): void {
    const { mixer, engine, tyres, rider, ambience, engineInput } = this;
    if (!mixer || !engine || !tyres || !rider || !ambience) return;
    // The world goes dull at once and clears slowly.
    this.muffled += ((frame.crashed ? 1 : 0) - this.muffled) * (1 - Math.exp(-dt / (frame.crashed ? 0.05 : 0.2)));
    mixer.update(this.muffled);
    engineInput.rpm = state.rpm;
    engineInput.load = frame.crashed ? 0 : state.throttle;
    engineInput.gear = state.gear;
    engineInput.limiting = frame.limiting;
    engineInput.running = frame.engineRunning;
    engine.update(engineInput, dt);
    tyres.update(state, frame.surface, frame.grounded, dt);
    rider.update(state, frame.crashed, dt);
    ambience.update(Math.abs(state.speed), frame);
  }

  /** Menu and countdown sounds. Does nothing before the sound is ready. */
  ui(name: 'count' | 'go' | 'split' | 'click', volume = 1): void {
    if (this.playing) this.mixer!.play(name, 'ui', volume);
  }

  wipe(): void {
    if (this.playing) this.mixer!.playAny('wipe', 3, 'rider', 0.7);
  }

  thunder(distance: number): void {
    if (this.playing) this.ambience!.thunder(distance);
  }
}
