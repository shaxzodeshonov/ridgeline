import { CapsuleGeometry, Group, Mesh, MeshBasicNodeMaterial, SphereGeometry, TorusGeometry, BoxGeometry } from 'three/webgpu';
import { cameraPosition, float, normalWorld, positionWorld, smoothstep, uniform, vec3 } from 'three/tsl';
import { mergeMeshes } from './merge.ts';
import type { GhostPose } from '../game/ghost.ts';

/** See-through rider and bike that show your best run. */
export class GhostBike {
  readonly group = new Group();
  private readonly brightness = uniform(1);

  constructor() {
    const view = cameraPosition.sub(positionWorld);
    // Brighter at the edges, and gone when you ride through it.
    const rim = float(1).sub(normalWorld.dot(view.normalize()).abs()).pow(2);
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    material.colorNode = vec3(0.35, 0.75, 1).mul(this.brightness);
    material.opacityNode = rim.mul(0.55).add(0.08).mul(smoothstep(2, 7, view.length()));
    const add = (geometry: BoxGeometry | CapsuleGeometry | SphereGeometry | TorusGeometry, x: number, y: number, z: number, rx = 0, ry = 0): void => {
      const mesh = new Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, 0);
      this.group.add(mesh);
    };
    for (const z of [-0.74, 0.74]) add(new TorusGeometry(0.29, 0.05, 8, 24), 0, -0.4, z, 0, Math.PI / 2);
    add(new BoxGeometry(0.2, 0.4, 1), 0, -0.05, 0.05);
    add(new BoxGeometry(0.75, 0.04, 0.04), 0, 0.45, -0.45);
    add(new BoxGeometry(0.05, 0.75, 0.05), 0, 0.02, -0.6, 0.45);
    add(new CapsuleGeometry(0.17, 0.42, 4, 10), 0, 0.62, 0.18, -0.35);
    add(new SphereGeometry(0.15, 14, 12), 0, 1.02, 0);
    for (const x of [-0.3, 0.3]) add(new CapsuleGeometry(0.05, 0.42, 4, 8), x, 0.62, -0.18, 1.1);
    mergeMeshes(this.group);
    this.group.visible = false;
    this.group.rotation.order = 'YXZ';
  }

  show(pose: GhostPose | null, brightness: number): void {
    this.group.visible = pose !== null;
    if (!pose) return;
    this.brightness.value = 0.25 + brightness * 0.75;
    this.group.position.set(pose.x, pose.y, pose.z);
    this.group.rotation.set(0, pose.heading, -pose.lean);
  }
}
