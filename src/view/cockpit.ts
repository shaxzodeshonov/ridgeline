import {
  BoxGeometry, type BufferGeometry, CapsuleGeometry, CatmullRomCurve3, CylinderGeometry, Group, Mesh, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial,
  Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, BufferAttribute, type Material,
} from 'three/webgpu';
import { float, mix, positionGeometry, sin, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { BikeState } from '../bike/physics.ts';
import { config } from '../core/config.ts';
import { mergeMeshes } from './merge.ts';

/** How far the fork leans back from upright, in radians. */
const RAKE = 0.45;
const UP = new Vector3(0, 1, 0);

/** Handlebars, fork, fender, tank, gloves and forearms. All shapes are made here, with no brand on them. */
export class Cockpit {
  readonly group = new Group();
  /** 0 to 1: how much dirt has stuck to the bike. */
  readonly dirt = uniform(0);
  private readonly steering = new Group();
  private readonly lower = new Group();
  private readonly wheel = new Group();
  private readonly throttleHand = new Group();
  private readonly clutchHand = new Group();
  private readonly brakeFingers = new Group();
  private readonly clutchFingers = new Group();
  private readonly brakeLever = new Group();
  private readonly clutchLever = new Group();
  private readonly arms: { upper: Mesh; hand: Group; elbow: Vector3 }[] = [];
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly turn = new Quaternion();
  private wipe = -1;

  constructor() {
    const plastic = (r: number, g: number, b: number, rough: number): MeshPhysicalNodeMaterial => {
      const m = new MeshPhysicalNodeMaterial({ clearcoat: 0.35, clearcoatRoughness: 0.4 });
      // Dust and mud settle from below.
      const spot = sin(positionGeometry.x.mul(71)).mul(sin(positionGeometry.y.mul(63).add(positionGeometry.z.mul(47)))).mul(0.5).add(0.5);
      const cover = smoothstep(float(1).sub(this.dirt.mul(0.95)), float(1.15).sub(this.dirt.mul(0.6)), spot.mul(0.75).add(0.25));
      m.colorNode = mix(vec3(r, g, b), vec3(0.11, 0.075, 0.045), cover);
      m.roughnessNode = mix(float(rough), float(0.9), cover);
      return m;
    };
    const blue = plastic(0.02, 0.16, 0.42, 0.32);
    const white = plastic(0.72, 0.73, 0.72, 0.4);
    const black = plastic(0.018, 0.019, 0.021, 0.55);
    const metal = new MeshStandardNodeMaterial({ color: 0xb9bec4, metalness: 1, roughness: 0.32 });
    const gold = new MeshStandardNodeMaterial({ color: 0xb98a3c, metalness: 1, roughness: 0.3 });
    const dull = new MeshStandardNodeMaterial({ color: 0x3a3d40, metalness: 0.8, roughness: 0.5 });
    const rubber = new MeshStandardNodeMaterial({ roughness: 0.92 });
    rubber.colorNode = vec3(0.022).mul(sin(uv().y.mul(150)).mul(0.35).add(0.8));
    const add = (parent: Group, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Mesh => {
      const mesh = new Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const tube = (points: readonly (readonly [number, number, number])[], radius: number, parts = 40): TubeGeometry =>
      new TubeGeometry(new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)), false, 'catmullrom', 0.2), parts, radius, 12);

    // Everything is placed from the centre of mass. The steering axis passes through the clamp.
    const tilt = new Group();
    tilt.rotation.x = RAKE;
    tilt.position.set(0, 0.42, -0.55);
    tilt.add(this.steering);
    this.group.add(tilt);
    const s = this.steering;

    // Handlebar with a rise and a crossbar, then a pad with a small dial.
    add(s, tube([[-0.4, 0.125, 0.07], [-0.25, 0.12, 0.035], [-0.15, 0.1, 0.012], [-0.07, 0.045, 0], [0.07, 0.045, 0], [0.15, 0.1, 0.012], [0.25, 0.12, 0.035], [0.4, 0.125, 0.07]], 0.0125, 72), gold);
    add(s, tube([[-0.17, 0.106, 0.015], [0.17, 0.106, 0.015]], 0.007, 2), dull);
    add(s, new RoundedBoxGeometry(0.2, 0.05, 0.05, 4, 0.02), blue, 0, 0.108, 0.018);
    add(s, new RoundedBoxGeometry(0.2, 0.036, 0.1, 3, 0.01), dull, 0, 0.012, 0.005);
    for (const x of [-0.04, 0.04]) add(s, new RoundedBoxGeometry(0.03, 0.05, 0.05, 3, 0.01), metal, x, 0.045, 0);
    add(s, new CylinderGeometry(0.016, 0.016, 0.012, 20), metal, 0, 0.036, 0.02);
    // Fork: thick uppers, thin sliding lowers.
    for (const x of [-0.098, 0.098]) {
      add(s, new CylinderGeometry(0.027, 0.027, 0.6, 20), metal, x, -0.25, 0);
      add(s, new CylinderGeometry(0.029, 0.029, 0.018, 20), blue, x, 0.045, 0);
      add(this.lower, new CylinderGeometry(0.02, 0.022, 0.4, 16), gold, x, -0.72, 0);
      add(this.lower, new RoundedBoxGeometry(0.05, 0.34, 0.03, 3, 0.012), black, x * 1.12, -0.7, -0.03);
    }
    add(s, new RoundedBoxGeometry(0.24, 0.034, 0.08, 3, 0.01), dull, 0, -0.17, 0);
    s.add(this.lower);
    // Front wheel with a knobbly tyre.
    this.wheel.position.set(0, -0.88, -0.02);
    this.lower.add(this.wheel);
    add(this.wheel, new TorusGeometry(0.3, 0.045, 12, 48), black, 0, 0, 0, 0, Math.PI / 2);
    add(this.wheel, new TorusGeometry(0.262, 0.012, 8, 40), metal, 0, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2;
      for (const x of i % 2 ? [-0.022, 0.022] : [-0.036, 0, 0.036]) {
        add(this.wheel, new BoxGeometry(0.018, 0.024, 0.026), black, x, Math.cos(a) * 0.342, Math.sin(a) * 0.342, a);
      }
    }
    for (let i = 0; i < 12; i++) add(this.wheel, new CylinderGeometry(0.0018, 0.0018, 0.52, 4), metal, i % 2 ? 0.012 : -0.012, 0, 0, (i / 12) * Math.PI);

    // Front fender: a long curved blade over the wheel.
    add(s, blade(0.96, 0.17, (t) => -0.3 - 0.36 * (t - 0.42) ** 2, 0.42), blue, 0, 0, 0, -RAKE * 0.62);
    // Number plate, seen from behind.
    add(s, new RoundedBoxGeometry(0.19, 0.2, 0.012, 4, 0.006), white, 0, -0.05, -0.09, -0.1);
    add(s, new RoundedBoxGeometry(0.165, 0.15, 0.03, 4, 0.012), black, 0, -0.03, -0.075, -0.1);
    // Cables loop in front of the bars.
    for (const x of [-1, 1]) {
      add(s, tube([[0.235 * x, 0.12, 0], [0.215 * x, 0.128, -0.05], [0.17 * x, 0.12, -0.1], [0.11 * x, 0.06, -0.125], [0.07 * x, -0.03, -0.11], [0.05 * x, -0.14, -0.06]], 0.0034, 48), black);
    }

    // Grips, levers and hands.
    for (const side of [-1, 1] as const) {
      const hand = side > 0 ? this.throttleHand : this.clutchHand;
      const fingers = side > 0 ? this.brakeFingers : this.clutchFingers;
      const lever = side > 0 ? this.brakeLever : this.clutchLever;
      add(s, new CylinderGeometry(0.018, 0.018, 0.13, 20), rubber, 0.345 * side, 0.124, 0.058, 0, 0.14 * side, Math.PI / 2);
      add(s, new CylinderGeometry(0.027, 0.027, 0.01, 20), rubber, 0.272 * side, 0.122, 0.04, 0, 0.14 * side, Math.PI / 2);
      add(s, new RoundedBoxGeometry(0.035, 0.035, 0.05, 3, 0.01), dull, 0.235 * side, 0.12, 0.02);
      lever.position.set(0.24 * side, 0.125, -0.012);
      add(lever, tube([[0, 0, 0], [0.05 * side, -0.004, -0.022], [0.12 * side, -0.008, -0.018], [0.175 * side, -0.01, -0.004]], 0.0058, 20), metal);
      add(lever, new SphereGeometry(0.0085, 10, 8), metal, 0.175 * side, -0.01, -0.004);
      s.add(lever);
      hand.position.set(0.342 * side, 0.124, 0.058);
      this.glove(hand, fingers, side, blue, black, white, add);
      s.add(hand);
    }

    // Tank, side panels and seat stay with the frame.
    add(this.group, tankShape(), blue, 0, 0.14, -0.13);
    add(this.group, new CylinderGeometry(0.034, 0.038, 0.026, 24), dull, 0, 0.252, -0.2);
    add(this.group, tube([[0, 0.26, -0.2], [0, 0.3, -0.25], [0.01, 0.31, -0.36], [0.015, 0.3, -0.46]], 0.004, 14), black);
    for (const x of [-1, 1]) add(this.group, new RoundedBoxGeometry(0.02, 0.24, 0.4, 3, 0.009), white, 0.165 * x, 0.1, -0.3, 0, 0.2 * x, -0.16 * x);
    add(this.group, new RoundedBoxGeometry(0.17, 0.09, 0.74, 5, 0.035), black, 0, 0.17, 0.4);

    // Sleeves from the elbows to the wrists.
    const sleeve = new MeshStandardNodeMaterial({ roughness: 0.9 });
    const fold = sin(positionGeometry.y.mul(70).add(sin(positionGeometry.x.mul(60)).mul(1.6))).mul(0.12).add(0.92);
    const band = smoothstep(0.02, 0.03, positionGeometry.y.sub(0.02).abs());
    sleeve.colorNode = mix(vec3(0.75, 0.76, 0.74), vec3(0.03, 0.09, 0.2), band).mul(fold);
    for (const side of [-1, 1]) {
      const upper = new Mesh(new CylinderGeometry(0.036, 0.058, 1, 18, 10).translate(0, 0, 0), sleeve);
      upper.receiveShadow = true;
      this.group.add(upper);
      this.arms.push({ upper, hand: side > 0 ? this.throttleHand : this.clutchHand, elbow: new Vector3(0.47 * side, 0.4, 0.06) });
    }
    mergeMeshes(this.group, this.arms.map((a) => a.upper));
    this.group.traverse((o) => { o.frustumCulled = false; });
  }

  /** A gloved hand around the grip, with two fingers resting on the lever. */
  private glove(hand: Group, fingers: Group, side: number, accent: Material, dark: Material, light: Material,
    add: (parent: Group, geometry: BufferGeometry, material: Material, x?: number, y?: number, z?: number, rx?: number, ry?: number, rz?: number) => Mesh): void {
    const cloth = new MeshStandardNodeMaterial({ roughness: 0.88 });
    cloth.colorNode = vec3(0.035, 0.037, 0.042).mul(sin(positionGeometry.x.mul(900)).mul(sin(positionGeometry.y.mul(900))).mul(0.2).add(1));
    // Back of the hand and wrist.
    add(hand, new RoundedBoxGeometry(0.088, 0.034, 0.078, 5, 0.016), cloth, 0, 0.026, 0.036, 0.42);
    add(hand, new RoundedBoxGeometry(0.07, 0.012, 0.048, 4, 0.006), accent, 0, 0.045, 0.034, 0.42);
    add(hand, new RoundedBoxGeometry(0.072, 0.05, 0.05, 5, 0.02), light, 0, 0.004, 0.085, 0.55);
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 0.0215;
      const outer = side > 0 ? i : 3 - i;
      const parent = outer < 2 ? fingers : hand;
      const thick = outer === 3 ? 0.0088 : 0.0102;
      // Knuckle, then two bones curling forward and down.
      add(hand, new SphereGeometry(thick * 1.25, 12, 10), dark, x, 0.034, 0.002);
      if (outer < 2) {
        add(parent, new CapsuleGeometry(thick, 0.036, 6, 12), cloth, x, 0.026, -0.024, Math.PI / 2 - 0.35);
        add(parent, new CapsuleGeometry(thick * 0.92, 0.024, 6, 12), cloth, x, 0.006, -0.054, 0.45);
      } else {
        add(parent, new CapsuleGeometry(thick, 0.024, 6, 12), cloth, x, 0.024, -0.017, Math.PI / 2 - 0.75);
        add(parent, new CapsuleGeometry(thick * 0.95, 0.022, 6, 12), cloth, x, 0.0, -0.028, 0.12);
      }
    }
    add(hand, new CapsuleGeometry(0.0125, 0.036, 6, 12), cloth, -0.045 * side, -0.004, 0.02, 0.9, 0, 0.7 * side);
    hand.add(fingers);
  }

  startWipe(): void {
    if (this.wipe < 0) this.wipe = 0;
  }
  get wiping(): boolean {
    return this.wipe >= 0;
  }

  update(state: BikeState, brake: number, seconds: number): void {
    this.group.position.set(state.x, state.y, state.z);
    this.group.quaternion.set(state.qx, state.qy, state.qz, state.qw);
    this.steering.rotation.y = -state.handlebar;
    this.lower.position.y = state.frontCompression - config.suspension.travel / 3;
    this.wheel.rotation.x -= Math.min(state.frontSpin, 45) * seconds;
    const twist = state.throttle * 0.55;
    this.throttleHand.rotation.x += (twist - this.throttleHand.rotation.x) * (1 - Math.exp(-seconds * 22));
    const pull = brake * 0.16;
    this.brakeLever.rotation.y = pull;
    this.brakeFingers.rotation.x = pull * 1.6;

    // One hand leaves the bar, sweeps across the visor and comes back.
    let away = 0;
    if (this.wipe >= 0) {
      this.wipe += seconds / config.weather.wipeSeconds;
      if (this.wipe >= 1) this.wipe = -1;
      else away = Math.sin(this.wipe * Math.PI);
    }
    const t = Math.max(0, this.wipe);
    this.clutchHand.position.set(-0.342 + away * (0.1 + t * 0.42), 0.124 + away * 0.29, 0.058 + away * 0.21);
    this.clutchHand.rotation.set(away * 1.1, 0, away * -0.5);

    this.group.updateMatrixWorld(true);
    for (const arm of this.arms) {
      this.to.set(0, 0.006, 0.1);
      arm.hand.localToWorld(this.to);
      this.group.worldToLocal(this.to);
      this.from.copy(arm.elbow);
      if (arm.hand === this.clutchHand) this.from.y += away * 0.1;
      const length = this.from.distanceTo(this.to);
      arm.upper.position.copy(this.from).add(this.to).multiplyScalar(0.5);
      this.to.sub(this.from).divideScalar(length);
      arm.upper.quaternion.copy(this.turn.setFromUnitVectors(UP, this.to));
      arm.upper.scale.set(1, length, 1);
    }
  }
}

/** A long thin shell, curved along its length and folded down at the sides. */
function blade(length: number, width: number, height: (t: number) => number, forward: number): BufferGeometry {
  const g = new BoxGeometry(1, 0.006, 1, 12, 1, 24);
  const p = g.attributes.position as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = p.getZ(i) + 0.5;
    const x = p.getX(i);
    // Narrow at the tip, which is the far end.
    const w = width * (0.5 + 0.62 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.72)));
    p.setXYZ(i, x * w, p.getY(i) + height(t) - 0.05 * (Math.abs(x) * 2) ** 3 + 0.012 * Math.exp(-((x * 9) ** 2)), (t - 0.5) * length - forward * 0.6);
  }
  g.computeVertexNormals();
  return g;
}

/** A fuel tank: wide in front, narrow at the knees. */
function tankShape(): BufferGeometry {
  const g = new RoundedBoxGeometry(1, 1, 1, 10, 0.32);
  const p = g.attributes.position as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const w = 0.24 - 0.09 * (z + 0.5);
    p.setXYZ(i, p.getX(i) * w, p.getY(i) * (0.21 - 0.05 * (z + 0.5)), z * 0.46);
  }
  g.computeVertexNormals();
  return g;
}
