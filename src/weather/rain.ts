import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, BufferGeometry, BufferAttribute, DoubleSide, Vector3 } from 'three/webgpu';
import { attribute, cameraPosition, float, Fn, positionLocal, smoothstep, uniform, varying, vec3, vec4 } from 'three/tsl';
import { Rng } from '../core/rng.ts';
import { look } from '../view/look.ts';
import { still } from '../view/still.ts';

const DROPS = 6500;
const BOX = new Vector3(26, 15, 26);
const FALL = 9.5;

/** Rain around the camera: a box of drops that wraps round, so it never runs out. One draw call. */
export class Rain {
  readonly mesh: Mesh;
  private readonly drift = uniform(new Vector3());
  /** Speed of the drops as the moving rider sees them. */
  private readonly rush = uniform(new Vector3(0, -FALL, 0));

  constructor() {
    const rng = new Rng(61);
    const plane = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = plane.index;
    for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, plane.getAttribute(name));
    const seeds = new Float32Array(DROPS * 4);
    for (let i = 0; i < seeds.length; i += 4) {
      seeds[i] = rng.next(); seeds[i + 1] = rng.next(); seeds[i + 2] = rng.next();
      seeds[i + 3] = i / seeds.length;
    }
    g.setAttribute('seed', new InstancedBufferAttribute(seeds, 4));
    g.instanceCount = DROPS;
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false });
    const seed = attribute<'vec4'>('seed', 'vec4');
    const box = vec3(BOX.x, BOX.y, BOX.z);
    const centre = Fn(() => seed.xyz.add(this.drift.sub(cameraPosition).div(box)).fract().sub(0.5).mul(box).add(cameraPosition))();
    m.positionNode = still(() => {
      const at = centre.toVar();
      const speed = this.rush.length().toVar();
      const along = this.rush.div(speed);
      const side = along.cross(at.sub(cameraPosition).normalize()).normalize();
      const shown = look.rain.step(seed.w);
      return at.add(along.mul(positionLocal.y.mul(speed.mul(0.013)))).add(side.mul(positionLocal.x.mul(0.011))).mul(shown).add(cameraPosition.mul(shown.oneMinus()));
    });
    const away = varying(centre.sub(cameraPosition).length());
    // Drops light up in the beam of the headlight.
    const lamp = varying(Fn(() => {
      const from = centre.sub(look.lampPosition);
      const far = from.length().max(0.5);
      return smoothstep(0.8, 0.96, from.div(far).dot(look.lampDirection)).mul(look.lampPower).div(far.mul(far).mul(0.03).add(1));
    })());
    const light = look.cloudColor.mul(2.7).add(look.sunColor.mul(0.06)).add(vec3(1, 0.93, 0.82).mul(lamp).mul(0.55)).add(vec3(0.6, 0.7, 1).mul(look.flash));
    m.colorNode = vec4(light, 1);
    m.opacityNode = float(0.5).mul(smoothstep(0.5, 1.6, away)).mul(smoothstep(13, 7, away));
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  reset(): void {
    this.drift.value.set(0, 0, 0);
  }

  update(seconds: number, vx: number, vy: number, vz: number): void {
    const wind = look.wind.value;
    const d = this.drift.value;
    // Kept inside one box, so it stays exact after a long ride.
    d.set((d.x + wind.x * 0.8 * seconds) % BOX.x, (d.y - FALL * seconds) % BOX.y, (d.z + wind.y * 0.8 * seconds) % BOX.z);
    this.rush.value.set(wind.x * 0.8 - vx, -FALL - vy, wind.y * 0.8 - vz);
    this.mesh.visible = look.rain.value > 0.01;
  }
}

const PIECES = 34;

/** The bolt itself: a jagged ribbon far away, rebuilt for every strike without creating anything new. */
export class Bolt {
  readonly mesh: Mesh;
  private readonly position = new BufferAttribute(new Float32Array((PIECES + 1) * 2 * 3), 3);
  private rng = new Rng(83);

  constructor() {
    const g = new BufferGeometry();
    this.position.setUsage(DynamicDrawUsage);
    g.setAttribute('position', this.position);
    const index: number[] = [];
    for (let i = 0; i < PIECES; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(index);
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false });
    m.colorNode = vec4(vec3(9, 11, 16), 1);
    m.opacityNode = look.flash.mul(1.6).min(1);
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  reset(): void {
    this.rng = new Rng(83);
  }

  /** From the clouds down to the ground at `angle` around the camera. */
  strike(x: number, y: number, z: number, angle: number, distance: number): void {
    const { rng } = this;
    const far = Math.min(1700, Math.max(500, distance));
    const dx = -Math.sin(angle);
    const dz = -Math.cos(angle);
    let side = 0;
    for (let i = 0; i <= PIECES; i++) {
      const t = i / PIECES;
      side += rng.range(-1, 1) * far * 0.018;
      const wide = far * 0.0016 * (1.2 - t * 0.8);
      const up = y + far * 0.55 * (1 - t) - 60 * t;
      for (let k = 0; k < 2; k++) {
        const w = k === 0 ? -wide : wide;
        this.position.setXYZ(i * 2 + k, x + dx * far - dz * (side + w), up, z + dz * far + dx * (side + w));
      }
    }
    this.position.needsUpdate = true;
  }

  update(): void {
    this.mesh.visible = look.flash.value > 0.02;
  }
}
