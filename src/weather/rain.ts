import { InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cross, float, mod, normalize, positionGeometry, smoothstep, uniform, uv, vec3, vec4 } from 'three/tsl';
import { Rng } from '../core/rng.ts';

const BOX = new Vector3(26, 16, 26);

/** Streaks that fall in a box around the rider's head. All movement happens on the graphics chip. */
export class Rain {
  readonly mesh: Mesh;
  private readonly offset = uniform(new Vector3());
  /** Rain speed as the rider sees it, which is what tilts the streaks when riding fast. */
  private readonly seen = uniform(new Vector3(0, -10, 0));
  private readonly amount = uniform(0);
  private readonly brightness = uniform(1);

  constructor(count: number) {
    const geometry = new InstancedBufferGeometry();
    const plane = new PlaneGeometry(1, 1);
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.attributes.position!);
    geometry.setAttribute('uv', plane.attributes.uv!);
    const rng = new Rng(88);
    geometry.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, () => rng.next()), 4));
    geometry.instanceCount = count;
    const seed = attribute<'vec4'>('seed', 'vec4');
    const size = vec3(BOX);
    const place = mod(seed.xyz.mul(size).add(this.offset).sub(cameraPosition), size).sub(size.mul(0.5)).add(cameraPosition);
    const along = normalize(this.seen);
    const side = normalize(cross(along, place.sub(cameraPosition)));
    const long = this.seen.length().mul(0.017).add(0.08);
    const world = place.add(along.mul(positionGeometry.y.mul(long))).add(side.mul(positionGeometry.x.mul(seed.w.mul(0.004).add(0.0035))));
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    material.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(world, 1));
    material.colorNode = vec3(0.72, 0.8, 0.88).mul(this.brightness);
    // Streaks right in front of the eye would be huge, so they fade.
    const near = smoothstep(0.6, 2.2, place.sub(cameraPosition).length());
    const shown = smoothstep(seed.w, seed.w.add(0.02), this.amount);
    material.opacityNode = float(0.34).mul(near).mul(shown).mul(uv().y.mul(uv().y.oneMinus()).mul(4));
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  update(amount: number, wind: number, vx: number, vy: number, vz: number, brightness: number, seconds: number): void {
    this.mesh.visible = amount > 0.01;
    this.amount.value = amount;
    this.brightness.value = brightness;
    const [rx, ry, rz] = [wind * 0.8, -9.5, wind * 0.25];
    const o = this.offset.value;
    o.set((o.x + rx * seconds) % BOX.x, (o.y + ry * seconds) % BOX.y, (o.z + rz * seconds) % BOX.z);
    this.seen.value.set(rx - vx, ry - vy, rz - vz);
  }
}
