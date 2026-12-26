import { clamp } from '../core/vec.ts';
import { Loop, type Mixer } from './mixer.ts';

/** How loud each part of the surroundings is, 0 to 1. The weather system sets these. */
export interface Surroundings {
  rain: number;
  storm: number;
  forest: number;
}

const SOUND_SPEED = 343;

/** Wind from riding, storm wind, rain on the helmet, forest and thunder. */
export class Ambience {
  private readonly mixer: Mixer;
  private readonly wind: Loop;
  private readonly storm: Loop;
  private readonly rain: Loop;
  private readonly forest: Loop;

  constructor(mixer: Mixer) {
    this.mixer = mixer;
    this.wind = new Loop(mixer, 'wind', 'weather', 0.12);
    this.storm = new Loop(mixer, 'storm', 'weather', 0.3);
    this.rain = new Loop(mixer, 'rain', 'weather', 0.3);
    this.forest = new Loop(mixer, 'forest', 'weather', 0.5);
  }

  update(speed: number, around: Surroundings): void {
    const rush = clamp(speed / 30, 0, 1.2);
    this.wind.gain.to(1.15 * rush * rush);
    this.wind.rate.to(0.85 + 0.4 * rush);
    this.storm.gain.to(around.storm);
    this.rain.gain.to(around.rain * (0.8 + 0.4 * rush));
    this.forest.gain.to(around.forest * (1 - 0.7 * clamp(rush, 0, 1)));
  }

  /** Light arrives at once and sound does not. */
  thunder(distance: number): void {
    this.mixer.playAny('thunder', 3, 'weather', clamp(1.15 - distance / 2600, 0.2, 1), 0.1, distance / SOUND_SPEED);
  }
}
