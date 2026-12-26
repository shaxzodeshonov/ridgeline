import { BoxGeometry, CapsuleGeometry, CylinderGeometry, Euler, Mesh, MeshBasicNodeMaterial, SphereGeometry, TorusGeometry, type BufferGeometry } from 'three/webgpu';
import { cameraPosition, float, normalWorld, positionWorld, smoothstep, vec3, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { config } from '../core/config.ts';
import type { GhostPose } from '../game/ghost.ts';
import { look } from './look.ts';

/** Your best ride: a see-through bike and rider. One draw call. */
export class GhostBike {
  readonly mesh: Mesh;
  private readonly turn = new Euler(0, 0, 0, 'YXZ');

  constructor() {
    const low = -config.body.centreOfMassHeight;
    const wheel = (z: number): BufferGeometry => new TorusGeometry(0.29, 0.055, 8, 28).rotateY(Math.PI / 2).translate(0, low + 0.35, z);
    const limb = (length: number, r: number, rx: number, x: number, y: number, z: number): BufferGeometry =>
      new CapsuleGeometry(r, length, 3, 8).rotateX(rx).translate(x, y, z);
    const shapes: BufferGeometry[] = [
      wheel(-0.76), wheel(0.72),
      new BoxGeometry(0.2, 0.34, 0.6).translate(0, low + 0.62, 0), new BoxGeometry(0.18, 0.1, 0.9).translate(0, low + 0.92, 0.3),
      new CylinderGeometry(0.03, 0.03, 0.8, 8).rotateX(0.45).translate(0.09, low + 0.72, -0.6), new CylinderGeometry(0.03, 0.03, 0.8, 8).rotateX(0.45).translate(-0.09, low + 0.72, -0.6),
      new CylinderGeometry(0.02, 0.02, 0.78, 8).rotateZ(Math.PI / 2).translate(0, low + 1.12, -0.42), new BoxGeometry(0.12, 0.03, 0.6).rotateX(-0.12).translate(0, low + 0.86, -0.85),
      limb(0.42, 0.16, -0.5, 0, low + 1.32, 0.16), new SphereGeometry(0.16, 14, 10).translate(0, low + 1.72, -0.06),
    ];
    for (const x of [-1, 1]) {
      shapes.push(limb(0.34, 0.055, 1, x * 0.25, low + 1.3, -0.15), limb(0.34, 0.07, 1.25, x * 0.17, low + 0.92, 0.12), limb(0.36, 0.06, 0.25, x * 0.18, low + 0.6, 0));
    }
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    const toEye = cameraPosition.sub(positionWorld);
    const away = toEye.length();
    const edge = float(1).sub(normalWorld.dot(toEye.normalize()).abs()).pow(1.6);
    m.colorNode = vec4(vec3(0.35, 0.8, 1).mul(edge.mul(1.3).add(0.12)).div(look.exposure), 1);
    // Never in the way: it fades when it is close.
    m.opacityNode = edge.mul(0.75).add(0.12).mul(smoothstep(2.5, 7, away));
    this.mesh = new Mesh(mergeGeometries(shapes.map((g) => { const flat = g.toNonIndexed(); return flat; })), m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 4;
  }

  show(pose: GhostPose): void {
    this.mesh.position.set(pose.x, pose.y, pose.z);
    this.mesh.quaternion.setFromEuler(this.turn.set(pose.pitch, pose.heading, -pose.lean));
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
  }
}
