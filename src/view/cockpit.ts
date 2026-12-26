import {
  BoxGeometry, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, CircleGeometry, CylinderGeometry, Float32BufferAttribute, Group, LatheGeometry, Mesh,
  MeshStandardNodeMaterial, TorusGeometry, TubeGeometry, Vector2, Vector3, type Material,
} from 'three/webgpu';
import { float, mix, mx_noise_float, positionGeometry, uniform, vec3 } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BikeState } from '../bike/physics.ts';
import { config } from '../core/config.ts';
import { clamp } from '../core/vec.ts';
import { look } from './look.ts';

/** How far the fork leans back from upright, in radians. */
const RAKE = 0.45;
const GRIP_X = 0.345;
const BAR_Y = 0.12;

type Look = 'paint' | 'white' | 'black' | 'rubber' | 'metal' | 'cloth' | 'glove' | 'pad';

/** Collects shapes for one moving part, then joins those with the same material into one mesh. */
class Part {
  readonly group = new Group();
  private readonly shapes = new Map<Look, BufferGeometry[]>();

  add(look: Look, shape: BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): void {
    const g = (shape.index ? shape.toNonIndexed() : shape);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
    const list = this.shapes.get(look) ?? [];
    list.push(g);
    this.shapes.set(look, list);
  }

  finish(materials: Record<Look, Material>): Group {
    for (const [name, list] of this.shapes) {
      const mesh = new Mesh(mergeGeometries(list), materials[name]);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    return this.group;
  }
}

const pipe = (points: readonly (readonly [number, number, number])[], radius: number, pieces = 24, sides = 10): BufferGeometry =>
  new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), pieces, radius, sides);
const block = (w: number, h: number, d: number, r: number): BufferGeometry => new RoundedBoxGeometry(w, h, d, 3, r);
const rod = (radius: number, length: number, sides = 16, top = radius): BufferGeometry => new CylinderGeometry(top, radius, length, sides);

/** A curved plastic plate. `at` gives the middle line, half width and how much the sides hang down. */
function plate(rows: number, at: (t: number) => { y: number; z: number; half: number; droop: number }): BufferGeometry {
  const across = 8;
  const position: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (const under of [0, 0.006]) {
    for (let i = 0; i <= rows; i++) {
      const { y, z, half, droop } = at(i / rows);
      for (let k = 0; k <= across; k++) {
        const c = (k / across) * 2 - 1;
        // A raised rib along the middle, edges folded down.
        position.push(c * half, y - droop * Math.abs(c) ** 2.6 + 0.008 * Math.exp(-c * c * 14) - under, z);
        uvs.push(k / across, i / rows);
      }
    }
  }
  const row = across + 1;
  const layer = (rows + 1) * row;
  for (let i = 0; i < rows; i++) {
    for (let k = 0; k < across; k++) {
      const a = i * row + k;
      index.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
      const b = a + layer;
      index.push(b, b + row, b + 1, b + 1, b + row, b + row + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Everything of the bike and rider that is in view: bars, fork, fender, wheel, tank, arms and gloves. */
export class Cockpit {
  readonly group = new Group();
  /** 0 clean to 1 covered in mud. */
  readonly mud = uniform(0.12);
  /** Turns with the handlebars. */
  private readonly steering = new Group();
  /** Slides up the fork as it squashes. */
  private readonly lower = new Group();
  private readonly wheel: Group;
  private readonly throttleHand = new Group();
  private readonly clutchLever: Group;
  private readonly brakeLever: Group;
  private readonly arms: { elbow: Vector3; hand: Group; mesh: Group; side: number }[] = [];
  private readonly wrist = new Vector3();
  private readonly along = new Vector3();
  private readonly down = new Vector3(0, -1, 0);
  private spin = 0;
  private lastGear = 1;
  private clutch = 0;

  constructor() {
    const materials = this.materials();
    const tilt = new Group();
    tilt.position.set(0, 0.36, -0.47);
    tilt.rotation.x = RAKE;
    tilt.add(this.steering);
    this.group.add(tilt);

    // ---- handlebars, clamps, controls
    const bars = new Part();
    bars.add('metal', pipe([[-0.41, BAR_Y, 0.035], [-0.26, BAR_Y - 0.005, 0.015], [-0.17, 0.085, -0.005], [-0.07, 0.055, -0.005], [0.07, 0.055, -0.005], [0.17, 0.085, -0.005], [0.26, BAR_Y - 0.005, 0.015], [0.41, BAR_Y, 0.035]], 0.0125, 60, 12));
    bars.add('pad', block(0.2, 0.05, 0.05, 0.02), 0, 0.082, -0.005);
    for (const side of [-1, 1]) {
      bars.add('rubber', rod(0.0175, 0.125), side * GRIP_X, BAR_Y, 0.027, 0, 0, Math.PI / 2);
      for (let i = 0; i < 9; i++) bars.add('rubber', new TorusGeometry(0.0175, 0.0018, 5, 14), side * (GRIP_X - 0.05 + i * 0.0125), BAR_Y, 0.027, 0, Math.PI / 2, 0);
      bars.add('rubber', rod(0.024, 0.006, 20), side * (GRIP_X - 0.066), BAR_Y, 0.024, 0, 0, Math.PI / 2);
      bars.add('black', block(0.03, 0.03, 0.03, 0.008), side * 0.255, BAR_Y - 0.004, 0.006);
      // Hand guards.
      bars.add('paint', this.guard(side), 0, 0, 0);
      bars.add('black', pipe([[side * 0.4, BAR_Y, 0.02], [side * 0.415, BAR_Y - 0.005, -0.045], [side * 0.33, BAR_Y - 0.012, -0.09], [side * 0.235, BAR_Y - 0.02, -0.055], [side * 0.225, BAR_Y - 0.012, 0]], 0.006, 24, 8));
      // Fork clamps and tubes.
      bars.add('metal', rod(0.0245, 0.5, 20), side * 0.1, -0.2, 0);
      bars.add('black', rod(0.029, 0.018, 20), side * 0.1, 0.045, 0);
      bars.add('metal', rod(0.012, 0.01, 8), side * 0.1, 0.057, 0);
    }
    bars.add('black', block(0.27, 0.032, 0.085, 0.012), 0, 0.022, 0);
    bars.add('black', block(0.25, 0.04, 0.085, 0.012), 0, -0.17, 0);
    bars.add('metal', rod(0.016, 0.016, 6), 0, 0.044, 0.005);
    for (const side of [-1, 1]) bars.add('black', block(0.035, 0.05, 0.045, 0.01), side * 0.042, 0.05, -0.002);
    // Cables and hoses.
    bars.add('rubber', pipe([[0.25, BAR_Y + 0.005, -0.01], [0.16, 0.15, -0.075], [0.09, 0.05, -0.1], [0.085, -0.16, -0.07], [0.11, -0.34, -0.04]], 0.0045, 30, 7));
    bars.add('rubber', pipe([[-0.25, BAR_Y + 0.005, -0.01], [-0.15, 0.14, -0.065], [-0.05, 0.04, -0.08], [-0.05, -0.1, 0.02]], 0.004, 26, 7));
    bars.add('rubber', pipe([[0.28, BAR_Y - 0.01, 0.0], [0.15, 0.115, -0.05], [0.03, 0.02, -0.075], [0.04, -0.12, 0.03]], 0.004, 26, 7));
    // Brake fluid tank and kill switch.
    bars.add('black', block(0.05, 0.028, 0.036, 0.006), 0.215, BAR_Y + 0.022, -0.012);
    bars.add('metal', block(0.044, 0.004, 0.03, 0.002), 0.215, BAR_Y + 0.038, -0.012);
    bars.add('black', block(0.022, 0.026, 0.026, 0.006), -0.215, BAR_Y + 0.004, 0.012);
    this.steering.add(bars.finish(materials));

    // ---- number plate with the headlight under it
    const front = new Part();
    front.add('black', plate(8, (t) => ({ y: 0, z: 0.085 - 0.17 * t, half: 0.05 + 0.042 * Math.sin(Math.PI * (0.12 + 0.76 * t)), droop: 0.006 })), 0, -0.02, -0.12, Math.PI / 2 - 0.1);
    front.add('black', block(0.15, 0.09, 0.07, 0.03), 0, -0.115, -0.115);
    this.steering.add(front.finish(materials));
    const face = new Mesh(new CircleGeometry(0.034, 24), this.lens);
    face.position.set(0, -0.115, -0.152);
    face.rotation.y = Math.PI;
    this.steering.add(face);

    // ---- levers
    const lever = (side: number): Group => {
      const part = new Part();
      part.add('metal', pipe([[0, 0, 0], [side * 0.05, 0, -0.018], [side * 0.11, 0, -0.016], [side * 0.165, 0, -0.006]], 0.0055, 18, 8));
      part.add('metal', new CapsuleGeometry(0.008, 0.004, 4, 10), side * 0.17, 0, -0.005);
      const g = part.finish(materials);
      g.position.set(side * 0.245, BAR_Y - 0.008, -0.022);
      this.steering.add(g);
      return g;
    };
    this.clutchLever = lever(-1);
    this.brakeLever = lever(1);

    // ---- lower fork, fender and wheel
    const slider = new Part();
    for (const side of [-1, 1]) {
      slider.add('black', rod(0.03, 0.42, 18), side * 0.1, -0.62, 0);
      slider.add('metal', rod(0.034, 0.02, 18), side * 0.1, -0.42, 0);
      slider.add('white', block(0.012, 0.3, 0.07, 0.005), side * 0.112, -0.6, -0.025);
    }
    slider.add('metal', rod(0.011, 0.25, 12), 0, -0.86, 0, 0, 0, Math.PI / 2);
    this.lower.add(slider.finish(materials));
    this.steering.add(this.lower);
    this.wheel = this.frontWheel(materials);
    this.wheel.position.set(0, -0.86, 0);
    this.lower.add(this.wheel);

    const fender = new Part();
    // Long and pointed, close under the clamp as on every dirt bike.
    fender.add('paint', plate(22, (t) => ({
      y: 0.02 * Math.sin(t * Math.PI) - 0.085 * t * t, z: 0.2 - 0.86 * t, half: 0.055 + 0.05 * Math.sin(Math.min(1, t * 1.35) * Math.PI * 0.62) - 0.055 * Math.max(0, t - 0.66) * 2.4, droop: 0.045,
    })), 0, -0.235, 0, -RAKE + 0.06);
    this.steering.add(fender.finish(materials));

    // ---- tank, shrouds and seat stay with the frame
    const frame = new Part();
    frame.add('paint', block(0.21, 0.15, 0.36, 0.06), 0, 0.195, -0.17, 0.1);
    frame.add('black', rod(0.036, 0.022, 24), 0, 0.283, -0.2);
    frame.add('metal', rod(0.03, 0.01, 6), 0, 0.297, -0.2);
    frame.add('rubber', pipe([[0, 0.3, -0.2], [0, 0.36, -0.24], [0, 0.35, -0.31], [0, 0.28, -0.35]], 0.004, 14, 6));
    frame.add('black', block(0.17, 0.08, 0.72, 0.035), 0, 0.2, 0.34, -0.03);
    for (const side of [-1, 1]) {
      frame.add('paint', block(0.016, 0.24, 0.42, 0.008), side * 0.15, 0.09, -0.31, 0.12, side * -0.16);
      frame.add('white', block(0.018, 0.07, 0.3, 0.008), side * 0.153, 0.13, -0.32, 0.2, side * -0.16);
      frame.add('black', block(0.02, 0.05, 0.36, 0.008), side * 0.148, 0.005, -0.28, 0.25, side * -0.14);
    }
    this.group.add(frame.finish(materials));

    // ---- hands and arms
    for (const side of [-1, 1]) {
      const hand = side > 0 ? this.throttleHand : new Group();
      hand.add(this.glove(side).finish(materials));
      hand.position.set(side * GRIP_X, BAR_Y, 0.027);
      this.steering.add(hand);
      const mesh = this.forearm(side).finish(materials);
      this.group.add(mesh);
      this.arms.push({ elbow: new Vector3(side * 0.47, 0.44, 0.12), hand, mesh, side });
    }
    this.group.add(this.shadowShape());
    this.group.traverse((o) => { o.frustumCulled = false; });
  }

  /** A rough bike and rider that only the sun sees: one draw instead of one for every part. */
  private shadowShape(): Mesh {
    const shapes = [
      new CylinderGeometry(0.33, 0.33, 0.09, 20).rotateZ(Math.PI / 2).translate(0, -0.32, -0.75),
      new CylinderGeometry(0.32, 0.32, 0.11, 20).rotateZ(Math.PI / 2).translate(0, -0.32, 0.72),
      new BoxGeometry(0.26, 0.5, 0.9).translate(0, 0, 0.02),
      new BoxGeometry(0.2, 0.09, 0.8).translate(0, 0.24, 0.55),
      new BoxGeometry(0.36, 0.55, 0.26).rotateX(0.35).translate(0, 0.62, 0.3),
      new BoxGeometry(0.44, 0.2, 0.4).translate(0, 0.3, 0.2),
    ].map((g) => g.toNonIndexed());
    const m = new MeshStandardNodeMaterial({ colorWrite: false, depthWrite: false });
    const mesh = new Mesh(mergeGeometries(shapes), m);
    mesh.castShadow = true;
    return mesh;
  }

  /** Glows when the headlight is on. */
  readonly light = uniform(0);
  private readonly lens = (() => {
    const m = new MeshStandardNodeMaterial({ color: 0xdfe6ea, roughness: 0.08, metalness: 0.2 });
    m.emissiveNode = vec3(1, 0.93, 0.8).mul(this.light).mul(6);
    return m;
  })();

  private materials(): Record<Look, Material> {
    /** Dirt collects in patches and grows with the mud value. */
    const make = (color: Node3, roughness: number, metalness = 0, takesMud = 1): MeshStandardNodeMaterial => {
      const m = new MeshStandardNodeMaterial();
      const p = positionGeometry;
      const spots = mx_noise_float(p.mul(38)).mul(0.5).add(mx_noise_float(p.mul(140)).mul(0.35)).add(0.5);
      const share = spots.add(this.mud.mul(1.3)).sub(1).mul(5).clamp(0, 1).mul(takesMud);
      const dirt = mix(vec3(0.2, 0.14, 0.09), vec3(0.09, 0.055, 0.035), look.wetness);
      m.colorNode = mix(color, dirt, share);
      const wet = look.wetness.mul(-0.5).add(1);
      m.roughnessNode = mix(float(roughness).mul(wet), float(0.85).mul(wet), share).clamp(0.05, 1);
      m.metalnessNode = float(metalness).mul(share.oneMinus());
      return m;
    };
    const plain = (r: number, g: number, b: number): Node3 => vec3(r, g, b) as unknown as Node3;
    const white = make(plain(0.72, 0.71, 0.67), 0.42);
    return {
      paint: make(plain(0.74, 0.17, 0.025), 0.32),
      white,
      black: make(plain(0.022, 0.023, 0.026), 0.55),
      rubber: make(plain(0.018, 0.018, 0.018), 0.82, 0, 0.6),
      metal: make(plain(0.62, 0.62, 0.64), 0.32, 0.95, 0.6),
      pad: make(plain(0.05, 0.053, 0.06), 0.8),
      cloth: make(plain(0.028, 0.05, 0.075), 0.88, 0, 0.8),
      glove: make(plain(0.05, 0.053, 0.06), 0.78, 0, 0.8),
    };
  }

  /** The plastic shield in front of one hand. */
  private guard(side: number): BufferGeometry {
    const g = new BufferGeometry();
    const position: number[] = [];
    const uvs: number[] = [];
    const index: number[] = [];
    const [rows, cols] = [6, 12];
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const u = i / cols;
        const v = j / rows - 0.5;
        const x = 0.235 + 0.19 * u;
        const height = 0.092 * (0.62 + 0.38 * Math.sin(Math.PI * (0.2 + 0.7 * u)));
        position.push(side * x, BAR_Y - 0.005 + v * height, -0.066 - 0.036 * Math.sin(Math.PI * u) + 0.075 * Math.max(0, u - 0.72) + 0.25 * v * v * 0.1);
        uvs.push(u, v + 0.5);
      }
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const a = j * (cols + 1) + i;
        // Both sides, because the rider sees the back.
        index.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1);
      }
    }
    g.setAttribute('position', new Float32BufferAttribute(position, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    g.setIndex(index);
    const back = g.clone();
    back.setIndex([...index].reverse());
    back.translate(0, 0, 0.004);
    g.computeVertexNormals();
    back.computeVertexNormals();
    return mergeGeometries([g.toNonIndexed(), back.toNonIndexed()]);
  }

  private frontWheel(materials: Record<Look, Material>): Group {
    const part = new Part();
    const radius = config.body.frontWheelRadius;
    part.add('rubber', new TorusGeometry(radius - 0.05, 0.038, 12, 56), 0, 0, 0, 0, Math.PI / 2);
    part.add('metal', new TorusGeometry(radius - 0.088, 0.013, 8, 48), 0, 0, 0, 0, Math.PI / 2);
    part.add('metal', rod(0.03, 0.09, 16), 0, 0, 0, 0, 0, Math.PI / 2);
    part.add('metal', new TorusGeometry(0.115, 0.012, 4, 36), 0.055, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      for (const x of i % 2 ? [-0.014, 0.014] : [-0.036, 0.036]) {
        const r = radius - (Math.abs(x) > 0.02 ? 0.021 : 0.011);
        part.add('rubber', new BoxGeometry(0.018, 0.016, 0.024), x, Math.cos(a) * r, Math.sin(a) * r, a);
      }
    }
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const r = (radius - 0.06) / 2;
      part.add('metal', rod(0.0016, radius - 0.12, 4), (i % 2 ? 1 : -1) * 0.02, Math.cos(a) * r, Math.sin(a) * r, a);
    }
    return part.finish(materials);
  }

  /** A closed glove around the grip. Its middle is the middle of the grip. */
  private glove(side: number): Part {
    const part = new Part();
    const arc = (x: number, from: number, to: number, r: number, thick: number): BufferGeometry => {
      const points: [number, number, number][] = [];
      for (let i = 0; i <= 8; i++) {
        const a = from + ((to - from) * i) / 8;
        points.push([x, Math.sin(a) * r, Math.cos(a) * r]);
      }
      return pipe(points, thick, 14, 9);
    };
    // Fingers start on top of the grip, go forward and curl under it.
    for (let i = 0; i < 4; i++) {
      const x = side * (-0.034 + i * 0.0225);
      const thick = 0.0118 - Math.abs(i - 1.2) * 0.0008;
      part.add('glove', arc(x, 1.25, 4.6, 0.0305, thick));
      part.add('glove', new CapsuleGeometry(thick, 0.004, 5, 10), x, Math.sin(4.6) * 0.0305, Math.cos(4.6) * 0.0305);
      // Ribs and hard knuckles.
      part.add('pad', block(0.018, 0.009, 0.028, 0.004), x, 0.0405, -0.006, 0.35);
      part.add('pad', block(0.016, 0.02, 0.008, 0.0035), x, 0.012, -0.0415, -0.2);
    }
    // Back of the hand and heel.
    part.add('glove', block(0.098, 0.034, 0.082, 0.015), side * 0.002, 0.03, 0.036, 0.42);
    part.add('glove', block(0.09, 0.034, 0.05, 0.016), side * 0.004, 0.004, 0.052, 0.5);
    part.add('paint', block(0.062, 0.007, 0.036, 0.003), side * 0.002, 0.0455, 0.036, 0.42);
    // Thumb under the bar.
    part.add('glove', pipe([[side * -0.044, 0.012, 0.04], [side * -0.062, -0.006, 0.018], [side * -0.06, -0.026, -0.004], [side * -0.048, -0.032, -0.022]], 0.0128, 16, 9));
    part.add('glove', new CapsuleGeometry(0.0128, 0.004, 5, 10), side * -0.047, -0.032, -0.024);
    // Cuff.
    part.add('pad', rod(0.036, 0.05, 18, 0.032), side * 0.008, 0.026, 0.092, Math.PI / 2 - 0.2);
    return part;
  }

  /** Sleeve from the elbow (origin) down to the wrist, one metre long before scaling. */
  private forearm(_side: number): Part {
    const part = new Part();
    const outline = [[0.062, 0], [0.066, 0.12], [0.064, 0.3], [0.058, 0.5], [0.049, 0.72], [0.043, 0.88], [0.041, 0.95], [0.044, 0.97], [0.044, 1], [0.03, 1.005]];
    part.add('cloth', new LatheGeometry(outline.map(([r, y]) => new Vector2(r, -y!)), 20));
    for (const y of [0.24, 0.42, 0.6, 0.78]) part.add('cloth', new TorusGeometry(0.066 - y * 0.026, 0.0035, 6, 22), 0, -y, 0, Math.PI / 2);
    return part;
  }

  /** Lets go of the levers and stops the wheel. */
  reset(state: BikeState): void {
    this.clutch = 0;
    this.spin = 0;
    this.lastGear = state.gear;
    this.mud.value = 0.12;
  }

  update(state: BikeState, seconds: number): void {
    this.group.position.set(state.x, state.y, state.z);
    this.group.quaternion.set(state.qx, state.qy, state.qz, state.qw);
    this.steering.rotation.y = -state.handlebar;
    this.lower.position.y = state.frontCompression - config.suspension.travel / 3;
    this.throttleHand.rotation.x = state.throttle * 0.55;
    if (state.gear !== this.lastGear) {
      this.lastGear = state.gear;
      this.clutch = 1;
    }
    this.clutch = Math.max(0, this.clutch - seconds * 6);
    this.clutchLever.rotation.y = -this.clutch * 0.18;
    // Kept small, so it stays exact after a long ride.
    this.spin = (this.spin + state.frontSpin * seconds) % (Math.PI * 2);
    this.wheel.rotation.x = -this.spin;

    this.group.updateMatrixWorld(true);
    for (const { elbow, hand, mesh, side } of this.arms) {
      // From the elbow to the cuff, in the bike's own space.
      this.wrist.set(side * 0.012, 0.034, 0.11).applyMatrix4(hand.matrixWorld);
      this.group.worldToLocal(this.wrist);
      this.along.subVectors(this.wrist, elbow);
      const length = this.along.length();
      mesh.position.copy(elbow);
      mesh.quaternion.setFromUnitVectors(this.down, this.along.divideScalar(length));
      mesh.scale.set(1, length, 1);
    }
  }

  /** The lamp, and mud that builds up on the bike. */
  setWeather(lamp: number, surface: string, speed: number, rain: number, seconds: number): void {
    this.light.value = lamp;
    const target = surface === 'mud' || surface === 'puddle' ? 0.85 : 0.25;
    if (this.mud.value < target) this.mud.value += (target - this.mud.value) * Math.min(1, seconds * speed * 0.006);
    this.mud.value = Math.max(0.1, this.mud.value - rain * seconds * 0.004);
  }

  /** How far the front brake lever is pulled, 0 to 1. */
  setBrake(amount: number): void {
    this.brakeLever.rotation.y = clamp(amount, 0, 1) * 0.16;
  }
}

type Node3 = ReturnType<typeof vec3>;
