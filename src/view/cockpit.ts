import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three/webgpu';
import type { BikeState } from '../bike/physics.ts';
import { config } from '../core/config.ts';

/** How far the fork leans back from upright, in radians. */
const RAKE = 0.45;

/** Handlebars, fork, fender and front wheel out of plain boxes. The real ones come in Phase 3. */
export class BoxCockpit {
  readonly group = new Group();
  /** Turns with the handlebars. */
  private readonly steering = new Group();
  /** Slides up the fork as it squashes. */
  private readonly lower = new Group();
  private readonly throttle: Mesh;

  constructor() {
    const dark = new MeshStandardMaterial({ color: 0x25282b, roughness: 0.8 });
    const metal = new MeshStandardMaterial({ color: 0x9aa1a6, roughness: 0.5 });
    const paint = new MeshStandardMaterial({ color: 0x2f7fd0, roughness: 0.6 });
    const white = new MeshStandardMaterial({ color: 0xe6e8e9, roughness: 0.7 });
    const box = (parent: Group, material: MeshStandardMaterial, w: number, h: number, d: number, x: number, y: number, z: number): Mesh => {
      const mesh = new Mesh(new BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };

    // Everything is placed from the centre of mass. The steering axis passes through the clamp.
    this.steering.position.set(0, 0.36, -0.47);
    const tilt = new Group();
    tilt.rotation.x = RAKE;
    tilt.position.copy(this.steering.position);
    this.steering.position.set(0, 0, 0);
    tilt.add(this.steering);
    this.group.add(tilt);

    const s = this.steering;
    box(s, metal, 0.52, 0.026, 0.026, 0, 0.12, 0.02);
    box(s, metal, 0.24, 0.022, 0.022, 0, 0.17, 0);
    box(s, dark, 0.14, 0.036, 0.036, -0.33, 0.12, 0.02);
    this.throttle = box(s, dark, 0.14, 0.036, 0.036, 0.33, 0.12, 0.02);
    box(s, metal, 0.2, 0.012, 0.012, -0.3, 0.12, -0.05);
    box(s, metal, 0.2, 0.012, 0.012, 0.3, 0.12, -0.05);
    box(s, dark, 0.24, 0.05, 0.1, 0, 0.03, 0);
    box(s, white, 0.24, 0.24, 0.02, 0, 0.02, -0.1);
    box(s, metal, 0.05, 0.5, 0.05, -0.1, -0.2, 0);
    box(s, metal, 0.05, 0.5, 0.05, 0.1, -0.2, 0);
    s.add(this.lower);
    box(this.lower, dark, 0.045, 0.45, 0.045, -0.1, -0.6, 0);
    box(this.lower, dark, 0.045, 0.45, 0.045, 0.1, -0.6, 0);
    box(this.lower, dark, 0.09, 0.62, 0.62, 0, -0.86, 0).rotation.x = Math.PI / 4;
    box(s, paint, 0.16, 0.02, 0.7, 0, -0.32, -0.3).rotation.x = -RAKE;

    // Tank and seat stay with the frame.
    box(this.group, paint, 0.24, 0.16, 0.42, 0, 0.2, -0.16);
    box(this.group, dark, 0.2, 0.08, 0.6, 0, 0.18, 0.35);
  }

  update(state: BikeState): void {
    this.group.position.set(state.x, state.y, state.z);
    this.group.quaternion.set(state.qx, state.qy, state.qz, state.qw);
    this.steering.rotation.y = -state.handlebar;
    this.lower.position.y = state.frontCompression - config.suspension.travel / 3;
    this.throttle.rotation.x = state.throttle * 0.9;
  }
}
