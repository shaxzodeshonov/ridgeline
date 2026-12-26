import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LinearFilter, LinearMipmapLinearFilter,
  Matrix4, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, OrthographicCamera, Quaternion, RenderTarget, Scene, Sphere, SRGBColorSpace, TextureLoader, Vector3,
  type DataArrayTexture, type Material, type Node, type Texture, type WebGPURenderer,
} from 'three/webgpu';
import {
  attribute, cameraPosition, float, int, mix, normalLocal, positionLocal, positionWorld, smoothstep, texture, transformNormalToView, uv, vec2, vec3, vec4, varying,
} from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { look } from '../view/look.ts';
import type { QualityLevel } from '../view/quality.ts';
import { still } from '../view/still.ts';
import type { GroundWorkers } from './groundWorkers.ts';
import { ROCK_RADIUS, scatter, type Scatter } from './scatter.ts';
import { PATCH, SMALL_KINDS, type SmallData, type SmallKind } from './terrainTile.ts';
import { deadShape, fernShape, firShape, grassShape, pineShape, stoneShape, twigShape } from './treeShapes.ts';

const ROCKS_SEEN = 170;
/** Trees are sorted again after moving this far. */
const STEP = 5;
const TREE_KINDS = ['fir', 'pine', 'dead'] as const;
const VARIANTS = 4;
/** Cells across and down in the picture of far trees. */
const SHEET_X = 8;
const SHEET_Y = 2;
const CARD = { width: 6.4, height: 12.6, below: 0.4 };

/** Bends with the wind, more towards the top. Works on positions that are already in the world. */
const sway = (height: Node<'float'>, strength: number): Node<'vec3'> => {
  const p = positionLocal;
  const gust = p.x.mul(0.11).add(p.z.mul(0.13)).add(look.time.mul(1.4)).sin().mul(0.6).add(p.x.mul(0.37).sub(p.z.mul(0.29)).add(look.time.mul(3.1)).sin().mul(0.4)).add(0.7);
  const push = look.wind.mul(gust.mul(strength)).mul(height);
  return vec3(push.x, 0, push.y);
};

/** Light shining through leaves when looking towards the sun. */
const through = (color: Node<'vec3'>, amount: number): Node<'vec3'> => {
  const view = positionWorld.sub(cameraPosition).normalize();
  return color.mul(look.sunColor).mul(view.dot(look.sunDirection).max(0).pow(3)).mul(amount).mul(float(1).sub(look.cloud));
};

interface Batch { mesh: InstancedMesh; count: number }

export class Vegetation {
  readonly group = new Group();
  private readonly near = new Map<string, Batch>();
  private readonly middle = new Map<string, Batch>();
  private readonly rocks: Batch[] = [];
  private readonly cards: Batch;
  private readonly cardCells: InstancedBufferAttribute;
  private readonly small: SmallThings;
  private readonly level: QualityLevel;
  private lastX = Infinity;
  private lastZ = Infinity;
  private readonly matrix = new Matrix4();
  private readonly spot = new Vector3();
  private readonly turn = new Quaternion();
  private readonly size = new Vector3();
  private readonly up = new Vector3(0, 1, 0);

  static async create(renderer: WebGPURenderer, workers: GroundWorkers, colors: DataArrayTexture, level: QualityLevel): Promise<Vegetation> {
    const base = `${import.meta.env.BASE_URL}assets/`;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const [picture, rocks] = await Promise.all([
      new TextureLoader().loadAsync(`${base}textures/tree.webp`),
      loader.loadAsync(`${base}models/rocks.glb`),
    ]);
    picture.colorSpace = SRGBColorSpace;
    picture.wrapT = 1000;
    picture.anisotropy = 4;
    const stones: Mesh<BufferGeometry, MeshStandardNodeMaterial>[] = [];
    rocks.scene.updateMatrixWorld(true);
    rocks.scene.traverse((o) => { if ((o as Mesh).isMesh) stones.push(o as Mesh<BufferGeometry, MeshStandardNodeMaterial>); });
    const v = new Vegetation(workers, picture, stones, colors, level);
    v.drawCards(renderer, picture);
    return v;
  }

  private constructor(workers: GroundWorkers, picture: Texture, stones: Mesh<BufferGeometry, MeshStandardNodeMaterial>[], colors: DataArrayTexture, level: QualityLevel) {
    this.level = level;
    const leaves = new MeshStandardNodeMaterial({ side: DoubleSide, metalness: 0, roughness: 0.85 });
    const sampled = texture(picture, uv());
    // Every tree has its own shade of green, taken from where it stands.
    const shade = varying(texture(colors, positionLocal.xz.mul(0.031)).depth(int(5)).level(float(4)).a);
    const isBark = uv().x.step(float(2 / 3)).oneMinus();
    const needle = sampled.rgb.mul(0.62).mul(mix(vec3(0.62, 0.78, 0.62), vec3(1.05, 1, 0.72), shade));
    const paint = mix(needle, sampled.rgb.mul(1.15), isBark);
    leaves.colorNode = paint.mul(look.wetness.mul(-0.35).add(1));
    leaves.opacityNode = sampled.a;
    leaves.alphaTest = 0.35;
    leaves.normalNode = transformNormalToView(normalLocal).normalize();
    leaves.emissiveNode = through(needle, 0.16).mul(isBark.oneMinus());
    leaves.positionNode = still(() => positionLocal.add(sway(attribute<'vec3'>('position', 'vec3').y.mul(0.12).pow(2), 0.012)));
    this.leaves = leaves;

    const shapes = { fir: firShape, pine: pineShape, dead: deadShape };
    for (const kind of TREE_KINDS) {
      for (let i = 0; i < VARIANTS; i++) {
        this.near.set(kind + i, this.batch(shapes[kind](i, false), leaves, 60, true));
        this.middle.set(kind + i, this.batch(shapes[kind](i, true), leaves, 220, true));
      }
    }

    // Rocks: moved to the middle and sized so that ROCK_RADIUS is true for every one.
    for (const stone of stones.slice(0, VARIANTS)) {
      const g = plainNumbers(stone.geometry).applyMatrix4(stone.matrixWorld);
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      const scale = (ROCK_RADIUS * 2) / Math.max(max.x - min.x, max.z - min.z);
      g.translate(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2).scale(scale, scale, scale);
      const from = stone.material;
      const material = new MeshStandardNodeMaterial({ map: from.map, normalMap: from.normalMap, roughnessMap: from.roughnessMap, metalness: 0 });
      material.colorNode = texture(from.map!, uv()).rgb.mul(vec3(0.95, 0.9, 0.85)).mul(look.wetness.mul(-0.45).add(1));
      material.roughnessNode = texture(from.roughnessMap!, uv()).g.mul(look.wetness.mul(-0.6).add(1));
      material.positionNode = still(() => positionLocal);
      this.rocks.push(this.batch(g, material, 260, true));
    }

    this.sheet = new RenderTarget(2048, 1024, { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
    const card = new MeshStandardNodeMaterial({ side: DoubleSide, metalness: 0, roughness: 0.9 });
    const cell = attribute<'float'>('cell', 'float');
    const at = vec2(cell.mod(SHEET_X).add(uv().x).div(SHEET_X), cell.div(SHEET_X).floor().add(uv().y.oneMinus()).div(SHEET_Y));
    const flat = texture(this.sheet.texture, varying(at));
    card.colorNode = flat.rgb.div(flat.a.max(0.2)).mul(0.62).mul(mix(vec3(0.62, 0.78, 0.62), vec3(1.05, 1, 0.72), shade)).mul(look.wetness.mul(-0.35).add(1));
    card.opacityNode = flat.a;
    card.alphaTest = 0.3;
    card.positionNode = still(() => positionLocal);
    card.normalNode = transformNormalToView(normalLocal).normalize();
    this.cards = this.batch(cardShape(), card, scatter.length, false);
    this.cardCells = new InstancedBufferAttribute(new Float32Array(scatter.length), 1);
    this.cardCells.setUsage(DynamicDrawUsage);
    this.cards.mesh.geometry.setAttribute('cell', this.cardCells);

    this.small = new SmallThings(workers, picture, colors, level.plants);
    this.group.add(this.small.group);
  }

  private readonly sheet: RenderTarget;
  private readonly leaves: MeshStandardNodeMaterial;

  private batch(geometry: BufferGeometry, material: Material, most: number, shadow: boolean): Batch {
    const mesh = new InstancedMesh(geometry, material, most);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    // The list already holds only what is near, so the test by one big ball would never help.
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return { mesh, count: 0 };
  }

  /** Photographs every full tree once, for the flat trees far away. */
  private drawCards(renderer: WebGPURenderer, picture: Texture): void {
    const scene = new Scene();
    const plain = new MeshBasicNodeMaterial({ side: DoubleSide });
    const sampled = texture(picture, uv());
    // Darker inside and at the bottom, as on the real tree.
    const depth = smoothstep(0, 1.6, attribute<'vec3'>('position', 'vec3').xz.length()).mul(0.55).add(0.45);
    plain.colorNode = vec4(sampled.rgb.mul(depth), 1);
    plain.opacityNode = sampled.a;
    plain.alphaTest = 0.35;
    TREE_KINDS.forEach((kind, k) => {
      for (let i = 0; i < VARIANTS; i++) {
        const mesh = new Mesh(this.near.get(kind + i)!.mesh.geometry, plain);
        const cell = k * VARIANTS + i;
        mesh.position.set(((cell % SHEET_X) + 0.5) * CARD.width, -Math.floor(cell / SHEET_X) * CARD.height - CARD.height + CARD.below, 0);
        scene.add(mesh);
      }
    });
    const camera = new OrthographicCamera(0, CARD.width * SHEET_X, 0, -CARD.height * SHEET_Y, -20, 20);
    const color = renderer.getClearColor(new Color());
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.sheet);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.setClearColor(color, alpha);
    plain.dispose();
  }

  get missing(): number {
    return this.small.missing;
  }

  /** Puts one of everything in the scene, so the graphics chip prepares it while loading and not mid-ride. */
  showEverything(): void {
    for (const b of [...this.near.values(), ...this.middle.values(), ...this.rocks, this.cards]) {
      b.mesh.count = Math.max(1, b.count);
      b.mesh.visible = true;
    }
    this.small.showEverything();
    this.lastX = Infinity;
  }

  /** Sorts the trees again at the next update, wherever the camera is. */
  refresh(): void {
    this.lastX = Infinity;
  }

  update(x: number, z: number): void {
    this.small.update(x, z);
    if (Math.hypot(x - this.lastX, z - this.lastZ) < STEP) return;
    this.lastX = x;
    this.lastZ = z;
    for (const b of this.near.values()) b.count = 0;
    for (const b of this.middle.values()) b.count = 0;
    for (const b of this.rocks) b.count = 0;
    this.cards.count = 0;
    const { treesNear, treesMiddle, treesFar } = this.level;
    for (let i = 0; i < scatter.length; i++) {
      const o = scatter[i]!;
      const dx = o.x - x;
      const dz = o.z - z;
      const away = Math.sqrt(dx * dx + dz * dz);
      if (o.kind === 'rock') {
        if (away < ROCKS_SEEN * Math.min(1, 0.3 + o.scale)) this.put(this.rocks[o.variant % this.rocks.length]!, o, 1);
      } else if (away < treesNear) this.put(this.near.get(KEYS[o.kind][o.variant]!)!, o, 1);
      else if (away < treesMiddle) this.put(this.middle.get(KEYS[o.kind][o.variant]!)!, o, 1);
      else if (away < treesFar) {
        if (this.put(this.cards, o, 1)) this.cardCells.array[this.cards.count - 1] = TREE_KINDS.indexOf(o.kind) * VARIANTS + o.variant;
      }
    }
    for (const b of this.near.values()) finish(b);
    for (const b of this.middle.values()) finish(b);
    for (const b of this.rocks) finish(b);
    finish(this.cards);
    this.cardCells.needsUpdate = true;
  }

  private put(batch: Batch, o: Scatter, stretch: number): boolean {
    if (batch.count >= batch.mesh.instanceMatrix.count) return false;
    this.matrix.compose(this.spot.set(o.x, o.y, o.z), this.turn.setFromAxisAngle(this.up, o.turn), this.size.set(o.scale, o.scale * stretch, o.scale));
    batch.mesh.setMatrixAt(batch.count++, this.matrix);
    return true;
  }

  /** Shared with anything else that needs the tree picture. */
  get treeMaterial(): MeshStandardNodeMaterial {
    return this.leaves;
  }
}

/** Packed 16-bit coordinates would be cut off when the shape is resized. */
function plainNumbers(from: BufferGeometry): BufferGeometry {
  const g = new BufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'tangent']) {
    const a = from.getAttribute(name);
    if (!a) continue;
    const values = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) values[i * a.itemSize + c] = a.getComponent(i, c);
    g.setAttribute(name, new BufferAttribute(values, a.itemSize));
  }
  g.setIndex(from.index);
  return g;
}

/** Ready-made names, so sorting trees creates nothing. */
const KEYS: Record<'fir' | 'pine' | 'dead', string[]> = {
  fir: [0, 1, 2, 3].map((i) => `fir${i}`), pine: [0, 1, 2, 3].map((i) => `pine${i}`), dead: [0, 1, 2, 3].map((i) => `dead${i}`),
};

function finish(b: Batch): void {
  b.mesh.count = b.count;
  b.mesh.visible = b.count > 0;
  b.mesh.instanceMatrix.needsUpdate = true;
}

/** Two crossed pictures. */
function cardShape(): BufferGeometry {
  const g = new BufferGeometry();
  const w = CARD.width / 2;
  const [low, high] = [-CARD.below, CARD.height - CARD.below];
  g.setAttribute('position', new BufferAttribute(new Float32Array([
    -w, low, 0, w, low, 0, w, high, 0, -w, high, 0, 0, low, -w, 0, low, w, 0, high, w, 0, high, -w,
  ]), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array([
    -0.6, 0.6, 0.4, 0.6, 0.6, 0.4, 0.3, 0.9, 0.2, -0.3, 0.9, 0.2, 0.4, 0.6, -0.6, 0.4, 0.6, 0.6, 0.2, 0.9, 0.3, 0.2, 0.9, -0.3,
  ]), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1]), 2));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return g;
}

/** How far each kind of small thing is drawn, and the most of them in one patch. */
const SMALL: Record<SmallKind, { far: number; most: number }> = {
  grass: { far: 42, most: 3600 }, fern: { far: 48, most: 270 }, stone: { far: 30, most: 360 }, twig: { far: 22, most: 135 },
};

interface PatchSlot { key: string; x: number; z: number; meshes: Record<SmallKind, Mesh>; used: number; ready: boolean; job: number }

/** Grass, ferns, stones and twigs near the camera, in square patches built by the workers. */
class SmallThings {
  readonly group = new Group();
  missing = 1;
  private readonly slots = new Map<string, PatchSlot>();
  private readonly spare: PatchSlot[] = [];
  private readonly shapes: Record<SmallKind, BufferGeometry>;
  private readonly materials: Record<SmallKind, MeshStandardNodeMaterial>;
  private readonly workers: GroundWorkers;
  /** How many of the plants are drawn, 0 to 1. */
  private readonly share: number;
  private stamp = 0;
  private lastX = Infinity;
  private lastZ = Infinity;
  private changed = false;

  constructor(workers: GroundWorkers, picture: Texture, colors: DataArrayTexture, share: number) {
    this.workers = workers;
    this.share = share;
    this.shapes = { grass: grassShape(), fern: fernShape(), stone: stoneShape(), twig: twigShape() };
    this.materials = {
      grass: this.material('grass', () => {
        const t = uv();
        const dry = mix(vec3(0.12, 0.14, 0.035), vec3(0.25, 0.2, 0.08), t.x);
        return mix(dry.mul(0.28), dry.mul(1.25), t.y);
      }),
      fern: this.material('fern', () => mix(vec3(0.03, 0.07, 0.015), vec3(0.11, 0.2, 0.05), uv().y)),
      stone: this.material('stone', () => texture(colors, positionWorld.xz.mul(1.3).add(positionWorld.y)).depth(int(3)).rgb.mul(vec3(0.36, 0.33, 0.31))),
      twig: this.material('twig', () => texture(picture, uv()).rgb.mul(0.9)),
    };
  }

  /** Every plant is described by eight numbers. This turns them into a place in the world. */
  private material(kind: SmallKind, color: () => Node<'vec3'>): MeshStandardNodeMaterial {
    const soft = kind === 'grass' || kind === 'fern';
    const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: soft ? 0.8 : 0.9, side: soft ? DoubleSide : 0 });
    const spot = attribute<'vec4'>('spot', 'vec4');
    const turned = attribute<'vec4'>('turned', 'vec4');
    const spin = (v: Node<'vec3'>): Node<'vec3'> => {
      const c = turned.x.cos();
      const s = turned.x.sin();
      return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
    };
    m.positionNode = still(() => {
      const shape = attribute<'vec3'>('position', 'vec3');
      const away = spot.xz.sub(cameraPosition.xz).length();
      // Shrinks into the ground with distance instead of popping away.
      const grown = smoothstep(SMALL[kind].far, SMALL[kind].far * 0.6, away.add(turned.y.mul(6)));
      const local = spin(shape).mul(spot.w).mul(grown).toVar();
      // Follows the slope of the ground.
      const place = local.add(vec3(0, local.x.mul(turned.z).add(local.z.mul(turned.w)), 0)).add(spot.xyz).toVar();
      if (soft) {
        const wave = spot.x.mul(0.6).add(spot.z.mul(0.5)).add(look.time.mul(2.6)).sin().mul(0.5).add(spot.x.mul(1.9).sub(spot.z.mul(1.7)).add(look.time.mul(5.3)).sin().mul(0.3)).add(0.6);
        const push = look.wind.mul(wave).mul(shape.y.mul(shape.y)).mul(kind === 'grass' ? 0.16 : 0.05);
        place.addAssign(vec3(push.x, 0, push.y));
      }
      return place;
    });
    const normal = spin(attribute<'vec3'>('normal', 'vec3'));
    m.normalNode = transformNormalToView(soft ? normal.add(vec3(0, 0.6, 0)) : normal).normalize();
    const paint = color().mul(varying(turned.y.mul(0.55).add(0.72))).mul(look.wetness.mul(-0.4).add(1));
    m.colorNode = paint;
    if (!soft) m.roughnessNode = look.wetness.mul(-0.55).add(0.9);
    if (soft) m.emissiveNode = through(paint, 0.22).mul(uv().y);
    return m;
  }

  showEverything(): void {
    const slot = this.slots.values().next().value;
    if (!slot) return;
    for (const kind of SMALL_KINDS) {
      const { mesh, g } = { mesh: slot.meshes[kind], g: slot.meshes[kind].geometry as InstancedBufferGeometry };
      mesh.visible = true;
      mesh.frustumCulled = false;
      this.restore.push(() => { mesh.frustumCulled = true; if (g.instanceCount === 1) g.instanceCount = 0; });
      g.instanceCount = Math.max(1, g.instanceCount);
    }
    this.changed = true;
  }
  private readonly restore: (() => void)[] = [];

  update(x: number, z: number): void {
    while (this.restore.length > 0) this.restore.pop()!();
    if (!this.changed && Math.hypot(x - this.lastX, z - this.lastZ) < 2) return;
    this.changed = false;
    this.lastX = x;
    this.lastZ = z;
    this.stamp++;
    this.missing = 0;
    const reach = SMALL.fern.far;
    const [i0, i1] = [Math.floor((x - reach) / PATCH), Math.floor((x + reach) / PATCH)];
    const [j0, j1] = [Math.floor((z - reach) / PATCH), Math.floor((z + reach) / PATCH)];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const [px, pz] = [i * PATCH, j * PATCH];
        const away = Math.hypot(Math.max(px - x, 0, x - px - PATCH), Math.max(pz - z, 0, z - pz - PATCH));
        if (away > reach) continue;
        const key = `${i},${j}`;
        let slot = this.slots.get(key);
        if (!slot) {
          slot = this.spare.pop() ?? this.createSlot();
          Object.assign(slot, { key, x: px, z: pz, ready: false });
          const mine = slot;
          slot.job = this.workers.patch(px, pz, away / 40, (data) => this.fill(mine, data));
          this.slots.set(key, slot);
        }
        slot.used = this.stamp;
        if (!slot.ready) this.missing++;
        for (const kind of SMALL_KINDS) {
          const mesh = slot.meshes[kind];
          mesh.visible = slot.ready && away < SMALL[kind].far && (mesh.geometry as InstancedBufferGeometry).instanceCount > 0;
        }
      }
    }
    for (const [key, slot] of this.slots) {
      if (slot.used === this.stamp) continue;
      if (!slot.ready && !this.workers.cancel(slot.job)) slot.job = 0;
      for (const kind of SMALL_KINDS) slot.meshes[kind].visible = false;
      this.slots.delete(key);
      this.spare.push(slot);
    }
    this.workers.pump();
  }

  private fill(slot: PatchSlot, data: SmallData): void {
    for (const kind of SMALL_KINDS) {
      const g = slot.meshes[kind].geometry as InstancedBufferGeometry;
      const spot = g.getAttribute('spot') as InstancedBufferAttribute;
      const turned = g.getAttribute('turned') as InstancedBufferAttribute;
      const from = data[kind];
      const count = Math.floor(Math.min(from.length / 8, SMALL[kind].most) * this.share);
      let [low, high] = [Infinity, -Infinity];
      for (let i = 0; i < count; i++) {
        // Skips evenly, so fewer plants do not leave empty corners.
        const j = Math.floor(i / this.share) * 8;
        for (let c = 0; c < 4; c++) {
          spot.array[i * 4 + c] = from[j + c]!;
          turned.array[i * 4 + c] = from[j + 4 + c]!;
        }
        // The second number becomes a plain 0 to 1.
        low = Math.min(low, from[j + 1]!);
        high = Math.max(high, from[j + 1]!);
      }
      g.instanceCount = count;
      spot.needsUpdate = true;
      turned.needsUpdate = true;
      if (count > 0) {
        g.boundingSphere!.center.set(slot.x + PATCH / 2, (low + high) / 2, slot.z + PATCH / 2);
        g.boundingSphere!.radius = Math.hypot(PATCH / 2, PATCH / 2, (high - low) / 2 + 1);
      }
    }
    slot.ready = true;
    this.changed = true;
  }

  private createSlot(): PatchSlot {
    const meshes = {} as Record<SmallKind, Mesh>;
    for (const kind of SMALL_KINDS) {
      const shape = this.shapes[kind];
      const g = new InstancedBufferGeometry();
      g.index = shape.index;
      for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, shape.getAttribute(name));
      g.setAttribute('spot', new InstancedBufferAttribute(new Float32Array(SMALL[kind].most * 4), 4));
      g.setAttribute('turned', new InstancedBufferAttribute(new Float32Array(SMALL[kind].most * 4), 4));
      g.instanceCount = 0;
      g.boundingSphere = new Sphere(new Vector3(), 1);
      const mesh = new Mesh(g, this.materials[kind]);
      mesh.receiveShadow = true;
      mesh.visible = false;
      this.group.add(mesh);
      meshes[kind] = mesh;
    }
    return { key: '', x: 0, z: 0, meshes, used: 0, ready: false, job: 0 };
  }
}
