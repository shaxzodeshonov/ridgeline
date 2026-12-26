import { Euler, PerspectiveCamera, Quaternion, Vector3 } from 'three/webgpu';
import type { BikeState } from '../bike/physics.ts';
import { config } from '../core/config.ts';
import { clamp } from '../core/vec.ts';

const TO_RAD = Math.PI / 180;
/** Field of view is given for this screen shape. */
const REFERENCE_ASPECT = 16 / 9;
const TOP_SPEED = 34;
/** The neck never stretches further than this, however hard the landing. */
const NECK_LIMIT = 0.13;
const MAX_FRAME = 0.05;

/** Follows a target like a damped spring. */
class Spring {
  value = 0;
  private speed = 0;

  snap(value: number): void {
    this.value = value;
    this.speed = 0;
  }

  /** A sudden change of speed, such as a landing. */
  kick(speed: number): void {
    this.speed += speed;
  }

  /** The exact solution for critical damping, so any frame rate gives the same motion. */
  follow(target: number, hz: number, dt: number): void {
    const w = hz * Math.PI * 2;
    const away = this.value - target;
    const keep = Math.exp(-w * dt);
    const push = this.speed + w * away;
    this.value = target + (away + push * dt) * keep;
    this.speed = (this.speed - w * push * dt) * keep;
  }
}

/** The rider's eyes. */
export class RiderCamera {
  readonly camera = new PerspectiveCamera(60, REFERENCE_ASPECT, 0.08, 3000);
  private readonly roll = new Spring();
  private readonly pitch = new Spring();
  private readonly look = new Spring();
  /** Head height compared with sitting still on the bike. Only jolts move it, not steady climbing. */
  private readonly neck = new Spring();
  private lastRise = 0;
  private readonly fov = new Spring();
  private heading = 0;
  private rough = 0;
  private lastSquash = 0;
  private time = 0;
  private fresh = true;

  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly turn = new Quaternion();
  private readonly offset = new Vector3();

  /** The same start every time, for screenshots. */
  reset(): void {
    this.time = 0;
    this.fresh = true;
  }

  /** Call after a restart, so the view does not swing across the field. */
  snap(): void {
    this.fresh = true;
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  update(state: BikeState, crashed: boolean, seconds: number): void {
    const c = config.camera;
    const comfort = config.comfort;
    const dt = Math.min(MAX_FRAME, seconds);
    this.time += dt;
    const free = 1 - comfort.horizonLock;

    const fx = -2 * (state.qx * state.qz + state.qw * state.qy);
    const fz = -(1 - 2 * (state.qx * state.qx + state.qy * state.qy));
    if (!crashed && Math.hypot(fx, fz) > 0.1) this.heading = Math.atan2(-fx, -fz);

    const roll = state.lean * c.leanFollow * free;
    const pitch = state.pitch * c.pitchFollow * free;
    const look = -clamp(state.lean / (config.steering.maxLeanDeg * TO_RAD), -1, 1) * c.lookIntoCornerDeg * TO_RAD;
    const fov = comfort.fieldOfView + c.speedFov * clamp(state.speed / TOP_SPEED, 0, 1);
    if (this.fresh) {
      this.fresh = false;
      this.roll.snap(roll);
      this.pitch.snap(pitch);
      this.look.snap(look);
      this.neck.snap(0);
      this.lastRise = state.vy;
      this.fov.snap(fov);
      this.rough = 0;
      this.lastSquash = state.frontCompression;
    } else {
      this.roll.follow(roll, c.neckHz, dt);
      this.pitch.follow(pitch, c.neckHz, dt);
      this.look.follow(look, 1.5, dt);
      this.neck.kick(this.lastRise - state.vy);
      this.lastRise = state.vy;
      this.neck.follow(0, c.neckHz, dt);
      this.fov.follow(fov, 1, dt);
    }
    this.neck.value = clamp(this.neck.value, -NECK_LIMIT, NECK_LIMIT);

    // Three kinds of shake: engine, rough ground and hard landings.
    const squashSpeed = dt > 0 ? Math.abs(state.frontCompression - this.lastSquash) / dt : 0;
    this.lastSquash = state.frontCompression;
    this.rough += (Math.min(1, squashSpeed / 1.5) - this.rough) * (1 - Math.exp(-dt * 12));
    const t = this.time;
    const amount = crashed ? 0 : comfort.cameraShake;
    const engine = c.engineShake * (state.rpm / config.engine.limitRpm) * amount;
    const ground = c.groundShake * this.rough * amount;
    const landing = c.landingShake * (state.impact / config.crash.landingSpeed) * amount;
    const shakeX = engine * Math.sin(t * 173) + ground * Math.sin(t * 61 + 1);
    const shakeY = engine * Math.sin(t * 211 + 2) + ground * Math.sin(t * 73) - landing * (1 + 0.5 * Math.sin(t * 47));
    const shakeTurn = (ground * Math.sin(t * 41) + landing * Math.sin(t * 37)) * 0.5;

    const { camera, euler, offset } = this;
    if (crashed) {
      camera.position.set(state.headX, state.headY, state.headZ);
      euler.set(state.headPitch * free, this.heading, -state.headRoll * free);
      camera.quaternion.setFromEuler(euler);
    } else {
      // The head moves with the bike's full pitch, so the handlebars keep their distance.
      euler.set(state.pitch, this.heading, -this.roll.value);
      this.turn.setFromEuler(euler);
      offset.set(shakeX, config.body.eyeHeight - config.body.centreOfMassHeight + shakeY, 0.05).applyQuaternion(this.turn);
      camera.position.set(state.x + offset.x, state.y + this.neck.value + offset.y, state.z + offset.z);
      euler.set(this.pitch.value - c.lookDownDeg * TO_RAD + shakeTurn, this.heading + this.look.value, -this.roll.value + shakeTurn);
      camera.quaternion.setFromEuler(euler);
    }

    const vertical = (2 * Math.atan(Math.tan((this.fov.value * TO_RAD) / 2) / REFERENCE_ASPECT)) / TO_RAD;
    if (Math.abs(camera.fov - vertical) > 0.01) {
      camera.fov = vertical;
      camera.updateProjectionMatrix();
    }
  }
}
