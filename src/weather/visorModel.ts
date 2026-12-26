import { config } from '../core/config.ts';
import { Rng } from '../core/rng.ts';

/** Mud and water on the visor. Mud really hides the view, so wiping is part of the game. */
export const MAX_SPOTS = 150;
export interface Spot { x: number; y: number; size: number; mud: boolean; age: number; look: number; on: boolean }

export class VisorModel {
  readonly spots: Spot[] = Array.from({ length: MAX_SPOTS }, () => ({ x: 0, y: 0, size: 0, mud: false, age: 0, look: 0, on: false }));
  private readonly rng = new Rng(55);
  private next = 0;
  private mudTime = 0;
  private dropTime = 0;
  /** 0 to 1 while wiping, below 0 otherwise. */
  private wiping = -1;
  private muddyFor = 0;

  clear(): void {
    for (const s of this.spots) s.on = false;
    this.wiping = -1;
    this.muddyFor = 0;
  }

  /** Seconds until the rider wipes without being asked. 0 = now. */
  get wipeIn(): number {
    return Math.max(0, config.weather.autoWipeSeconds - this.muddyFor);
  }

  /** Share of the view covered by mud, roughly. */
  get mud(): number {
    let area = 0;
    for (const s of this.spots) if (s.on && s.mud) area += s.size * s.size * 0.6;
    // The screen is 2 by 2 in these units.
    return Math.min(1, area / 4);
  }

  private add(mud: boolean, size: number): void {
    const { rng } = this;
    // Reuses the oldest place when full, water before mud.
    let i = this.next;
    for (let k = 0; k < MAX_SPOTS; k++) {
      const at = (this.next + k) % MAX_SPOTS;
      if (!this.spots[at]!.on) { i = at; break; }
      if (!mud || k === MAX_SPOTS - 1) break;
    }
    this.next = (i + 1) % MAX_SPOTS;
    const s = this.spots[i]!;
    if (s.on && s.mud && !mud) return;
    s.on = true; s.mud = mud; s.age = 0; s.size = size;
    s.x = rng.range(-1, 1); s.y = rng.range(-1, 1);
    s.look = Math.floor(rng.next() * 4);
  }

  /** `spray` is how much mud flies about, `rain` how hard it rains, both 0 to 1. */
  step(spray: number, rain: number, speed: number, wipe: boolean, seconds: number): void {
    const w = config.weather;
    this.mudTime += seconds * spray;
    for (; this.mudTime > w.mudSeconds; this.mudTime -= w.mudSeconds) this.add(true, this.rng.range(0.05, 0.19) * (0.7 + 0.6 * this.rng.next()));
    this.dropTime += seconds * rain * (0.6 + speed / 25);
    for (; this.dropTime > w.dropSeconds; this.dropTime -= w.dropSeconds) this.add(false, this.rng.range(0.018, 0.055));
    if (wipe && this.wiping < 0) this.wiping = 0;
    // The glove goes from left to right and takes everything it touches.
    let edge = -2;
    if (this.wiping >= 0) {
      this.wiping += seconds / w.wipeSeconds;
      edge = -1.2 + 2.6 * Math.min(1, this.wiping / 0.85);
      if (this.wiping >= 1) this.wiping = -1;
    }
    for (const s of this.spots) {
      if (!s.on) continue;
      s.age += seconds;
      if (s.x < edge) { s.on = false; continue; }
      if (s.mud) continue;
      // Wind pushes water up and out, gravity pulls it down when slow. Then it dries.
      const push = (speed - 7) * 0.02 * (0.5 + s.size * 12);
      s.y += push * seconds;
      s.x += Math.sign(s.x) * Math.max(0, push) * 0.6 * seconds;
      if (s.age > 3.5 || Math.abs(s.y) > 1.1) s.on = false;
    }
    this.muddyFor = this.mud > 0 ? this.muddyFor + seconds : 0;
  }
}
