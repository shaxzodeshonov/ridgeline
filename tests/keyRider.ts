import { PHYSICS_DT } from '../src/core/config.ts';
import { createControls, Input, type Controls } from '../src/core/input.ts';
import { Rng } from '../src/core/rng.ts';
import type { BikeSim } from '../src/bike/physics.ts';
import { surfaceOnTrail } from '../src/world/mountain.ts';
import { createSurface } from '../src/world/surfaces.ts';
import { along, createTrailPoint, HALF_WIDTH, lineCurve, lineHeading, lineX, lineZ, locate } from '../src/world/trail.ts';

/** How a person rides with keys: late, not exact, and every key is either down or up. */
export interface Person { reaction: number; aimError: number; boldness: number; seed: number }

const THINK = 0.1;

/** Rides the trail in full weather by pressing A, D, W and S. */
export class KeyRider {
  readonly input = new Input();
  readonly at = createTrailPoint();
  crashes = 0;
  /** Seconds beside the trail, and riding in total. */
  off = 0;
  seconds = 0;
  /** Times A or D went down. */
  taps = 0;
  readonly crashPlaces: string[] = [];
  private readonly seen: { turn: number; rate: number; speed: number; s: number }[] = [];
  private readonly ground = createSurface();
  private readonly rng: Rng;
  private readonly person: Person;
  private lastHeading = 0;
  private aimOff = 0;
  private side = 0;
  private i = 0;
  private readonly ridden = createControls();

  constructor(person: Person) {
    this.person = person;
    this.rng = new Rng(person.seed);
  }

  step(sim: BikeSim, help?: (controls: Controls) => void): void {
    const s = sim.current;
    const near = locate(s.x, s.z, this.at);
    const here = this.at.s;

    if (this.i % Math.round(THINK / PHYSICS_DT) === 0) this.think(sim, here);
    this.i++;
    const controls = Object.assign(this.ridden, this.input.step(PHYSICS_DT));
    help?.(controls);
    const before = sim.crashed;
    sim.step(controls, PHYSICS_DT);
    if (sim.crashed && !before) {
      this.crashes++;
      this.crashPlaces.push(`${Math.round(here)} ${sim.crashReason}`);
    }
    if (!sim.crashed) {
      this.seconds += PHYSICS_DT;
      if (!near || Math.abs(this.at.u) > HALF_WIDTH) this.off += PHYSICS_DT;
    }
  }

  private think(sim: BikeSim, here: number): void {
    const { person } = this;
    const s = sim.current;
    const speed = Math.max(0, s.speed);
    // Looks at a point ahead, a little to one side of the best one.
    this.aimOff += (this.rng.range(-1, 1) * person.aimError - this.aimOff) * 0.25;
    const ahead = here + 7 + speed * 0.75;
    const heading = along(lineHeading, ahead);
    const dx = along(lineX, ahead) + Math.cos(heading) * this.aimOff - s.x;
    const dz = along(lineZ, ahead) - Math.sin(heading) * this.aimOff - s.z;
    const moving = Math.hypot(s.vx, s.vz) > 1;
    const vx = moving ? s.vx : -2 * (s.qx * s.qz + s.qw * s.qy);
    const vz = moving ? s.vz : -(1 - 2 * (s.qx * s.qx + s.qy * s.qy));
    const travel = Math.atan2(vx, -vz);
    let change = travel - this.lastHeading;
    change -= Math.round(change / (Math.PI * 2)) * Math.PI * 2;
    this.lastHeading = travel;
    const turn = Math.atan2(vx * dz - vz * dx, vx * dx + vz * dz);
    this.seen.push({ turn: (2 * Math.sin(turn) * speed) / Math.max(6, Math.hypot(dx, dz)), rate: change / THINK, speed, s: here });
    const lag = Math.round(person.reaction / THINK);
    if (this.seen.length <= lag) return;
    const seen = this.seen[this.seen.length - 1 - lag]!;
    if (sim.crashed) this.seen.length = 0;

    // Turning too little: hold the key. Turning too much: let go, or press the other one.
    const missing = seen.turn - seen.rate;
    let side = 0;
    if (missing > 0.13 && seen.turn > -0.1) side = 1;
    else if (missing < -0.13 && seen.turn < 0.1) side = -1;
    if (side !== 0 && side !== this.side) this.taps++;
    this.side = side;
    this.press('KeyD', side > 0);
    this.press('KeyA', side < 0);

    let target = 25;
    for (let far = 0; far < 45; far += 3) {
      const p = here + far;
      surfaceOnTrail(p, 0, this.ground);
      const grip = this.ground.grip * person.boldness * 9.81;
      const corner = Math.sqrt(grip / Math.max(0.002, Math.abs(along(lineCurve, p))));
      target = Math.min(target, Math.sqrt(corner * corner + 2 * grip * 0.6 * far));
    }
    this.press('KeyW', seen.speed < target);
    this.press('KeyS', seen.speed > target + 2.5);
  }

  private press(key: string, down: boolean): void {
    if (down) this.input.keyDown(key);
    else this.input.keyUp(key);
  }
}

export const PEOPLE: readonly Person[] = [
  { reaction: 0.2, aimError: 1, boldness: 0.6, seed: 1 },
  { reaction: 0.3, aimError: 1.5, boldness: 0.6, seed: 2 },
  { reaction: 0.3, aimError: 2, boldness: 0.8, seed: 3 },
  { reaction: 0.4, aimError: 1.5, boldness: 0.7, seed: 4 },
  { reaction: 0.2, aimError: 2, boldness: 1, seed: 5 },
];
