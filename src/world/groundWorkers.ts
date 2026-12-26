import type { SmallData, TileData } from './terrainTile.ts';
import { draftForWorkers } from './trail.ts';
import type { TileJob, TileResult } from './terrainWorker.ts';

type Job = TileJob & { priority: number };

/** Hands jobs to two background workers, most urgent first. */
export class GroundWorkers {
  private readonly idle: Worker[] = [];
  private readonly waiting = new Map<number, Job>();
  private running = 0;
  private nextId = 1;
  private readonly tiles = new Map<number, (tile: TileData) => void>();
  private readonly patches = new Map<number, (patch: SmallData) => void>();

  constructor(count = 2) {
    for (let i = 0; i < count; i++) {
      const worker = new Worker(new URL('./terrainWorker.ts', import.meta.url), { type: 'module', name: draftForWorkers });
      worker.onmessage = (event: MessageEvent<TileResult>) => {
        const result = event.data;
        this.running--;
        this.idle.push(worker);
        if (result.kind === 'tile') {
          this.tiles.get(result.id)?.(result.tile);
          this.tiles.delete(result.id);
        } else {
          this.patches.get(result.id)?.(result.patch);
          this.patches.delete(result.id);
        }
        this.pump();
      };
      worker.onerror = (event) => { throw new Error(`Ground worker: ${event.message}`); };
      this.idle.push(worker);
    }
  }

  get busy(): boolean {
    return this.running > 0 || this.waiting.size > 0;
  }

  tile(x: number, z: number, size: number, priority: number, done: (tile: TileData) => void): number {
    const id = this.nextId++;
    this.tiles.set(id, done);
    this.waiting.set(id, { kind: 'tile', id, x, z, size, priority });
    return id;
  }

  patch(x: number, z: number, priority: number, done: (patch: SmallData) => void): number {
    const id = this.nextId++;
    this.patches.set(id, done);
    this.waiting.set(id, { kind: 'patch', id, x, z, priority });
    return id;
  }

  /** Forgets a job that has not started. Returns false when it is too late. */
  cancel(id: number): boolean {
    this.tiles.delete(id);
    this.patches.delete(id);
    return this.waiting.delete(id);
  }

  setPriority(id: number, priority: number): void {
    const job = this.waiting.get(id);
    if (job) job.priority = priority;
  }

  /** Starts as many jobs as there are free workers. Lower priority numbers go first. */
  pump(): void {
    while (this.idle.length > 0 && this.waiting.size > 0) {
      let best: Job | null = null;
      for (const job of this.waiting.values()) if (!best || job.priority < best.priority) best = job;
      this.waiting.delete(best!.id);
      this.running++;
      this.idle.pop()!.postMessage(best);
    }
  }
}
