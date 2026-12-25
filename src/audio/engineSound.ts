import type { BikeState } from '../bike/physics.ts';
import { config } from '../core/config.ts';

/** Seconds for a sound value to settle. Hides the steps between frames. */
const SMOOTH = 0.03;

/**
 * Phase 1 stand-in: one sine wave that follows the rpm, plus a quieter one an octave up
 * that comes in with the throttle. Recorded engine loops replace it in Phase 2.
 */
export class EngineSound {
  private context: AudioContext | null = null;
  private low!: OscillatorNode;
  private high!: OscillatorNode;
  private highGain!: GainNode;
  private filter!: BiquadFilterNode;
  private master!: GainNode;

  get playing(): boolean {
    return this.context?.state === 'running';
  }

  /** Browsers only allow sound after a click, so call this from one. Safe to call again. */
  start(): void {
    if (this.context) {
      void this.context.resume();
      return;
    }
    const context = new AudioContext();
    this.context = context;
    this.low = new OscillatorNode(context, { type: 'sine' });
    this.high = new OscillatorNode(context, { type: 'sine' });
    this.highGain = new GainNode(context, { gain: 0 });
    this.filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: 5000 });
    this.master = new GainNode(context, { gain: 0 });
    this.low.connect(this.filter);
    this.high.connect(this.highGain).connect(this.filter);
    this.filter.connect(this.master).connect(context.destination);
    this.low.start();
    this.high.start();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void context.suspend();
      else void context.resume();
    });
  }

  update(state: BikeState, crashed: boolean): void {
    const context = this.context;
    if (!context) return;
    const now = context.currentTime;
    const { volume, tonePerTurn, crashMuffleHz } = config.sound;
    const tone = (state.rpm / 60) * tonePerTurn;
    this.low.frequency.setTargetAtTime(tone, now, SMOOTH);
    this.high.frequency.setTargetAtTime(tone * 2, now, SMOOTH);
    this.highGain.gain.setTargetAtTime(0.1 + 0.5 * state.throttle, now, SMOOTH);
    this.filter.frequency.setTargetAtTime(crashed ? crashMuffleHz : 5000, now, SMOOTH);
    this.master.gain.setTargetAtTime(volume * (0.45 + 0.55 * state.throttle), now, SMOOTH);
  }
}
