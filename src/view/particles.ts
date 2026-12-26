import {
  DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshStandardNodeMaterial, NormalBlending, PlaneGeometry,
} from 'three/webgpu';
import { attribute, cameraWorldMatrix, float, mix, positionLocal, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import type { BikeState } from '../bike/physics.ts';
import { config } from '../core/config.ts';
import { Rng } from '../core/rng.ts';
import { clamp } from '../core/vec.ts';
import type { SurfaceName } from '../world/surfaces.ts';
import { look } from './look.ts';
import { still } from './still.ts';

const MOST = 900;
/** Kinds: lumps fly and fall, dust hangs and grows, drops are thin and wet. */
const LUMP = 0;
const DUST = 1;
const DROP = 2;

interface Throw { lumps: number; dust: number; drops: number; r: number; g: number; b: number }
const THROWS: Record<SurfaceName, Throw> = {
  packed: { lumps: 0.5, dust: 1, drops: 0, r: 0.42, g: 0.28, b: 0.19 },
  loose: { lumps: 1, dust: 1.2, drops: 0, r: 0.3, g: 0.19, b: 0.12 },
  mud: { lumps: 1.5, dust: 0, drops: 0.6, r: 0.09, g: 0.06, b: 0.04 },
  rock: { lumps: 0.25, dust: 0.45, drops: 0, r: 0.35, g: 0.33, b: 0.31 },
  roots: { lumps: 0.6, dust: 0.4, drops: 0, r: 0.16, g: 0.11, b: 0.07 },
  puddle: { lumps: 0.1, dust: 0, drops: 2.4, r: 0.25, g: 0.24, b: 0.22 },
};

/** Dirt, dust and water thrown up by the wheels. One draw call for all of it. */
export class Particles {
  readonly mesh: Mesh;
  private readonly x = new Float32Array(MOST);
  private readonly y = new Float32Array(MOST);
  private readonly z = new Float32Array(MOST);
  private readonly vx = new Float32Array(MOST);
  private readonly vy = new Float32Array(MOST);
  private readonly vz = new Float32Array(MOST);
  private readonly age = new Float32Array(MOST).fill(99);
  private readonly life = new Float32Array(MOST).fill(1);
  private readonly size = new Float32Array(MOST);
  private readonly kind = new Uint8Array(MOST);
  private readonly place: InstancedBufferAttribute;
  private readonly paint: InstancedBufferAttribute;
  private rng = new Rng(31);
  private next = 0;
  private owedRear = 0;
  private owedFront = 0;
  private owedDust = 0;
  private lastImpact = 0;
  private lastSurface: SurfaceName = 'packed';
  private readonly heightAt: (x: number, z: number) => number;

  constructor(heightAt: (x: number, z: number) => number) {
    this.heightAt = heightAt;
    const plane = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = plane.index;
    for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, plane.getAttribute(name));
    this.place = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
    this.paint = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
    this.place.setUsage(DynamicDrawUsage);
    this.paint.setUsage(DynamicDrawUsage);
    g.setAttribute('place', this.place);
    g.setAttribute('paint', this.paint);
    g.instanceCount = MOST;
    const m = new MeshStandardNodeMaterial({ transparent: true, depthWrite: false, blending: NormalBlending, roughness: 1, metalness: 0 });
    const place = attribute<'vec4'>('place', 'vec4');
    const paint = attribute<'vec4'>('paint', 'vec4');
    // Turned towards the camera.
    m.positionNode = still(() => {
      const right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz;
      const up = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
      return place.xyz.add(right.mul(positionLocal.x).add(up.mul(positionLocal.y)).mul(place.w));
    });
    const tint = varying(paint);
    const r = uv().sub(0.5).length().mul(2);
    // Alpha above 1 means a hard lump, below 1 soft dust.
    const hard = tint.a.step(1);
    const ragged = uv().mul(vec2(9, 7)).sin().dot(vec2(0.11, 0.13));
    const soft = r.oneMinus().clamp(0, 1).pow(1.6);
    m.colorNode = vec4(tint.rgb.mul(look.wetness.mul(-0.3).add(1)), 1);
    m.opacityNode = mix(soft.mul(tint.a), float(0.8).step(r.add(ragged)), hard);
    m.normalNode = vec3(0, 0.6, 0.8).normalize();
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** Forgets everything, for a restart. */
  clear(): void {
    this.age.fill(99);
    this.rng = new Rng(31);
    this.next = 0;
    this.owedRear = this.owedFront = this.owedDust = this.lastImpact = 0;
  }

  private add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number): void {
    const i = this.next;
    this.next = (this.next + 1) % MOST;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
    this.kind[i] = kind;
    const t = THROWS[this.lastSurface];
    const shade = this.rng.range(0.75, 1.25);
    this.paint.setXYZW(i, t.r * shade, t.g * shade, t.b * shade, 0);
  }

  update(state: BikeState, surface: SurfaceName, grounded: boolean, wetness: number, seconds: number): void {
    const dt = Math.min(0.05, seconds);
    const { rng } = this;
    if (surface !== this.lastSurface) this.lastSurface = surface;
    const t = THROWS[surface];
    const amount = config.picture.particles;
    const fx = -2 * (state.qx * state.qz + state.qw * state.qy);
    const fz = -(1 - 2 * (state.qx * state.qx + state.qy * state.qy));
    const flat = Math.hypot(fx, fz) || 1;
    const [ax, az] = [fx / flat, fz / flat];
    const speed = Math.max(0, state.speed);
    const spinning = Math.max(0, state.rearSpin * config.body.rearWheelRadius - speed);
    const dry = 1 - wetness;

    if (grounded && dt > 0) {
      const base = config.body.wheelbase / 2;
      const [rx, rz] = [state.x - ax * base, state.z - az * base];
      const [wx, wz] = [state.x + ax * base, state.z + az * base];
      // The rear wheel throws dirt backwards, harder when it spins. The front sprays to the sides.
      this.owedRear += dt * amount * (t.lumps + t.drops) * (spinning * 14 + speed * 1.2 + Math.max(0, state.rearSlip - 0.8) * 22);
      this.owedFront += dt * amount * (t.lumps * 0.5 + t.drops * 2) * (speed * 1.8 + Math.max(0, state.frontSlip - 0.8) * 20);
      this.owedDust += dt * amount * t.dust * dry * (speed * 0.7 + spinning * 3 + Math.abs(state.slideAngle) * speed * 2.5);
      const wet = t.drops / (t.drops + t.lumps);
      for (; this.owedRear > 1; this.owedRear--) {
        const side = rng.range(-1, 1);
        const back = rng.range(0.15, 0.6) * (spinning + speed * 0.25);
        this.add(rng.next() < wet ? DROP : LUMP, rx + rng.range(-0.06, 0.06), this.heightAt(rx, rz) + 0.05, rz + rng.range(-0.06, 0.06),
          state.vx * 0.75 - ax * back - az * side * 1.2, rng.range(1, 2.2) + (spinning + speed) * rng.range(0.03, 0.16), state.vz * 0.75 - az * back + ax * side * 1.2,
          rng.range(0.5, 1), rng.range(0.012, 0.045));
      }
      for (; this.owedFront > 1; this.owedFront--) {
        const side = rng.next() < 0.5 ? -1 : 1;
        const out = rng.range(0.6, 1.6) + speed * rng.range(0.03, 0.13);
        this.add(rng.next() < wet ? DROP : LUMP, wx, this.heightAt(wx, wz) + 0.05, wz,
          state.vx * rng.range(0.8, 1.1) - az * side * out, rng.range(0.8, 1.7) + speed * rng.range(0.02, 0.12), state.vz * rng.range(0.8, 1.1) + ax * side * out,
          rng.range(0.4, 0.9), rng.range(0.01, 0.032));
      }
      for (; this.owedDust > 1; this.owedDust--) {
        this.add(DUST, rx - ax * 0.2, this.heightAt(rx, rz) + 0.12, rz - az * 0.2,
          state.vx * 0.3 + rng.range(-0.6, 0.6), rng.range(0.3, 1), state.vz * 0.3 + rng.range(-0.6, 0.6), rng.range(1.1, 2.4), rng.range(0.3, 0.6));
      }
    }
    // A hard landing throws up a ring of dirt.
    if (state.impact > this.lastImpact + 1.5 && state.impact > 2.5) {
      const count = Math.min(60, state.impact * 7 * amount);
      for (let i = 0; i < count; i++) {
        const a = rng.range(0, Math.PI * 2);
        const out = rng.range(0.8, 2.6);
        const isDust = rng.next() < 0.35 * dry * t.dust;
        this.add(isDust ? DUST : t.drops > 1 ? DROP : LUMP, state.x + Math.cos(a) * 0.4, this.heightAt(state.x, state.z) + 0.06, state.z + Math.sin(a) * 0.4,
          state.vx * 0.7 + Math.cos(a) * out, rng.range(0.6, 2.6), state.vz * 0.7 + Math.sin(a) * out, isDust ? rng.range(0.8, 1.8) : rng.range(0.5, 1), isDust ? 0.4 : rng.range(0.012, 0.04));
      }
    }
    this.lastImpact = state.impact;

    const wind = look.wind.value;
    for (let i = 0; i < MOST; i++) {
      const age = this.age[i]! + dt;
      this.age[i] = age;
      const left = 1 - age / this.life[i]!;
      if (left <= 0) {
        this.place.array[i * 4 + 3] = 0;
        continue;
      }
      const kind = this.kind[i]!;
      if (kind === DUST) {
        const drag = Math.exp(-dt * 2.2);
        this.vx[i] = wind.x * 0.5 + (this.vx[i]! - wind.x * 0.5) * drag;
        this.vz[i] = wind.y * 0.5 + (this.vz[i]! - wind.y * 0.5) * drag;
        this.vy[i] = 0.25 + (this.vy[i]! - 0.25) * drag;
      } else {
        this.vy[i]! -= 9.81 * dt;
        const drag = Math.exp(-dt * 0.5);
        this.vx[i]! *= drag;
        this.vz[i]! *= drag;
      }
      this.x[i]! += this.vx[i]! * dt;
      this.y[i]! += this.vy[i]! * dt;
      this.z[i]! += this.vz[i]! * dt;
      const grown = kind === DUST ? this.size[i]! * (1 + age * 2.6) : this.size[i]!;
      this.place.setXYZW(i, this.x[i]!, this.y[i]!, this.z[i]!, grown);
      this.paint.setW(i, kind === DUST ? 0.2 * left * clamp(age * 8, 0, 1) : kind === DROP ? 0.75 * clamp(left * 3, 0, 1) : 2);
    }
    this.place.needsUpdate = true;
    this.paint.needsUpdate = true;
  }
}
