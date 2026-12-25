import { type Loop, type Mixer } from './mixer.ts';

const SPEED_OF_SOUND = 343;

/** Wind past the helmet, rain on it, the forest around it, and thunder that arrives late. */
export class Ambience {
  private readonly mixer: Mixer;
  private wind: Loop | null = null;
  private rain: Loop | null = null;
  private forest: Loop | null = null;

  constructor(mixer: Mixer) {
    this.mixer = mixer;
  }

  start(): void {
    const into = this.mixer.input('weather');
    this.wind = this.mixer.loop('wind', into);
    this.rain = this.mixer.loop('rain', into);
    this.forest = this.mixer.loop('forest', into);
  }

  /** `gust` is the weather's own wind in m/s; `rain` and `forest` go from 0 to 1. */
  update(speed: number, gust: number, rain: number, forest: number): void {
    const context = this.mixer.context;
    if (!context) return;
    const now = context.currentTime;
    // Loudness of moving air rises with the square of its speed.
    const air = Math.min(1.2, (speed * speed + gust * gust * 3) / 900);
    this.wind?.gain.gain.setTargetAtTime(air, now, 0.1);
    this.wind?.source.playbackRate.setTargetAtTime(0.7 + 0.6 * Math.min(1, speed / 34), now, 0.1);
    this.rain?.gain.gain.setTargetAtTime(rain * (0.8 + 0.4 * Math.min(1, speed / 25)), now, 0.3);
    this.forest?.gain.gain.setTargetAtTime(forest * 0.5 * Math.max(0, 1 - speed / 20), now, 0.4);
  }

  /** Lightning this many metres away. */
  thunder(distance: number): void {
    const near = Math.max(0.25, 1 - distance / 2500);
    this.mixer.play('thunder', 'weather', near, 0.8 + near * 0.25, distance / SPEED_OF_SOUND);
  }
}
