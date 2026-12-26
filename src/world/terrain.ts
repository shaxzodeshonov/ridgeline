import { BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3, type Material } from 'three/webgpu';
import { mountainBounds } from './mountain.ts';
import type { GroundWorkers } from './groundWorkers.ts';
import { TILE_VERTICES, tileIndex, type TileData } from './terrainTile.ts';

/** Tiles from 16 m (points 0.25 m apart) to 512 m (points 8 m apart). */
const SMALLEST = 16;
const LARGEST = 512;
/** A tile is split when it is closer than its own size times this. */
const SPLIT = 1.05;
/** Tiles are ordered a little before they are needed. */
const AHEAD = 1.35;
const POOL = 260;

interface Node {
  x: number; z: number; size: number;
  children: Node[] | null;
  slot: Slot | null;
  job: number;
  /** Last update that wanted it. */
  used: number;
}
interface Slot { mesh: Mesh<BufferGeometry, Material>; node: Node | null }

/** The visible ground: small tiles near the camera, large ones far away. */
export class Terrain {
  readonly group = new Group();
  private readonly roots: Node[] = [];
  private readonly slots: Slot[] = [];
  private readonly free: Slot[] = [];
  private readonly workers: GroundWorkers;
  private readonly material: Material;
  private readonly index = new BufferAttribute(tileIndex(), 1);
  private stamp = 0;
  private lastX = Infinity;
  private lastZ = Infinity;
  private changed = false;
  /** Tiles that should be on screen but are not ready yet. */
  missing = 1;

  constructor(workers: GroundWorkers, material: Material) {
    this.workers = workers;
    this.material = material;
    const { minX, maxX, minZ, maxZ } = mountainBounds;
    for (let z = Math.floor(minZ / LARGEST) * LARGEST; z < maxZ; z += LARGEST) {
      for (let x = Math.floor(minX / LARGEST) * LARGEST; x < maxX; x += LARGEST) this.roots.push(this.node(x, z, LARGEST));
    }
  }

  private node(x: number, z: number, size: number): Node {
    return { x, z, size, children: null, slot: null, job: 0, used: 0 };
  }

  /** Call every frame. Does nothing until the camera has moved or a tile has arrived. */
  update(x: number, z: number): void {
    if (!this.changed && Math.hypot(x - this.lastX, z - this.lastZ) < 1.5) return;
    this.changed = false;
    this.lastX = x;
    this.lastZ = z;
    this.stamp++;
    this.missing = 0;
    for (const slot of this.slots) slot.mesh.visible = false;
    for (const root of this.roots) this.choose(root, x, z);
    // Tiles nobody asked for any more give their place back, but only when places run short.
    if (this.free.length < 24 && this.slots.length >= POOL) {
      for (const slot of this.slots) {
        if (slot.node && slot.node.used < this.stamp - 40) this.release(slot);
      }
    }
    this.workers.pump();
  }

  private distance(node: Node, x: number, z: number): number {
    const dx = Math.max(node.x - x, 0, x - node.x - node.size);
    const dz = Math.max(node.z - z, 0, z - node.z - node.size);
    return Math.hypot(dx, dz);
  }

  /** Shows this tile, or its four quarters when they are near and ready. Returns false if there is nothing to show. */
  private choose(node: Node, x: number, z: number): boolean {
    node.used = this.stamp;
    const away = this.distance(node, x, z);
    if (!node.slot) this.request(node, away);
    if (node.size > SMALLEST && away < node.size * AHEAD) {
      const children = node.children ??= this.split(node);
      const wanted = away < node.size * SPLIT;
      let ready = true;
      for (const child of children) {
        child.used = this.stamp;
        if (child.slot) continue;
        ready = false;
        this.request(child, this.distance(child, x, z));
        if (wanted) this.missing++;
      }
      if (wanted && ready) {
        for (const child of children) this.choose(child, x, z);
        return true;
      }
    }
    if (!node.slot) {
      this.missing++;
      return false;
    }
    node.slot.mesh.visible = true;
    return true;
  }

  private split(node: Node): Node[] {
    const half = node.size / 2;
    return [0, 1, 2, 3].map((i) => this.node(node.x + (i & 1) * half, node.z + (i >> 1) * half, half));
  }

  private request(node: Node, away: number): void {
    // Large tiles first: they are the ones that would leave a hole.
    const priority = away / node.size - node.size / 64;
    if (node.job) this.workers.setPriority(node.job, priority);
    else node.job = this.workers.tile(node.x, node.z, node.size, priority, (data) => this.place(node, data));
  }

  private place(node: Node, data: TileData): void {
    node.job = 0;
    const slot = this.free.pop() ?? this.createSlot();
    slot.node = node;
    node.slot = slot;
    const { mesh } = slot;
    const { geometry } = mesh;
    for (const [name, values] of [['position', data.position], ['normal', data.normal], ['layersA', data.layersA], ['layersB', data.layersB]] as const) {
      const attribute = geometry.getAttribute(name) as BufferAttribute;
      attribute.array.set(values);
      attribute.needsUpdate = true;
    }
    const half = node.size / 2;
    const middle = (data.low + data.high) / 2;
    geometry.boundingSphere!.center.set(half, middle, half);
    geometry.boundingSphere!.radius = Math.hypot(half, half, (data.high - data.low) / 2);
    mesh.position.set(node.x, 0, node.z);
    mesh.updateMatrixWorld();
    this.changed = true;
  }

  private createSlot(): Slot {
    const geometry = new BufferGeometry();
    geometry.setIndex(this.index);
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(TILE_VERTICES * 3), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Int8Array(TILE_VERTICES * 4), 4, true));
    geometry.setAttribute('layersA', new BufferAttribute(new Uint8Array(TILE_VERTICES * 4), 4, true));
    geometry.setAttribute('layersB', new BufferAttribute(new Uint8Array(TILE_VERTICES * 4), 4, true));
    geometry.boundingSphere = new Sphere(new Vector3(), 1);
    const mesh = new Mesh(geometry, this.material);
    mesh.matrixAutoUpdate = true;
    mesh.receiveShadow = true;
    mesh.visible = false;
    this.group.add(mesh);
    const slot: Slot = { mesh, node: null };
    this.slots.push(slot);
    return slot;
  }

  private release(slot: Slot): void {
    slot.node!.slot = null;
    slot.node = null;
    this.free.push(slot);
  }
}
