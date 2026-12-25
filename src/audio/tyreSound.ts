import type { BikeState } from '../bike/physics.ts';
import { SURFACES, type SurfaceName } from '../world/surfaces.ts';
import { type Loop, type Mixer, SMOOTH } from './mixer.ts';
import { tyreLoops } from './soundList.ts';

/** Rolling noise for each surface, a skid on top, plus chain, suspension and water. */
export class TyreSound {
  private readonly mixer: Mixer;
  private rolling: (Loop | null)[] = [];
  private skid: Loop | null = null;
  private chain: Loop | null = null;
  private lastSurface: SurfaceName = 'packed';
  private lastFront = 0;
  private quiet = 0;

  constructor(mixer: Mixer) {
    this.mixer = mixer;
  }

  start(): void {
    const into = this.mixer.input('tyres');
    this.rolling = SURFACES.map((name) => this.mixer.loop(tyreLoops[name], into));
    this.skid = this.mixer.loop('skid', into);
    this.chain = this.mixer.loop('chain', into);
  }

  update(state: BikeState, surface: SurfaceName, crashed: boolean, seconds: number): void {
    if (this.rolling.length === 0) return;
    const now = this.mixer.context!.currentTime;
    const speed = Math.abs(state.speed);
    const touching = !crashed && state.frontLoad + state.rearLoad > 0 ? 1 : 0;
    const spin = Math.max(0, state.rearSpin * 0.34 - speed);
    const slide = Math.min(1, Math.max(0, state.rearSlip - 0.8) / 2) * Math.min(1, (speed + spin) / 5);
    const roll = touching * Math.min(1, speed / 22) ** 0.8;
    SURFACES.forEach((name, i) => {
      const loop = this.rolling[i];
      if (!loop) return;
      // Mud, water and roots are loud even when slow.
      const own = name === 'puddle' || name === 'mud' || name === 'roots' ? 1.3 : 1;
      loop.gain.gain.setTargetAtTime(name === surface ? own * (roll + slide * 0.5) : 0, now, 0.06);
      loop.source.playbackRate.setTargetAtTime(0.75 + 0.5 * Math.min(1, (speed + spin) / 30), now, SMOOTH);
    });
    this.skid?.gain.gain.setTargetAtTime(touching * slide * (surface === 'mud' || surface === 'puddle' ? 0.35 : 0.9), now, 0.04);
    this.skid?.source.playbackRate.setTargetAtTime(0.8 + 0.4 * Math.min(1, spin / 15), now, SMOOTH);
    this.chain?.gain.gain.setTargetAtTime(crashed ? 0 : 0.12 * Math.min(1, Math.abs(state.rearSpin) / 40), now, SMOOTH);
    this.chain?.source.playbackRate.setTargetAtTime(0.5 + Math.min(1.5, Math.abs(state.rearSpin) / 50), now, SMOOTH);

    if (surface === 'puddle' && this.lastSurface !== 'puddle' && touching && speed > 3) {
      this.mixer.play('splash', 'tyres', 0.4 + 0.6 * Math.min(1, speed / 15), 1);
    }
    this.lastSurface = surface;
    // A knock when the fork moves suddenly, not more than a few a second.
    this.quiet -= seconds;
    const squash = seconds > 0 ? (state.frontCompression - this.lastFront) / seconds : 0;
    this.lastFront = state.frontCompression;
    if (squash > 1.6 && this.quiet <= 0 && !crashed) {
      this.mixer.play('knock', 'tyres', Math.min(1, squash / 6), 1);
      this.quiet = 0.16;
    }
  }
}
