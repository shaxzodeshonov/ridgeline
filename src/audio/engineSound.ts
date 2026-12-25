import { config } from '../core/config.ts';
import { Rng } from '../core/rng.ts';
import { createEngineMix, engineMix } from './engineMix.ts';
import { type Loop, type Mixer, SMOOTH } from './mixer.ts';
import { ENGINE_RPMS, engineLoop } from './soundList.ts';

/** Two sets of loops, throttle on and off. The two nearest the rpm play, mixed by engine load. */
export class EngineSound {
  /** For the test page: only this set is heard. */
  solo: 'on' | 'off' | null = null;
  private readonly mixer: Mixer;
  private readonly rng = new Rng(5);
  private readonly mix = createEngineMix();
  private on: (Loop | null)[] = [];
  private off: (Loop | null)[] = [];
  private tone!: BiquadFilterNode;
  private stutter!: GainNode;
  private load = 0;
  private lastGear = 1;
  private lastThrottle = 0;
  private popping = 0;
  private limiterTime = 0;

  constructor(mixer: Mixer) {
    this.mixer = mixer;
  }

  start(): void {
    const { mixer } = this;
    const context = mixer.context!;
    this.stutter = new GainNode(context);
    // The low-pass is the helmet, the shelf is what you feel through the seat.
    this.tone = new BiquadFilterNode(context, { type: 'lowpass', frequency: 5000, Q: 0.5 });
    const boost = new BiquadFilterNode(context, { type: 'lowshelf', frequency: 140, gain: 4 });
    this.stutter.connect(this.tone).connect(boost).connect(mixer.input('engine'));
    this.on = ENGINE_RPMS.map((rpm) => mixer.loop(engineLoop('on', rpm), this.stutter));
    this.off = ENGINE_RPMS.map((rpm) => mixer.loop(engineLoop('off', rpm), this.stutter));
    mixer.play('start', 'engine', 0.8);
  }

  update(rpm: number, throttle: number, gear: number, limiting: boolean, crashed: boolean, seconds: number): void {
    if (this.on.length === 0) return;
    const now = this.mixer.context!.currentTime;
    const s = config.sound;
    this.load += ((crashed ? 0 : throttle) - this.load) * (1 - Math.exp(-seconds / Math.max(0.005, s.loadSmoothMs / 1000)));
    const mix = engineMix(rpm, this.mix);
    const onShare = this.solo ? (this.solo === 'on' ? 1 : 0) : Math.sin((this.load * Math.PI) / 2);
    const offShare = this.solo ? (this.solo === 'off' ? 1 : 0) : Math.cos((this.load * Math.PI) / 2);
    // Louder at high rpm, like the real thing.
    const level = (0.55 + 0.45 * Math.min(1, rpm / config.engine.limitRpm)) * (crashed ? 0.5 : 1);
    for (let i = 0; i < ENGINE_RPMS.length; i++) {
      const gain = level * (i === mix.low ? mix.lowGain : i === mix.low + 1 ? mix.highGain : 0);
      const rate = i <= mix.low ? mix.lowRate : mix.highRate;
      this.set(this.on[i], gain * onShare, rate, now);
      this.set(this.off[i], gain * offShare, rate, now);
    }
    this.tone.frequency.setTargetAtTime(s.helmetHz, now, SMOOTH);

    // The rev limiter cuts the spark about 14 times a second.
    this.limiterTime = limiting ? this.limiterTime + seconds : 0;
    const cut = limiting && (this.limiterTime * 14) % 1 > 0.5;
    this.stutter.gain.setTargetAtTime(cut ? 0.25 : 1, now, 0.006);

    if (gear !== this.lastGear && !crashed) this.mixer.play('shift', 'engine', s.shift);
    this.lastGear = gear;
    // Unburnt fuel bangs in the hot exhaust for a moment after the throttle closes.
    if (this.lastThrottle > 0.5 && throttle <= 0.5 && rpm > 5000 && !crashed) this.popping = 0.9;
    if (throttle > 0.3) this.popping = 0;
    this.lastThrottle = throttle;
    if (this.popping > 0) {
      this.popping -= seconds;
      if (this.rng.next() < seconds * 7) this.mixer.play('pop', 'engine', s.pops * this.rng.range(0.4, 1), this.rng.range(0.85, 1.2));
    }
  }

  private set(loop: Loop | null | undefined, gain: number, rate: number, now: number): void {
    if (!loop) return;
    loop.gain.gain.setTargetAtTime(gain, now, 0.015);
    if (gain > 0) loop.source.playbackRate.setTargetAtTime(rate, now, 0.012);
  }
}
