import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, type Vector3 } from 'three/webgpu';
import { attribute, cameraProjectionMatrix, cameraViewMatrix, positionGeometry, texture, uv, vec3, vec4 } from 'three/tsl';
import type { BikeSim, BikeState } from '../bike/physics.ts';
import { Rng } from '../core/rng.ts';
import type { Weather } from '../weather/weather.ts';
import type { SurfaceName } from '../world/surfaces.ts';
import { puff } from './plantTextures.ts';

const COUNT = 700;
/** Colour, size, growth, life and weight for each kind of bit. */
interface Kind { r: number; g: number; b: number; alpha: number; size: number; grow: number; life: number; fall: number; drag: number }
const DUST: Kind = { r: 0.5, g: 0.38, b: 0.26, alpha: 0.2, size: 0.25, grow: 1.5, life: 1.5, fall: -0.15, drag: 1.8 };
const CLOD: Kind = { r: 0.12, g: 0.08, b: 0.05, alpha: 1, size: 0.035, grow: 0, life: 1.1, fall: 9.8, drag: 0.2 };
const MUD: Kind = { r: 0.055, g: 0.038, b: 0.024, alpha: 1, size: 0.045, grow: 0, life: 1.1, fall: 9.8, drag: 0.3 };
const WATER: Kind = { r: 0.5, g: 0.55, b: 0.6, alpha: 0.4, size: 0.07, grow: 0.35, life: 0.8, fall: 9.8, drag: 0.6 };
const THROWN: Record<SurfaceName, { kind: Kind; dust: number; rate: number }> = {
  packed: { kind: CLOD, dust: 1, rate: 0.6 }, loose: { kind: CLOD, dust: 1.2, rate: 1.4 }, mud: { kind: MUD, dust: 0, rate: 1.6 },
  rock: { kind: CLOD, dust: 0.3, rate: 0.35 }, roots: { kind: CLOD, dust: 0.3, rate: 0.6 }, puddle: { kind: WATER, dust: 0, rate: 3 },
};

/** Dirt, dust and water thrown up by the wheels. A fixed pool, so nothing is created while riding. */
export class Particles {
  readonly mesh: Mesh;
  private readonly spot = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private readonly tint = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private readonly speed = new Float32Array(COUNT * 3);
  private readonly age = new Float32Array(COUNT).fill(99);
  private readonly kinds: Kind[] = new Array<Kind>(COUNT).fill(DUST);
  private readonly rng = new Rng(77);
  private next = 0;
  private owed = 0;
  private owedDust = 0;
  private owedSplash = 0;

  constructor() {
    const geometry = new InstancedBufferGeometry();
    const plane = new PlaneGeometry(1, 1);
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.attributes.position!);
    geometry.setAttribute('uv', plane.attributes.uv!);
    geometry.setAttribute('spot', this.spot);
    geometry.setAttribute('tone', this.tint);
    geometry.instanceCount = COUNT;
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const spot = attribute<'vec4'>('spot', 'vec4');
    const tone = attribute<'vec4'>('tone', 'vec4');
    const view = cameraViewMatrix.mul(vec4(spot.xyz, 1));
    material.vertexNode = cameraProjectionMatrix.mul(vec4(view.xyz.add(vec3(positionGeometry.xy.mul(spot.w), 0)), 1));
    material.colorNode = tone.rgb;
    material.opacityNode = texture(puff(), uv()).a.mul(tone.a);
    // Fog needs a world position, which these do not have; they are always close anyway.
    material.fog = false;
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  private emit(kind: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const i = this.next;
    this.next = (this.next + 1) % COUNT;
    this.kinds[i] = kind;
    this.age[i] = 0;
    this.spot.setXYZW(i, x, y, z, kind.size);
    this.speed[i * 3] = vx; this.speed[i * 3 + 1] = vy; this.speed[i * 3 + 2] = vz;
  }

  update(state: BikeState, sim: BikeSim, weather: Weather, brightness: number, seconds: number): void {
    const { rng } = this;
    const fx = -2 * (state.qx * state.qz + state.qw * state.qy);
    const fz = -(1 - 2 * (state.qx * state.qx + state.qy * state.qy));
    const thrown = THROWN[sim.surfaceName];
    const speed = Math.max(0, state.speed);
    if (state.rearLoad > 0 && !sim.crashed) {
      const spin = Math.max(0, state.rearSpin * 0.34 - speed);
      const x = state.x - fx * 0.78; const y = state.y - 0.66; const z = state.z - fz * 0.78;
      this.owed += (Math.min(1, state.rearSlip / 4) * 70 * thrown.rate * Math.min(1, (speed + spin) / 6) + speed * 0.7 * thrown.rate) * seconds;
      for (; this.owed > 1; this.owed--) {
        const back = (1.5 + spin * 0.5) * rng.range(0.5, 1.2);
        this.emit(thrown.kind, x, y, z, state.vx * 0.55 - fx * back + rng.range(-1, 1), rng.range(1.2, 3.8), state.vz * 0.55 - fz * back + rng.range(-1, 1));
      }
      this.owedDust += thrown.dust * (1 - weather.wetness) * Math.min(1, speed / 12 + spin / 6) * 32 * seconds;
      for (; this.owedDust > 1; this.owedDust--) this.emit(DUST, x, y + 0.1, z, state.vx * 0.25 + rng.range(-0.8, 0.8), rng.range(0.2, 1), state.vz * 0.25 + rng.range(-0.8, 0.8));
    }
    // The front wheel throws dirt and water up beside the fender, where you can see it.
    if (state.frontLoad > 0 && speed > 3 && !sim.crashed) {
      const wet = sim.surfaceName === 'puddle';
      this.owedSplash += speed * (wet ? 13 : 0.8 * thrown.rate) * seconds;
      for (; this.owedSplash > 1; this.owedSplash--) {
        const side = rng.next() < 0.5 ? -1 : 1;
        const out = side * rng.range(0.6, wet ? 3.4 : 1.6);
        this.emit(thrown.kind, state.x + fx * 1 - fz * side * 0.09, state.y - 0.62, state.z + fz * 1 + fx * side * 0.09,
          state.vx * 0.95 - fz * out, rng.range(1, wet ? 4.6 : 2.4), state.vz * 0.95 + fx * out);
      }
    }

    for (let i = 0; i < COUNT; i++) {
      const kind = this.kinds[i]!;
      const age = this.age[i]! + seconds;
      this.age[i] = age;
      if (age > kind.life) {
        this.spot.setW(i, 0);
        continue;
      }
      const k = i * 3;
      const keep = Math.exp(-kind.drag * seconds);
      this.speed[k]! *= keep; this.speed[k + 2]! *= keep;
      this.speed[k + 1] = this.speed[k + 1]! * keep - kind.fall * seconds;
      const t = age / kind.life;
      this.spot.setXYZW(i, this.spot.getX(i) + this.speed[k]! * seconds, this.spot.getY(i) + this.speed[k + 1]! * seconds,
        this.spot.getZ(i) + this.speed[k + 2]! * seconds, kind.size * (0.7 + ((i * 7) % 10) * 0.07) + kind.grow * t);
      this.tint.setXYZW(i, kind.r * brightness, kind.g * brightness, kind.b * brightness, kind.alpha * Math.min(1, (1 - t) * 2));
    }
    this.spot.needsUpdate = true;
    this.tint.needsUpdate = true;
  }

  /** Dust and clods where the bike goes down. */
  burst(at: Vector3 | BikeState, wet: boolean): void {
    for (let i = 0; i < 60; i++) {
      this.emit(wet ? MUD : i % 2 ? DUST : CLOD, at.x + this.rng.range(-0.5, 0.5), at.y - 0.4, at.z + this.rng.range(-0.5, 0.5),
        this.rng.range(-3, 3), this.rng.range(0.5, 4), this.rng.range(-3, 3));
    }
  }

  clear(): void {
    this.age.fill(99);
  }
}
