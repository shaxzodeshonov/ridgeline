import RAPIER from '@dimforge/rapier3d-compat';
import { config, PHYSICS_DT } from '../core/config.ts';
import type { Controls } from '../core/input.ts';
import { addScaled, clamp, cross, dot, normalize, rotate, set, vec3, type Quat, type Vec3 } from '../core/vec.ts';
import { createSurface, smooth, type SurfaceName, type SurfaceSample } from '../world/surfaces.ts';
import { landingCrash, leanCrash, Tumble, type CrashReason } from './crash.ts';
import { Engine } from './engine.ts';
import { sag, suspensionForce } from './suspension.ts';
import { gripCurve, slipForGrip } from './tyre.ts';

/**
 * One rigid body on two wheel contact points. Rapier moves the body and handles solid
 * objects; the wheels, tyres and lean are ours. The lean is controlled directly, so the
 * bike never has to balance itself.
 *
 * Axes: forward is -Z, right is +X, up is +Y. Positive lean is to the right.
 * Positive heading and turn rate are to the left.
 */

export const GRAVITY = 9.81;
const TO_RAD = Math.PI / 180;
/** Slip is measured against at least this speed, so it stays finite when standing still. */
const SLOW = 2.5;
/** Fastest the suspension can move, so a wall of ground cannot fire the bike into space. */
const MAX_SUSPENSION_SPEED = 14;
/** Shorter hops than this never count as a landing that can crash. */
const MIN_AIR_SECONDS = 0.3;
const GROUND_STIFFNESS = 60000;
const GROUND_DAMPING = 2000;
/** Objects closer than this are solid, checked again every so many steps. */
const SOLID_RANGE = 60;
const SOLID_EVERY = 60;

/** Parts of the bike that can touch the ground: right, up, forward from the centre of mass. */
const BODY_POINTS: readonly (readonly [number, number, number])[] = [
  [0, -0.42, 0], [0, 0.05, -0.95], [0.4, 0.45, 0.5], [-0.4, 0.45, 0.5], [0, 0.85, 0.05],
];
/** From this index on, touching the ground means the rider fell. */
const FIRST_RIDER_POINT = 2;
/** The wheels, used only while the bike slides along after a crash. */
const WRECK_POINTS: readonly (readonly [number, number, number])[] = [...BODY_POINTS, [0, -0.7, 0.74], [0, -0.7, -0.74]];

export interface Obstacle {
  x: number; z: number;
  halfX: number; halfY: number; halfZ: number;
  heading: number;
}
export interface Checkpoint { name: string; x: number; z: number; heading: number }

export interface BikeWorld {
  heightAt: (x: number, z: number) => number;
  surfaceAt: (x: number, z: number, out: SurfaceSample) => void;
  obstacles: readonly Obstacle[];
  checkpoints: readonly Checkpoint[];
  /** Further out than this puts the bike back at its checkpoint. */
  limit: number;
  /** Same, for worlds that are not square. */
  outside?: (x: number, z: number) => boolean;
  /** Checkpoints only count forwards, never backwards. */
  ordered?: boolean;
  /** Overrides config.crash.checkpointRadius. */
  checkpointRadius?: number;
  /** Wind in m/s. `seconds` is physics time since the start, so runs repeat. */
  windAt?: (x: number, z: number, seconds: number, out: { x: number; z: number }) => void;
}

/** Everything the camera, sound and overlay need. Only numbers, so it can be blended. */
export interface BikeState {
  x: number; y: number; z: number;
  qx: number; qy: number; qz: number; qw: number;
  vx: number; vy: number; vz: number;
  /** Along the ground in the direction the bike points. */
  speed: number;
  /** Radians. `lean` and `pitch` are measured from level. */
  lean: number; pitch: number;
  turnRate: number;
  /** Angle between where the bike points and where it goes. Positive = moving to its right. */
  slideAngle: number;
  /** Handlebar angle, positive = right. */
  handlebar: number;
  frontCompression: number; rearCompression: number;
  frontLoad: number; rearLoad: number;
  /** 1 = the best grip, above 1 = sliding. */
  frontSlip: number; rearSlip: number;
  rearSpin: number; frontSpin: number;
  rpm: number; gear: number;
  throttle: number;
  airTime: number;
  /** Speed into the ground of the last landing, fading away. For camera shake. */
  impact: number;
  /** Head position and rotation while crashed. */
  headX: number; headY: number; headZ: number; headPitch: number; headRoll: number;
}

export function createBikeState(): BikeState {
  return {
    x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0,
    speed: 0, lean: 0, pitch: 0, turnRate: 0, slideAngle: 0, handlebar: 0,
    frontCompression: 0, rearCompression: 0, frontLoad: 0, rearLoad: 0, frontSlip: 0, rearSlip: 0,
    rearSpin: 0, frontSpin: 0, rpm: config.engine.idleRpm, gear: 1, throttle: 0, airTime: 0, impact: 0,
    headX: 0, headY: 0, headZ: 0, headPitch: 0, headRoll: 0,
  };
}

/** Listed once, so blending loops over the same keys without creating anything. */
const STATE_KEYS = Object.keys(createBikeState()) as (keyof BikeState)[];

class Wheel {
  /** Metres in front of the centre of mass. */
  offset = 0;
  radius = 0;
  /** Suspension squash. Negative means the wheel hangs above the ground. */
  compression = 0;
  previousCompression = 0;
  load = 0;
  readonly normal = vec3(0, 1, 0);
  /** From the centre of mass to the ground contact. */
  readonly arm = vec3();
  readonly surface = createSurface();
  /** Along the ground: the way the bike points, and to its right. */
  readonly along = vec3();
  readonly side = vec3();
  /** Contact speed along those two. */
  alongSpeed = 0;
  sideSpeed = 0;
  slip = 0;
  spin = 0;
}

let ready = false;
/** Loads the physics engine. Call once before making a BikeSim. */
export async function initPhysics(): Promise<void> {
  if (ready) return;
  await RAPIER.init();
  ready = true;
}

export class BikeSim {
  readonly previous = createBikeState();
  readonly current = createBikeState();
  crashed = false;
  crashes = 0;
  crashReason: CrashReason = '';
  /** Times the physics produced a broken number and had to be reset. Must stay 0. */
  faults = 0;
  checkpoint = 0;
  /** What the rear wheel is on. */
  surfaceName: SurfaceName = 'packed';
  /** True after a step that put the bike back at a checkpoint. */
  jumped = false;
  /** True while at least one wheel carries weight. */
  grounded = true;
  readonly engine = new Engine();

  private readonly place: BikeWorld;
  private readonly world: RAPIER.World;
  private readonly body: RAPIER.RigidBody;
  private readonly colliders: RAPIER.Collider[] = [];
  private readonly events = new RAPIER.EventQueue(true);
  private readonly front = new Wheel();
  private readonly rear = new Wheel();
  private readonly tumble = new Tumble();
  private crashSeconds = 0;
  /** Physics steps since the last full restart. */
  private steps = 0;
  private readonly wind = { x: 0, z: 0 };
  private readonly solids: RAPIER.Collider[] = [];
  private airTime = 0;
  private hitSpeed = 0;
  private landingPitch = 0;
  private landingLean = 0;
  private impact = 0;
  private handlebar = 0;
  private slideAngle = 0;

  private readonly p = vec3();
  private readonly q: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly v = vec3();
  private readonly w = vec3();
  private readonly forward = vec3();
  private readonly up = vec3();
  /** Right and up of a bike with the same heading and pitch but no lean. */
  private readonly levelRight = vec3();
  private readonly levelUp = vec3();
  private readonly force = vec3();
  private readonly torque = vec3();
  private readonly a = vec3();
  private readonly b = vec3();
  private readonly c = vec3();

  constructor(place: BikeWorld) {
    if (!ready) throw new Error('Call initPhysics() first.');
    this.place = place;
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = PHYSICS_DT;
    this.body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setCcdEnabled(true));
    // Frame, handlebars and rider. They only ever touch solid objects, never the ground.
    this.addShape(RAPIER.ColliderDesc.cuboid(0.13, 0.32, 0.98).setTranslation(0, -0.05, 0));
    this.addShape(RAPIER.ColliderDesc.cuboid(0.4, 0.06, 0.1).setTranslation(0, 0.45, -0.5));
    this.addShape(RAPIER.ColliderDesc.capsule(0.25, 0.2).setTranslation(0, 0.45, 0.05));
    for (const o of place.obstacles) {
      this.solids.push(this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(o.halfX, o.halfY, o.halfZ)
          .setTranslation(o.x, place.heightAt(o.x, o.z) + o.halfY, o.z)
          .setRotation({ x: 0, y: Math.sin(o.heading / 2), z: 0, w: Math.cos(o.heading / 2) })
          .setFriction(0.3).setRestitution(0.1),
      ));
    }
    this.goTo(0);
  }

  private addShape(shape: RAPIER.ColliderDesc): void {
    shape.setDensity(0).setFriction(0.3).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    this.colliders.push(this.world.createCollider(shape, this.body));
  }

  /** Gives the memory back. The physics engine lives outside JavaScript's own cleanup. */
  free(): void {
    this.events.free();
    this.world.free();
  }

  /** Puts the bike at a checkpoint, standing still. */
  goTo(index: number): void {
    this.checkpoint = clamp(index, 0, this.place.checkpoints.length - 1);
    const spot = this.place.checkpoints[this.checkpoint]!;
    const { heightAt } = this.place;
    this.engine.reset();
    if (this.checkpoint === 0) this.steps = 0;
    this.wind.x = 0;
    this.wind.z = 0;
    this.updateSolids(spot.x, spot.z);
    this.crashed = false;
    this.jumped = true;
    this.crashSeconds = 0;
    this.airTime = 0;
    this.impact = 0;
    this.handlebar = 0;
    this.slideAngle = 0;
    this.grounded = true;
    this.landingPitch = 0;
    this.landingLean = 0;

    // Level on its wheels, turned to face the heading and tilted to match a slope.
    const half = config.body.wheelbase / 2;
    const fx = -Math.sin(spot.heading);
    const fz = -Math.cos(spot.heading);
    const frontHeight = heightAt(spot.x + fx * half, spot.z + fz * half);
    const rearHeight = heightAt(spot.x - fx * half, spot.z - fz * half);
    const pitch = Math.atan2(frontHeight - rearHeight, half * 2);
    const sy = Math.sin(spot.heading / 2);
    const cy = Math.cos(spot.heading / 2);
    const sx = Math.sin(pitch / 2);
    const cx = Math.cos(pitch / 2);
    set(this.p, spot.x, (frontHeight + rearHeight) / 2 + config.body.centreOfMassHeight / Math.cos(pitch), spot.z);
    this.q.x = cy * sx; this.q.y = sy * cx; this.q.z = -sy * sx; this.q.w = cy * cx;
    set(this.v, 0, 0, 0);
    set(this.w, 0, 0, 0);
    this.body.setTranslation(this.p, true);
    this.body.setRotation(this.q, true);
    this.body.setLinvel(this.v, true);
    this.body.setAngvel(this.w, true);
    this.body.resetForces(true);
    this.body.resetTorques(true);

    this.updateAxes();
    this.measureWheels(0);
    this.front.spin = 0;
    this.rear.spin = 0;
    this.front.slip = 0;
    this.rear.slip = 0;
    this.saveState(0);
    // Both states move together, so the jump is not smeared by interpolation.
    Object.assign(this.previous, this.current);
  }

  /** Only objects near the bike take part in the physics. */
  private updateSolids(x: number, z: number): void {
    const { obstacles } = this.place;
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i]!;
      const near = Math.abs(o.x - x) < SOLID_RANGE && Math.abs(o.z - z) < SOLID_RANGE;
      const solid = this.solids[i]!;
      if (solid.isEnabled() !== near) solid.setEnabled(near);
    }
  }

  step(controls: Controls, dt: number): void {
    this.jumped = false;
    if (controls.restart) {
      this.goTo(0);
      return;
    }
    if (controls.checkpoint) {
      this.goTo(this.checkpoint);
      return;
    }
    for (const key of STATE_KEYS) this.previous[key] = this.current[key];

    if (this.crashed) {
      this.crashSeconds += dt;
      if (this.crashSeconds >= config.crash.tumbleSeconds) {
        this.goTo(this.checkpoint);
        return;
      }
    }

    this.body.translation(this.p);
    this.body.rotation(this.q);
    this.body.linvel(this.v);
    this.body.angvel(this.w);
    this.updateMass();
    this.updateAxes();
    set(this.force, 0, 0, 0);
    set(this.torque, 0, 0, 0);
    this.impact *= Math.exp(-dt * 5);

    let reason: CrashReason = '';
    if (this.crashed) {
      this.slideWreck();
      this.tumble.step(GRAVITY, this.place.heightAt, dt);
    } else {
      this.measureWheels(dt);
      reason = this.checkLanding(dt);
      this.rideForces(controls, dt);
      const airborne = this.airTime > MIN_AIR_SECONDS;
      // Handlebars or helmet first, straight out of the air, is also a badly angled landing.
      if (this.touchGround(BODY_POINTS, 0.3)) reason ||= airborne ? 'bad angle' : 'rider hit the ground';
    }
    addScaled(this.force, this.v, -config.drag.air * Math.hypot(this.v.x, this.v.y, this.v.z));
    this.steps++;
    if (this.steps % SOLID_EVERY === 0) this.updateSolids(this.p.x, this.p.z);
    if (this.place.windAt && !this.crashed) {
      this.place.windAt(this.p.x, this.p.z, this.steps * PHYSICS_DT, this.wind);
      this.force.x += this.wind.x * config.weather.windPush;
      this.force.z += this.wind.z * config.weather.windPush;
    }

    this.body.resetForces(false);
    this.body.resetTorques(false);
    this.body.addForce(this.force, true);
    this.body.addTorque(this.torque, true);
    this.hitSpeed = 0;
    this.world.step(this.events);
    this.events.drainCollisionEvents(this.onHit);

    this.body.translation(this.p);
    this.body.rotation(this.q);
    this.body.linvel(this.v);
    this.body.angvel(this.w);
    if (!this.isFinite()) {
      this.faults++;
      this.goTo(this.checkpoint);
      return;
    }
    this.updateAxes();
    this.keepAboveGround();

    if (!this.crashed) {
      if (this.hitSpeed > config.crash.objectSpeed) reason = 'object';
      if (reason) this.crash(reason);
      else this.passCheckpoints();
    }
    const lost = this.steps % 30 === 0 && this.place.outside?.(this.p.x, this.p.z);
    if (lost || Math.max(Math.abs(this.p.x), Math.abs(this.p.z)) > this.place.limit) {
      this.goTo(this.checkpoint);
      return;
    }
    this.saveState(this.crashed ? 0 : controls.throttle);
  }

  /** Writes the state between the last two steps into `out`. */
  interpolate(alpha: number, out: BikeState): void {
    const { previous: a, current: b } = this;
    for (const key of STATE_KEYS) out[key] = a[key] + (b[key] - a[key]) * alpha;
    // A rotation and its negative are the same; pick the near one, then fix the length.
    const sign = a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw < 0 ? -1 : 1;
    out.qx = a.qx + (b.qx * sign - a.qx) * alpha;
    out.qy = a.qy + (b.qy * sign - a.qy) * alpha;
    out.qz = a.qz + (b.qz * sign - a.qz) * alpha;
    out.qw = a.qw + (b.qw * sign - a.qw) * alpha;
    const length = Math.hypot(out.qx, out.qy, out.qz, out.qw);
    out.qx /= length; out.qy /= length; out.qz /= length; out.qw /= length;
    out.gear = b.gear;
  }

  // ---------------------------------------------------------------- measuring

  private readonly inertia = vec3();
  private readonly noShift = vec3();
  private readonly noTurn: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private lastMass = 0;

  private updateMass(): void {
    const { mass, turnInertia, rollInertia } = config.body;
    const key = mass + turnInertia * 1e4 + rollInertia * 1e8;
    if (key === this.lastMass) return;
    this.lastMass = key;
    // Turning and pitching are equally hard, so leaning does not change either.
    set(this.inertia, turnInertia, turnInertia, rollInertia);
    this.body.setAdditionalMassProperties(mass, this.noShift, this.inertia, this.noTurn, true);
  }

  private updateAxes(): void {
    rotate(this.forward, this.q, 0, 0, -1);
    rotate(this.up, this.q, 0, 1, 0);
    const { forward, levelRight, levelUp } = this;
    if (Math.abs(forward.y) < 0.995) normalize(set(levelRight, -forward.z, 0, forward.x));
    cross(levelUp, levelRight, forward);
  }

  /** Finds how far each wheel is pressed into its suspension, and on what. */
  private measureWheels(dt: number): void {
    const { wheelbase, frontWheelRadius, rearWheelRadius } = config.body;
    this.front.offset = wheelbase / 2;
    this.front.radius = frontWheelRadius;
    this.rear.offset = -wheelbase / 2;
    this.rear.radius = rearWheelRadius;
    this.measureWheel(this.front, dt);
    this.measureWheel(this.rear, dt);
  }

  private measureWheel(wheel: Wheel, dt: number): void {
    const { p, up, forward, levelRight, w, v } = this;
    const { heightAt } = this.place;
    const r = wheel.radius;
    // Wheel centre with the suspension fully stretched.
    const hang = -(config.body.centreOfMassHeight + sag(GRAVITY) - r);
    const cx = p.x + forward.x * wheel.offset + up.x * hang;
    const cy = p.y + forward.y * wheel.offset + up.y * hang;
    const cz = p.z + forward.z * wheel.offset + up.z * hang;

    // Ground under the wheel, a little ahead, behind and to each side.
    const reach = r * 0.6;
    const flat = Math.hypot(forward.x, forward.z) || 1;
    const fx = forward.x / flat;
    const fz = forward.z / flat;
    const bx = cx - up.x * r;
    const bz = cz - up.z * r;
    const middle = heightAt(bx, bz);
    const ahead = heightAt(bx + fx * reach, bz + fz * reach);
    const behind = heightAt(bx - fx * reach, bz - fz * reach);
    const right = heightAt(bx + levelRight.x * 0.15, bz + levelRight.z * 0.15);
    const left = heightAt(bx - levelRight.x * 0.15, bz - levelRight.z * 0.15);
    const slopeAlong = clamp((ahead - behind) / (2 * reach), -2, 2);
    const slopeAcross = clamp((right - left) / 0.3, -2, 2);
    const n = wheel.normal;
    normalize(set(n, -slopeAlong * fx - slopeAcross * levelRight.x, 1, -slopeAlong * fz - slopeAcross * levelRight.z));

    // The deepest of three points on the round tyre, so it rolls over bumps like a wheel.
    const facing = dot(up, n);
    const rim = Math.sqrt(r * r - reach * reach);
    const lean = Math.max(0, up.y);
    const depth = Math.max(middle - (cy - r * lean), ahead - (cy + forward.y * reach - rim * lean),
      behind - (cy - forward.y * reach - rim * lean));
    // Useless once the bike lies on its side; the body points take over then.
    const compression = facing > 0.3 ? (depth * n.y) / facing : -1;
    wheel.previousCompression = dt > 0 ? wheel.compression : compression;
    wheel.compression = compression;

    const speed = dt > 0 ? clamp((compression - wheel.previousCompression) / dt, -MAX_SUSPENSION_SPEED, MAX_SUSPENSION_SPEED) : 0;
    wheel.load = suspensionForce(compression, speed) * Math.max(0, facing);
    this.place.surfaceAt(bx, bz, wheel.surface);

    const height = hang + Math.max(0, compression) - r;
    set(wheel.arm, forward.x * wheel.offset + up.x * height, forward.y * wheel.offset + up.y * height,
      forward.z * wheel.offset + up.z * height);
    normalize(addScaled(set(wheel.along, forward.x, forward.y, forward.z), n, -dot(forward, n)));
    cross(wheel.side, wheel.along, n);
    // Speed of the contact point. Leaning swings the tyre sideways without scrubbing it.
    const roll = dot(w, forward);
    set(this.a, w.x - forward.x * roll, w.y - forward.y * roll, w.z - forward.z * roll);
    cross(this.b, this.a, wheel.arm);
    addScaled(this.b, v, 1);
    wheel.alongSpeed = dot(this.b, wheel.along);
    wheel.sideSpeed = dot(this.b, wheel.side);
  }

  private checkLanding(dt: number): CrashReason {
    this.grounded = this.front.load > 0 || this.rear.load > 0;
    if (!this.grounded) {
      this.airTime += dt;
      return '';
    }
    const wheel = this.front.load > this.rear.load ? this.front : this.rear;
    const wasAirborne = this.airTime;
    this.airTime = 0;
    if (wasAirborne > 0.05) {
      const into = Math.max(0, -dot(this.v, wheel.normal));
      this.impact = Math.max(this.impact, into);
      if (wasAirborne > MIN_AIR_SECONDS) {
        const reason = landingCrash(dot(this.up, wheel.normal), into);
        if (reason) return reason;
      }
    }
    return leanCrash(Math.atan2(dot(this.up, this.levelRight), dot(this.up, this.levelUp)) - this.groundTilt());
  }

  /** Sideways slope under the bike, as the lean that would stand square to it. */
  private groundTilt(): number {
    const { front, rear, levelRight, levelUp } = this;
    const total = front.load + rear.load;
    if (total <= 0) return 0;
    set(this.c, 0, 0, 0);
    addScaled(this.c, front.normal, front.load / total);
    addScaled(this.c, rear.normal, rear.load / total);
    return Math.atan2(dot(this.c, levelRight), dot(this.c, levelUp));
  }

  // ---------------------------------------------------------------- riding

  private rideForces(controls: Controls, dt: number): void {
    const { forward, up, levelRight, levelUp, w, v, front, rear, torque } = this;
    const { mass, turnInertia, rollInertia, riderShift } = config.body;
    const lean = Math.atan2(dot(up, levelRight), dot(up, levelUp));
    const speed = Math.max(0, front.load > rear.load ? front.alongSpeed : rear.alongSpeed);

    addScaled(this.force, front.normal, front.load);
    addScaled(this.force, rear.normal, rear.load);
    addScaled(torque, cross(this.a, front.arm, front.normal), front.load);
    addScaled(torque, cross(this.a, rear.arm, rear.normal), rear.load);

    // How far the nose is up compared with the ground, for wheelies and lifting the back.
    const under = this.grounded ? (front.load > 0 ? front : rear) : rear;
    const noseUp = Math.asin(clamp(dot(forward, under.normal), -1, 1));

    const rearSide = this.driveRear(controls, noseUp, dt);
    const frontAlong = this.brakeFront(controls, noseUp);

    if (this.grounded) {
      this.steer(controls, speed, lean, rearSide, frontAlong, dt);
      // Rider leaning forward puts weight on the front wheel.
      addScaled(torque, levelRight, -controls.lean * riderShift * mass * GRAVITY);
      if (front.load <= 0 || rear.load <= 0) {
        // On one wheel the rider balances, so a wheelie does not turn into a backflip.
        const past = noseUp - clamp(noseUp, -10 * TO_RAD, 10 * TO_RAD);
        const push = -30 * past - 7 * dot(w, levelRight);
        addScaled(torque, levelRight, turnInertia * config.body.balanceHelp * push);
      }
    } else {
      this.airControl(controls, turnInertia, dt);
    }

    // The lean is ours alone: drop whatever the other forces do to it.
    addScaled(torque, forward, -dot(torque, forward));
    const across = this.wind.x * levelRight.x + this.wind.z * levelRight.z;
    const gust = across * config.weather.windLeanDeg * TO_RAD * clamp(speed / 6, 0, 1);
    const target = this.targetLean(controls, speed) + gust;
    const { leanSeconds, leanSlowdownAtSpeed } = config.steering;
    let seconds = leanSeconds * (1 + leanSlowdownAtSpeed * clamp(speed / 34, 0, 1));
    if (!this.grounded) seconds *= 2.5;
    // A critically damped spring gets 95% of the way in 4.74 / stiffness seconds.
    const k = 4.74 / Math.max(0.05, seconds);
    const rollRate = dot(w, forward);
    addScaled(torque, forward, rollInertia * (k * k * (target - lean) - 2 * k * rollRate));

    const along = dot(v, rear.along);
    const sideways = dot(v, rear.side);
    const angle = Math.hypot(along, sideways) > 1.5 ? Math.atan2(sideways, Math.max(0.1, along)) : 0;
    this.slideAngle = angle;
  }

  private targetLean(controls: Controls, speed: number): number {
    const { maxLeanDeg, leanBeyondGrip, slowSpeed } = config.steering;
    if (!this.grounded) return this.landingLean + controls.steer * config.air.maxLeanDeg * TO_RAD;
    const { front, rear } = this;
    const total = front.load + rear.load;
    const grip = (front.surface.grip * front.load + rear.surface.grip * rear.load) / total;
    // Braking uses up grip, so the bike stands up.
    const braking = controls.frontBrake * config.brakes.frontSkill;
    const hold = Math.atan(leanBeyondGrip * grip * Math.sqrt(1 - braking * braking * 0.9));
    const tilt = this.groundTilt();
    const wanted = controls.steer * maxLeanDeg * TO_RAD;
    const target = clamp(wanted, Math.min(0, tilt - hold), Math.max(0, tilt + hold));
    // Walking pace: only as much lean as the tight turn needs.
    const slowTurn = speed * speed * Math.tan(Math.abs(controls.steer) * config.steering.slowSteerDeg * TO_RAD) / config.body.wheelbase;
    const slowLean = Math.min(Math.abs(target), Math.atan(slowTurn / GRAVITY));
    const blend = smooth((speed - slowSpeed * 0.5) / slowSpeed);
    return target * blend + Math.sign(target) * slowLean * (1 - blend);
  }

  /** Engine, rear brake and rear tyre. Returns the sideways force of the tyre. */
  private driveRear(controls: Controls, noseUp: number, dt: number): number {
    const { rear, engine } = this;
    const t = config.tyres;
    const r = rear.radius;
    const reference = Math.max(Math.abs(rear.alongSpeed), SLOW);
    const spinning = (rear.spin * r - rear.alongSpeed) / reference;

    // The rider's hand: ease off when the wheel spins too much or the front comes up.
    const spinShare = spinning / (t.wheelspinLimit * this.slipperiness());
    const wheelie = smooth((noseUp - 12 * TO_RAD) / (18 * TO_RAD));
    const power = rear.load > 0 ? (1 - smooth((spinShare - 0.7) / 0.6)) * (1 - wheelie) : 1;
    const clutchIn = controls.rearBrake > 0.3;
    engine.update(controls.throttle, power, rear.spin, Math.max(0, rear.alongSpeed) / r, rear.load > 0,
      clutchIn, controls.shiftUp, controls.shiftDown, dt);

    const limit = rear.surface.grip * rear.load;
    const slipAlong = spinning / t.peakSlipRatio;
    const slipSide = rear.sideSpeed / reference / Math.tan(t.peakSlipDeg * TO_RAD);
    const slip = Math.hypot(slipAlong, slipSide);
    // Force per unit of slip. Both directions share one limit.
    const perSlip = limit * (slip > 1e-4 ? gripCurve(slip) / slip : 1.5);
    // Never more than the tyre could use to stop the bike in a couple of steps.
    const most = (0.25 * config.body.mass) / dt;
    const alongPerSpeed = Math.min(most, perSlip / t.peakSlipRatio / reference);
    const sidePerSpeed = Math.min(most, perSlip / Math.tan(t.peakSlipDeg * TO_RAD) / reference);

    // The wheel is light and the tyre is strong, so solve for the new spin instead of guessing.
    const inertia = engine.wheelInertia;
    const next = ((inertia * rear.spin) / dt + engine.wheelTorque + r * alongPerSpeed * rear.alongSpeed)
      / (inertia / dt + r * r * alongPerSpeed);
    const brakeChange = (controls.rearBrake * config.brakes.rearForce * r) / (inertia / dt + r * r * alongPerSpeed);
    rear.spin = Math.abs(next) <= brakeChange ? 0 : next - Math.sign(next) * brakeChange;
    rear.slip = rear.load > 0 ? slip : 0;
    this.surfaceName = rear.surface.name;

    const alongForce = clamp(alongPerSpeed * (rear.spin * r - rear.alongSpeed), -limit, limit);
    const sideForce = -sidePerSpeed * rear.sideSpeed;
    this.push(rear, rear.along, alongForce + this.rolling(rear));
    this.push(rear, rear.side, sideForce);
    return sideForce;
  }

  /** 1 on packed dirt, higher on slippery ground, where the bike spins and slides more. */
  private slipperiness(): number {
    return Math.sqrt(config.grip.packed / Math.max(0.1, this.rear.surface.grip));
  }

  private rolling(wheel: Wheel): number {
    // Ploughing through mud and water takes speed. Without this, a stopped bike could never leave a puddle.
    const ploughing = clamp(Math.abs(wheel.alongSpeed) / config.drag.fullAtSpeed, 0.3, 1);
    const most = wheel.surface.drag * wheel.load * ploughing;
    return -clamp(wheel.alongSpeed * 0.2 * config.body.mass / PHYSICS_DT, -most, most);
  }

  /** Returns the braking force along the ground (negative while rolling forward). */
  private brakeFront(controls: Controls, noseUp: number): number {
    const { front } = this;
    const b = config.brakes;
    // The rider lets go before the back wheel comes over.
    const lifted = this.rear.load > 0 ? 0 : smooth((-noseUp - 6 * TO_RAD) / (12 * TO_RAD));
    const most = Math.min(controls.frontBrake * b.frontForce, b.frontSkill * front.surface.grip * front.load) * (1 - lifted);
    // Fades out close to zero speed, so a stopped bike does not shake.
    const force = -clamp((front.alongSpeed * 0.4 * config.body.mass) / PHYSICS_DT, -most, most);
    front.spin = front.alongSpeed / front.radius;
    this.push(front, front.along, force + this.rolling(front));
    return force;
  }

  /** Turns the lean into a turn rate, as far as the front tyre can deliver it. */
  private steer(controls: Controls, speed: number, lean: number, rearSide: number, frontAlong: number, dt: number): void {
    const { front, w, rear, torque } = this;
    const s = config.steering;
    const { turnInertia, wheelbase } = config.body;
    const wheel = front.load > 0 ? front : rear;

    const leaning = (-GRAVITY * Math.tan(clamp(lean, -1.2, 1.2))) / Math.max(speed, 1);
    const direct = (-speed * Math.tan(controls.steer * s.slowSteerDeg * TO_RAD)) / wheelbase;
    const blend = smooth((speed - s.slowSpeed * 0.5) / s.slowSpeed);
    let wanted = direct + (leaning - direct) * blend;

    // Past the chosen slide angle the rider steers back into the slide.
    const limit = config.tyres.slideAngleDeg * TO_RAD * this.slipperiness();
    const past = Math.abs(this.slideAngle) - limit;
    if (past > 0) wanted -= Math.sign(this.slideAngle) * past * config.tyres.slideHelp;

    const rate = dot(w, wheel.normal);
    const needed = (turnInertia * (wanted - rate)) / Math.max(dt * 2, s.turnSeconds);
    const half = wheelbase / 2;
    // Turning force: a push to the right in front turns right, which is negative.
    const total = front.surface.grip * front.load;
    let frontSide = 0;
    if (total > 0) {
      const spare = Math.sqrt(Math.max(0, total * total - frontAlong * frontAlong));
      const ask = clamp(rearSide - needed / half, -spare, spare);
      // Which way must the wheel point to push that hard?
      const travel = Math.atan2(front.sideSpeed, Math.max(Math.abs(front.alongSpeed), SLOW));
      const peak = config.tyres.peakSlipDeg * TO_RAD;
      const lock = s.handlebarLimitDeg * TO_RAD;
      const angle = clamp(travel + slipForGrip(ask / total) * peak, -lock, lock);
      const slip = (angle - travel) / peak;
      frontSide = clamp(Math.sign(slip) * gripCurve(Math.abs(slip)) * total, -spare, spare);
      front.slip = Math.hypot(slip, frontAlong / total);
      this.handlebar += (angle - this.handlebar) * (1 - Math.exp(-dt / 0.04));
      // The force acts across the wheel, so a turned wheel also slows the bike a little.
      this.push(front, front.side, frontSide * Math.cos(angle));
      this.push(front, front.along, -Math.abs(frontSide * Math.sin(angle)) * 0.5);
    } else {
      front.slip = 0;
    }

    // The rider's body helps when the front wheel is light or already sliding.
    const missing = needed - (rearSide - frontSide) * half;
    const most = turnInertia * 9;
    addScaled(torque, wheel.normal, clamp(missing * s.riderTurnHelp, -most, most));
  }

  private airControl(controls: Controls, inertia: number, dt: number): void {
    const { w, v, forward, levelRight, levelUp, torque } = this;
    const a = config.air;
    this.predictLanding();
    const rate = dot(w, levelRight);
    const pitch = Math.asin(clamp(forward.y, -1, 1));
    const help = a.landingHelp * (1 - Math.abs(controls.lean));
    const turn = -controls.lean * a.riderPitch + controls.throttle * a.throttlePitch - controls.rearBrake * a.brakePitch
      - a.pitchDamping * rate + help * (16 * (this.landingPitch - pitch) - 4 * rate);
    addScaled(torque, levelRight, inertia * turn);

    // Settles any spin, and lines the wheels up with the direction of travel.
    const flat = Math.hypot(v.x, v.z);
    const drift = flat > 2 ? Math.atan2(v.x * levelRight.x + v.z * levelRight.z, Math.max(0.1, v.x * forward.x + v.z * forward.z)) : 0;
    addScaled(torque, levelUp, inertia * (-3 * dot(w, levelUp) - help * 8 * drift));
    this.handlebar *= Math.exp(-dt * 6);
    this.front.slip = 0;
  }

  /** Follows the flight ahead to the ground and remembers the slope there. */
  private predictLanding(): void {
    const { p, v, levelRight } = this;
    const { heightAt } = this.place;
    const stepSeconds = 0.05;
    const below = config.body.centreOfMassHeight;
    for (let i = 1; i <= 50; i++) {
      const t = i * stepSeconds;
      const x = p.x + v.x * t;
      const z = p.z + v.z * t;
      const ground = heightAt(x, z);
      if (p.y + v.y * t - 0.5 * GRAVITY * t * t - below > ground) continue;
      const fx = levelRight.z;
      const fz = -levelRight.x;
      this.landingPitch = Math.atan((heightAt(x + fx * 0.7, z + fz * 0.7) - heightAt(x - fx * 0.7, z - fz * 0.7)) / 1.4);
      const across = heightAt(x + levelRight.x * 0.4, z + levelRight.z * 0.4) - heightAt(x - levelRight.x * 0.4, z - levelRight.z * 0.4);
      this.landingLean = clamp(-Math.atan(across / 0.8), -0.6, 0.6) * config.air.landingHelp;
      return;
    }
  }

  /** Adds a force at a wheel's contact point. */
  private push(wheel: Wheel, direction: Vec3, amount: number): void {
    addScaled(this.force, direction, amount);
    // The arm is shortened along the slope's up, which softens weight shift but not turning.
    const height = dot(wheel.arm, wheel.normal) * (1 - config.body.weightShift);
    set(this.b, wheel.arm.x, wheel.arm.y, wheel.arm.z);
    addScaled(this.b, wheel.normal, -height);
    // While leaning the tyre is beside the centre of mass. Ignored, or the throttle would steer.
    addScaled(this.b, wheel.side, -dot(this.b, wheel.side));
    addScaled(this.torque, cross(this.a, this.b, direction), amount);
  }

  // ---------------------------------------------------------------- touching things

  /** Pushes body parts out of the ground. Returns true when the rider is one of them. */
  private touchGround(points: typeof BODY_POINTS, friction: number): boolean {
    const { p, q, v, w } = this;
    const { heightAt } = this.place;
    let riderHit = false;
    for (let i = 0; i < points.length; i++) {
      const point = points[i]!;
      const arm = rotate(this.a, q, point[0], point[1], -point[2]);
      const x = p.x + arm.x;
      const z = p.z + arm.z;
      const ground = heightAt(x, z);
      const depth = ground - (p.y + arm.y);
      if (depth <= 0) continue;
      if (i >= FIRST_RIDER_POINT) riderHit = true;
      const n = normalize(set(this.b, -(heightAt(x + 0.1, z) - ground) / 0.1, 1, -(heightAt(x, z + 0.1) - ground) / 0.1));
      const velocity = addScaled(cross(this.c, w, arm), v, 1);
      const into = dot(velocity, n);
      const push = clamp(GROUND_STIFFNESS * depth * n.y - GROUND_DAMPING * into, 0, 40000);
      addScaled(velocity, n, -into);
      const sliding = Math.hypot(velocity.x, velocity.y, velocity.z);
      const drag = Math.min(friction * push, sliding * 1500) / Math.max(sliding, 1e-6);
      // Total force at this point, reusing n.
      set(n, n.x * push - velocity.x * drag, n.y * push - velocity.y * drag, n.z * push - velocity.z * drag);
      addScaled(this.force, n, 1);
      addScaled(this.torque, cross(this.c, arm, n), 1);
    }
    return riderHit;
  }

  private slideWreck(): void {
    this.touchGround(WRECK_POINTS, 0.6);
    addScaled(this.torque, this.w, -30);
    this.engine.rpm += (config.engine.idleRpm - this.engine.rpm) * 0.03;
    this.rear.spin *= 0.98;
    this.front.load = 0;
    this.rear.load = 0;
    this.front.slip = 0;
    this.rear.slip = 0;
  }

  /** Last line of defence: the centre of the bike can never be under the ground. */
  private keepAboveGround(): void {
    const { p, v } = this;
    const lowest = this.place.heightAt(p.x, p.z) + 0.15;
    if (p.y >= lowest) return;
    p.y = lowest;
    if (v.y < 0) v.y = 0;
    this.body.setTranslation(p, true);
    this.body.setLinvel(v, true);
  }

  /** Runs when the bike first touches a solid object. `v` still holds the speed before it. */
  private readonly onHit = (first: number, second: number, started: boolean): void => {
    if (!started) return;
    const mine = this.colliders.find((c) => c.handle === first || c.handle === second);
    const other = this.world.getCollider(mine?.handle === first ? second : first);
    if (!mine || !other) return;
    this.world.contactPair(mine, other, (manifold) => {
      const n = manifold.normal();
      this.hitSpeed = Math.max(this.hitSpeed, Math.abs(dot(this.v, n)));
    });
  };

  private crash(reason: CrashReason): void {
    this.crashed = true;
    this.crashes++;
    this.crashReason = reason;
    this.crashSeconds = 0;
    const eye = rotate(this.a, this.q, 0, config.body.eyeHeight - config.body.centreOfMassHeight, 0);
    const lean = Math.sign(dot(this.up, this.levelRight)) || 1;
    const c = this.current;
    this.tumble.start(this.p.x + eye.x, this.p.y + eye.y, this.p.z + eye.z, c.vx, c.vy, c.vz, lean);
  }

  private passCheckpoints(): void {
    const { checkpoints, ordered } = this.place;
    const radius = this.place.checkpointRadius ?? config.crash.checkpointRadius;
    if (ordered) {
      // Riding wide past one does not block the ones after it.
      for (let i = this.checkpoint + 1; i <= this.checkpoint + 2 && i < checkpoints.length; i++) {
        const next = checkpoints[i]!;
        if (Math.hypot(this.p.x - next.x, this.p.z - next.z) < radius) this.checkpoint = i;
      }
      return;
    }
    for (let i = 0; i < checkpoints.length; i++) {
      const spot = checkpoints[i]!;
      if (Math.hypot(this.p.x - spot.x, this.p.z - spot.z) < radius) this.checkpoint = i;
    }
  }

  private isFinite(): boolean {
    const { p, q, v, w } = this;
    return Number.isFinite(p.x + p.y + p.z + q.x + q.y + q.z + q.w + v.x + v.y + v.z + w.x + w.y + w.z + this.rear.spin);
  }

  private saveState(throttle: number): void {
    const { current: s, p, q, v, front, rear, forward, up, levelRight, levelUp, tumble } = this;
    s.x = p.x; s.y = p.y; s.z = p.z;
    s.qx = q.x; s.qy = q.y; s.qz = q.z; s.qw = q.w;
    s.vx = v.x; s.vy = v.y; s.vz = v.z;
    s.speed = dot(v, forward);
    s.lean = Math.atan2(dot(up, levelRight), dot(up, levelUp));
    s.pitch = Math.asin(clamp(forward.y, -1, 1));
    s.turnRate = dot(this.w, levelUp);
    s.slideAngle = this.grounded && !this.crashed ? this.slideAngle : 0;
    s.handlebar = this.handlebar;
    s.frontCompression = Math.max(0, front.compression);
    s.rearCompression = Math.max(0, rear.compression);
    s.frontLoad = front.load; s.rearLoad = rear.load;
    s.frontSlip = front.slip; s.rearSlip = rear.slip;
    s.frontSpin = front.spin; s.rearSpin = rear.spin;
    s.rpm = this.engine.rpm;
    s.gear = this.engine.gear;
    s.throttle = throttle;
    s.airTime = this.airTime;
    s.impact = this.impact;
    s.headX = tumble.x; s.headY = tumble.y; s.headZ = tumble.z;
    s.headPitch = tumble.pitch; s.headRoll = tumble.roll;
  }
}
