import {
  BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh,
  MeshStandardNodeMaterial, type Node, PlaneGeometry, Quaternion, TubeGeometry, CatmullRomCurve3, Vector3, type CanvasTexture,
} from 'three/webgpu';
import { attribute, cameraViewMatrix, float, int, normalViewGeometry, normalWorld, positionGeometry, positionLocal, positionWorld, sin, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../core/rng.ts';
import { fern, grassTuft, needleSpray, treeCards } from '../view/plantTextures.ts';
import { heightAt, objects } from './mountain.ts';
import { layered, noise2 } from './noise.ts';
import { LAYERS, type GroundTextures } from '../view/groundTextures.ts';
import { ROCK_VARIANTS, SPECIES, TREE_VARIANTS, type Rock, type Species, type Tree } from './objects.ts';
import { along, LEAD_IN, lineHeading, lineX, lineZ, RUN_OUT, sectionAt, stretches, TRAIL_LENGTH } from './trail.ts';

/** Moves the plants. Set by the game, so screenshots repeat. */
export const plantTime = uniform(0);
export const plantWind = uniform(1);

export interface PlantQuality { grass: number; near: number; middle: number; treeShadows: boolean }

const CHUNK = 50;
const SMALL_CHUNK = 20;

/** A square patch with its own colour and a normal that points outwards, so foliage is lit softly. */
function card(width: number, height: number, matrix: Matrix4, lift: Vector3, bend = 0): BufferGeometry {
  const g = new PlaneGeometry(width, height, bend ? 2 : 1, 1);
  if (bend) {
    const p = g.attributes.position as BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setZ(i, -bend * ((p.getX(i) / width + 0.5) ** 2));
  }
  g.applyMatrix4(matrix);
  const p = g.attributes.position as BufferAttribute;
  const n = g.attributes.normal as BufferAttribute;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), 0, p.getZ(i)).multiplyScalar(0.9).add(lift).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

/** Trees are one metre tall here and get their size from the instance. */
function treeGeometry(species: Species, variant: number, detail: number): { wood: BufferGeometry; leaves: BufferGeometry | null } {
  const rng = new Rng(500 + variant * 17 + SPECIES.indexOf(species) * 101);
  const wood: BufferGeometry[] = [];
  const thick = species === 'pine' ? 0.021 : species === 'snag' ? 0.03 : 0.018;
  const trunk = new CylinderGeometry(species === 'snag' ? thick * 0.4 : thick * 0.15, thick, 1, detail > 0 ? 7 : 4, detail > 0 ? 4 : 1, true).translate(0, 0.5, 0);
  if (species !== 'spruce') {
    // A crooked trunk.
    const p = trunk.attributes.position as BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      p.setX(i, p.getX(i) + 0.022 * Math.sin(y * 5 + variant) * y);
      p.setZ(i, p.getZ(i) + 0.022 * Math.cos(y * 4 + variant * 2) * y);
    }
  }
  wood.push(trunk);
  const leaves: BufferGeometry[] = [];
  const m = new Matrix4(); const q = new Quaternion(); const q2 = new Quaternion();
  const X = new Vector3(1, 0, 0); const Y = new Vector3(0, 1, 0); const Z = new Vector3(0, 0, 1);
  const addSpray = (y: number, angle: number, length: number, droop: number, roll: number): void => {
    q.setFromAxisAngle(Y, angle).multiply(q2.setFromAxisAngle(Z, -droop)).multiply(q2.setFromAxisAngle(X, -Math.PI / 2 + roll));
    const out = new Vector3(length / 2, 0, 0).applyQuaternion(q);
    m.compose(new Vector3(0, y, 0).add(out), q, new Vector3(1, 1, 1));
    leaves.push(card(length, length * 0.85, m, new Vector3(0, 0.35, 0), detail > 0 ? length * 0.16 : 0));
  };
  if (species === 'spruce') {
    const rings = detail > 0 ? 19 : 12;
    for (let r = 0; r < rings; r++) {
      const t = r / (rings - 1);
      const y = 0.1 + t * 0.86;
      const length = (0.27 + rng.range(-0.03, 0.03)) * (1 - t) ** 0.85 + 0.035;
      const count = detail > 0 ? 7 : 5;
      for (let i = 0; i < count; i++) addSpray(y + rng.range(-0.015, 0.015), (i / count + r * 0.137) * Math.PI * 2 + rng.range(-0.2, 0.2), length * rng.range(0.8, 1.15), 0.32 - t * 0.6, rng.range(-0.35, 0.35));
    }
  } else if (species === 'pine') {
    const count = detail > 0 ? 74 : 36;
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const y = 0.52 + 0.46 * t + rng.range(-0.02, 0.02);
      addSpray(y, i * 2.4 + rng.range(-0.3, 0.3), (0.2 * Math.sin(Math.PI * (0.22 + t * 0.7)) + 0.05) * rng.range(0.75, 1.2), rng.range(-0.55, 0.15), rng.range(-0.6, 0.6));
    }
  }
  const branches = species === 'snag' ? 9 : species === 'pine' ? 6 : 0;
  for (let i = 0; i < (detail > 0 ? branches : Math.min(4, branches)); i++) {
    const length = species === 'snag' ? rng.range(0.08, 0.24) : rng.range(0.05, 0.1);
    q.setFromAxisAngle(Y, rng.next() * 7).multiply(q2.setFromAxisAngle(Z, -rng.range(0.7, 1.4)));
    m.compose(new Vector3(0, species === 'snag' ? rng.range(0.25, 0.95) : rng.range(0.2, 0.55), 0), q, new Vector3(1, 1, 1));
    wood.push(new CylinderGeometry(0.001, 0.006, length, 4, 1, true).translate(0, length / 2, 0).applyMatrix4(m));
  }
  return { wood: mergeGeometries(wood)!, leaves: leaves.length ? mergeGeometries(leaves)! : null };
}

function rockGeometry(variant: number, detail: number): BufferGeometry {
  const g = new IcosahedronGeometry(1, detail);
  const p = g.attributes.position as BufferAttribute;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // The same place always moves the same way, so the faces stay joined.
    const bump = 0.8 + 0.32 * noise2(v.x * 1.4 + variant * 9, v.y * 1.4 + v.z * 1.9, 90 + variant) + 0.12 * noise2(v.x * 4 + v.z * 3, v.y * 4 - v.z * 2, 95);
    p.setXYZ(i, v.x * bump, v.y * bump * 0.72, v.z * bump);
  }
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  // Shared corners give rounded, weathered rock instead of flat faces.
  const smooth = mergeVertices(g);
  smooth.computeVertexNormals();
  return smooth;
}

function leafMaterial(map: CanvasTexture, sway: number, cut = 0.4, place: Node<'vec2'> = uv()): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.85, metalness: 0 });
  const t = texture(map, place);
  material.colorNode = t.rgb.mul(attribute<'vec3'>('tint', 'vec3'));
  material.opacityNode = t.a;
  material.alphaTest = cut;
  // The instance has already moved positionLocal into the world; positionGeometry is the plant itself.
  const up = positionGeometry.y.max(0);
  const lean = sin(plantTime.mul(1.7).add(positionLocal.x.mul(0.35)).add(positionLocal.z.mul(0.27))).mul(sway).mul(plantWind).mul(up.mul(up));
  material.positionNode = positionLocal.add(vec3(lean, 0, lean.mul(0.6)));
  // The same light on both sides; otherwise every leaf seen from behind turns black.
  material.normalNode = normalViewGeometry;
  return material;
}
function withTint(geometry: BufferGeometry, tints: Float32Array): void {
  geometry.setAttribute('tint', new InstancedBufferAttribute(tints, 3));
}

interface TreeChunk { x: number; z: number; near: Group; middle: Group; far: Group }
interface SmallChunk { x: number; z: number; group: Group }

export class Vegetation {
  readonly group = new Group();
  private readonly chunks: TreeChunk[] = [];
  private readonly small: SmallChunk[] = [];
  private readonly quality: PlantQuality;

  constructor(quality: PlantQuality, textures: GroundTextures) {
    this.quality = quality;
    this.plantTrees();
    this.placeRocks(textures);
    this.coverGround();
    this.growRoots();
  }

  private plantTrees(): void {
    const bark = new MeshStandardNodeMaterial({ roughness: 0.95 });
    const stripes = sin(uv().x.mul(40).add(sin(uv().y.mul(60)).mul(2))).mul(0.18).add(0.85);
    bark.colorNode = attribute<'vec3'>('tint', 'vec3').mul(stripes);
    const needles = { spruce: leafMaterial(needleSpray([58, 84, 44], 31), 0.09), pine: leafMaterial(needleSpray([84, 104, 52], 32), 0.12) };
    // One picture holds all three kinds, so a far group of trees is a single draw call.
    const cards = leafMaterial(treeCards(41), 0.09, 0.35, vec2(uv().x.add(attribute<'float'>('pick', 'float')).div(SPECIES.length), uv().y));
    const shape = (detail: number) => SPECIES.map((s) => Array.from({ length: TREE_VARIANTS }, (_, v) => treeGeometry(s, v, detail)));
    const [full, plain] = [shape(1), shape(0)];
    const flat = mergeGeometries([0, Math.PI / 2].map((turn) => card(0.5, 1, new Matrix4().makeRotationY(turn).setPosition(0, 0.5, 0), new Vector3(0, 0.6, 0))))!;

    const groups = new Map<number, Tree[]>();
    for (const tree of objects.trees) {
      const key = Math.floor(tree.s / CHUNK);
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(tree);
    }
    const m = new Matrix4(); const q = new Quaternion(); const Y = new Vector3(0, 1, 0);
    const fill = (geometry: BufferGeometry, material: MeshStandardNodeMaterial, trees: Tree[], tint: (t: Tree, out: Float32Array, at: number) => void, shadow: boolean): InstancedMesh => {
      const own = geometry.clone();
      const tints = new Float32Array(trees.length * 3);
      const mesh = new InstancedMesh(own, material, trees.length);
      trees.forEach((t, i) => {
        const wide = t.height * (t.species === 'spruce' ? 0.92 : 1);
        m.compose(new Vector3(t.x, t.y, t.z), q.setFromAxisAngle(Y, t.turn), new Vector3(wide, t.height, wide));
        mesh.setMatrixAt(i, m);
        tint(t, tints, i * 3);
      });
      withTint(own, tints);
      mesh.castShadow = shadow; mesh.receiveShadow = shadow;
      mesh.computeBoundingSphere();
      return mesh;
    };
    const leafTint = (t: Tree, out: Float32Array, at: number): void => {
      const k = 0.75 + 0.5 * ((t.turn * 7.13) % 1);
      const warm = (t.turn * 3.7) % 1;
      out[at] = k * (0.95 + warm * 0.3); out[at + 1] = k; out[at + 2] = k * (1 - warm * 0.2);
    };
    const barkColor = { spruce: new Color(0x5a4636), pine: new Color(0x7d5236), snag: new Color(0x8b857d) };
    const woodTint = (t: Tree, out: Float32Array, at: number): void => { barkColor[t.species].toArray(out, at); };
    for (const [key, trees] of groups) {
      const near = new Group(); const middle = new Group(); const far = new Group();
      SPECIES.forEach((species, k) => {
        const kind = trees.filter((t) => t.species === species);
        if (kind.length === 0) return;
        for (let v = 0; v < TREE_VARIANTS; v++) {
          for (const [group, shapes, shadow] of [[near, full, true], [middle, plain, true]] as const) {
            // From further away one shape per kind is enough.
            if (group === middle && v > 0) continue;
            const { wood, leaves } = shapes[k]![v]!;
            const same = group === middle ? kind : kind.filter((t) => t.variant === v);
            if (same.length === 0) continue;
            group.add(fill(wood, bark, same, woodTint, shadow && this.quality.treeShadows));
            if (leaves) group.add(fill(leaves, needles[species as 'spruce' | 'pine'], same, leafTint, shadow && this.quality.treeShadows));
          }
        }
      });
      const distant = fill(flat, cards, trees, leafTint, false);
      distant.geometry.setAttribute('pick', new InstancedBufferAttribute(Float32Array.from(trees, (t) => SPECIES.indexOf(t.species)), 1));
      far.add(distant);
      near.visible = middle.visible = far.visible = false;
      this.group.add(near, middle, far);
      const s = (key + 0.5) * CHUNK;
      this.chunks.push({ x: along(lineX, s), z: along(lineZ, s), near, middle, far });
    }
  }

  private placeRocks(textures: GroundTextures): void {
    const material = new MeshStandardNodeMaterial({ roughness: 0.82 });
    const top = smoothstep(0.55, 0.9, normalWorld.y);
    // The scan is laid on from three sides, so it never smears.
    const p = positionWorld.div(1.7);
    const facing = normalWorld.abs().pow(4).toVar();
    const share = facing.div(facing.x.add(facing.y).add(facing.z));
    const layer = int(LAYERS.indexOf('rock'));
    const on = (map: GroundTextures['color']): Node<'vec4'> =>
      texture(map, p.zy).depth(layer).mul(share.x).add(texture(map, p.xz).depth(layer).mul(share.y)).add(texture(map, p.xy).depth(layer).mul(share.z));
    const detail = on(textures.detail).toVar();
    material.colorNode = on(textures.color).rgb.mul(1.35).mul(float(1).sub(top.mul(0.2))).add(vec3(0.012, 0.02, 0.003).mul(top));
    material.roughnessNode = detail.z;
    material.aoNode = detail.w;
    const slope = detail.xy.mul(2).sub(1).mul(1.4);
    const bump = vec3(slope.x.mul(share.y.add(share.z)), slope.y.mul(share.z.add(share.x)).negate(), slope.y.mul(share.y).add(slope.x.mul(share.x)));
    material.normalNode = cameraViewMatrix.transformDirection(normalWorld.add(bump).normalize());
    const shapes = Array.from({ length: ROCK_VARIANTS }, (_, v) => rockGeometry(v, 3));
    const m = new Matrix4(); const q = new Quaternion(); const Y = new Vector3(0, 1, 0);
    const groups = new Map<string, Rock[]>();
    for (const rock of objects.rocks) {
      const key = `${Math.floor(rock.s / 250)}-${rock.variant}`;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(rock);
    }
    for (const rocks of groups.values()) {
      const mesh = new InstancedMesh(shapes[rocks[0]!.variant]!, material, rocks.length);
      rocks.forEach((r, i) => mesh.setMatrixAt(i, m.compose(new Vector3(r.x, r.y + r.size * 0.18, r.z), q.setFromAxisAngle(Y, r.turn), new Vector3(r.size, r.size, r.size))));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
  }

  /** Grass, ferns and loose stones close to the trail. At speed these make the ground rush past. */
  private coverGround(): void {
    const tuft = mergeGeometries([0, 1.05, 2.1].map((turn) => card(1, 0.5, new Matrix4().makeRotationY(turn).setPosition(0, 0.24, 0), new Vector3(0, 2.6, 0))))!;
    const grass = leafMaterial(grassTuft(21), 0.16, 0.35);
    const ferns = leafMaterial(fern(22), 0.12, 0.35);
    const stoneMaterial = new MeshStandardNodeMaterial({ roughness: 0.9 });
    stoneMaterial.colorNode = attribute<'vec3'>('tint', 'vec3');
    const stone = rockGeometry(1, 1);
    const m = new Matrix4(); const q = new Quaternion(); const Y = new Vector3(0, 1, 0);
    const PLAN = [
      { grass: 520, ferns: 0, stones: 260, tint: [1.15, 0.98, 0.62] }, { grass: 260, ferns: 330, stones: 110, tint: [0.72, 0.85, 0.5] },
      { grass: 420, ferns: 60, stones: 120, tint: [0.62, 0.72, 0.42] }, { grass: 170, ferns: 0, stones: 340, tint: [0.6, 0.64, 0.45] },
    ] as const;
    for (let from = -LEAD_IN + 4; from < TRAIL_LENGTH + RUN_OUT - SMALL_CHUNK; from += SMALL_CHUNK) {
      const rng = new Rng(9000 + from);
      const plan = PLAN[sectionAt(from + 10)]!;
      const group = new Group();
      const make = (geometry: BufferGeometry, material: MeshStandardNodeMaterial, count: number, inner: number, outer: number,
        size: () => number, tint: (out: Float32Array, at: number) => void, sink: number, flatten: number): void => {
        if (count === 0) return;
        const own = geometry.clone();
        const tints = new Float32Array(count * 3);
        const mesh = new InstancedMesh(own, material, count);
        for (let i = 0; i < count; i++) {
          let u = 0; let s = 0;
          // Grows in patches.
          for (let tries = 0; tries < 4; tries++) {
            s = from + rng.next() * SMALL_CHUNK;
            u = (rng.next() < 0.5 ? -1 : 1) * (inner + rng.next() ** 1.5 * (outer - inner));
            if (material === stoneMaterial || layered(s / 6, u / 6, 2, 71) > -0.12) break;
          }
          const heading = along(lineHeading, s);
          const x = along(lineX, s) + Math.cos(heading) * u; const z = along(lineZ, s) - Math.sin(heading) * u;
          const k = size();
          m.compose(new Vector3(x, heightAt(x, z) - sink * k, z), q.setFromAxisAngle(Y, rng.next() * 6.3), new Vector3(k, k * flatten, k));
          mesh.setMatrixAt(i, m);
          tint(tints, i * 3);
        }
        withTint(own, tints);
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        group.add(mesh);
      };
      const leaf = (out: Float32Array, at: number): void => {
        const k = rng.range(0.65, 1.15);
        out[at] = plan.tint[0] * k * rng.range(0.9, 1.15); out[at + 1] = plan.tint[1] * k; out[at + 2] = plan.tint[2] * k;
      };
      const stoneTint = (out: Float32Array, at: number): void => {
        const k = rng.range(0.55, 1.15);
        out[at] = 0.22 * k; out[at + 1] = 0.18 * k; out[at + 2] = 0.14 * k;
      };
      make(tuft, grass, Math.round(plan.grass * this.quality.grass), 3.6, 19, () => rng.range(0.45, 1.05), leaf, 0.02, 1);
      make(tuft, ferns, Math.round(plan.ferns * this.quality.grass), 4, 19, () => rng.range(0.6, 1.3), leaf, 0.02, 1.1);
      make(stone, stoneMaterial, Math.round(plan.stones * Math.min(1, this.quality.grass + 0.3)), 0.3, 11, () => 0.02 + 0.09 * rng.next() ** 3, stoneTint, 0.15, 0.8);
      const s = from + SMALL_CHUNK / 2;
      this.small.push({ x: along(lineX, s), z: along(lineZ, s), group });
      this.group.add(group);
    }
  }

  /** Real roots lie on the ridges that the wheels feel. */
  private growRoots(): void {
    const material = new MeshStandardNodeMaterial({ roughness: 0.7 });
    material.colorNode = vec3(0.13, 0.085, 0.052).mul(sin(uv().x.mul(90)).mul(0.15).add(0.9));
    const rng = new Rng(61);
    for (const r of stretches) {
      if (r.name !== 'roots') continue;
      const tubes: BufferGeometry[] = [];
      for (let n = Math.ceil((r.from * 2 - Math.PI / 2) / (Math.PI * 2)); ; n++) {
        const goal = Math.PI / 2 + n * Math.PI * 2;
        if (goal / 2 > r.to) break;
        const points: Vector3[] = [];
        for (let u = -5.5; u <= 5.5; u += 0.5) {
          // Where the bump in heightAt is highest: s * 2 + u * 0.7 + sin(u * 1.1 + s * 0.3) = goal.
          let s = goal / 2;
          for (let k = 0; k < 5; k++) s = (goal - u * 0.7 - Math.sin(u * 1.1 + s * 0.3)) / 2;
          const h = along(lineHeading, s);
          const x = along(lineX, s) + Math.cos(h) * u; const z = along(lineZ, s) - Math.sin(h) * u;
          points.push(new Vector3(x, heightAt(x, z) - 0.015 - Math.abs(u) * 0.006, z));
        }
        const thick = rng.range(0.03, 0.055);
        tubes.push(new TubeGeometry(new CatmullRomCurve3(points), 40, thick, 6));
        // A thinner side root.
        const at = 4 + Math.floor(rng.next() * 12);
        const start = points[at]!; const angle = rng.next() * 6.3;
        const side = Array.from({ length: 6 }, (_, i) => {
          const x = start.x + Math.cos(angle + i * 0.12) * i * 0.3; const z = start.z + Math.sin(angle + i * 0.12) * i * 0.3;
          return new Vector3(x, heightAt(x, z) - 0.004 * i, z);
        });
        tubes.push(new TubeGeometry(new CatmullRomCurve3(side), 12, thick * 0.55, 5));
      }
      const mesh = new Mesh(mergeGeometries(tubes)!, material);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  /** Shows everything once, so shaders and buffers are ready before riding. The next update hides it again. */
  showAll(): void {
    for (const c of this.chunks) c.near.visible = c.middle.visible = c.far.visible = true;
    for (const c of this.small) c.group.visible = true;
  }

  /** Shows the right version of everything for where the rider is. */
  update(x: number, z: number, seconds: number, wind: number): void {
    plantTime.value += seconds;
    plantWind.value = 0.6 + Math.abs(wind) * 0.35;
    const { near, middle } = this.quality;
    for (const c of this.chunks) {
      const d = Math.hypot(c.x - x, c.z - z);
      c.near.visible = d < near;
      c.middle.visible = d >= near && d < middle;
      c.far.visible = d >= middle && d < 900;
    }
    for (const c of this.small) c.group.visible = Math.hypot(c.x - x, c.z - z) < 58;
  }
}
