import type { BikeState } from '../bike/physics.ts';
import { clamp } from '../core/vec.ts';
import { SURFACES, type SurfaceName } from '../world/surfaces.ts';
import { Loop, type Mixer } from './mixer.ts';

/** How loud plain rolling is on each surface. */
const ROLLING: Record<SurfaceName, number> = { packed: 0.5, loose: 0.8, mud: 0.8, rock: 0.55, roots: 0.7, puddle: 1 };

/** Tyres on every surface, plus the chain, suspension and splashes. */
export class TyreSound {
  private readonly mixer: Mixer;
  private readonly surfaces: Record<SurfaceName, Loop>;
  private readonly slide: Loop;
  private readonly chain: Loop;
  private readonly share: Record<SurfaceName, number> = { packed: 0, loose: 0, mud: 0, rock: 0, roots: 0, puddle: 0 };
  private lastSurface: SurfaceName = 'packed';
  private lastImpact = 0;
  private clunkWait = 0;
  private lastSquash = 0;

  constructor(mixer: Mixer) {
    this.mixer = mixer;
    this.surfaces = {} as Record<SurfaceName, Loop>;
    for (const name of SURFACES) this.surfaces[name] = new Loop(mixer, `tyre-${name}`, 'tyres');
    this.slide = new Loop(mixer, 'tyre-slide', 'tyres');
    this.chain = new Loop(mixer, 'chain', 'tyres');
  }

  update(state: BikeState, surface: SurfaceName, grounded: boolean, dt: number): void {
    const { mixer } = this;
    const speed = Math.abs(state.speed);
    const blend = 1 - Math.exp(-dt / 0.07);
    // A wheel that is up in the air makes no noise on the ground.
    const touching = grounded ? 1 : 0;
    const rolling = clamp(speed / 22, 0, 1) ** 0.7;
    const slip = Math.max(state.rearSlip, state.frontSlip);
    for (const name of SURFACES) {
      this.share[name] += ((name === surface ? touching : 0) - this.share[name]) * blend;
      const loop = this.surfaces[name];
      loop.gain.to(this.share[name] * ROLLING[name] * rolling * (0.75 + 0.35 * clamp(slip, 0, 2)));
      loop.rate.to(0.7 + 0.6 * clamp(speed / 28, 0, 1));
    }
    // Sliding and wheelspin tear at the ground. This is how the player hears lost grip.
    const spinning = Math.abs(state.rearSpin * 0.34 - state.speed);
    const tearing = touching * clamp((slip - 0.75) / 1.4, 0, 1) * clamp((speed + spinning) / 7, 0, 1);
    const soft = surface === 'mud' || surface === 'puddle';
    this.slide.gain.to(tearing * (soft ? 0.6 : 1.05));
    this.slide.rate.to((soft ? 0.65 : 0.85) + 0.5 * clamp(spinning / 14, 0, 1));
    this.chain.gain.to(0.12 * clamp(Math.abs(state.rearSpin) / 60, 0, 1) + (grounded ? 0 : 0.12));
    this.chain.rate.to(0.6 + clamp(Math.abs(state.rearSpin) / 90, 0, 1));

    if (surface === 'puddle' && this.lastSurface !== 'puddle' && speed > 3) mixer.playAny('splash', 3, 'tyres', clamp(speed / 14, 0.25, 1), 0.12);
    this.lastSurface = surface;

    this.clunkWait -= dt;
    const squash = Math.max(state.frontCompression, state.rearCompression);
    const squashSpeed = dt > 0 ? (squash - this.lastSquash) / dt : 0;
    this.lastSquash = squash;
    const landed = state.impact > this.lastImpact + 1.2;
    this.lastImpact = state.impact;
    if (this.clunkWait <= 0 && (landed || (squash > 0.24 && squashSpeed > 1))) {
      this.clunkWait = 0.25;
      mixer.playAny('clunk', 3, 'tyres', clamp(0.25 + state.impact / 9, 0.3, 1), 0.1);
    }
  }
}
