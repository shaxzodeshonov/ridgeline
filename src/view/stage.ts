import { Object3D, Scene, SpotLight, type PerspectiveCamera, type WebGPURenderer } from 'three/webgpu';
import { createGroundMaterial, loadGround } from '../world/groundMaterial.ts';
import { createFarMountains } from '../world/farMountains.ts';
import { GroundWorkers } from '../world/groundWorkers.ts';
import { heightAt } from '../world/mountain.ts';
import { Terrain } from '../world/terrain.ts';
import { Vegetation } from '../world/vegetation.ts';
import { WeatherSystem } from '../weather/weatherSystem.ts';
import { look } from './look.ts';
import { Particles } from './particles.ts';
import { Post, type PostOptions } from './post.ts';
import { Sky } from './sky.ts';

/** Everything you can see except the bike. */
export class Stage {
  readonly scene: Scene;
  readonly sky: Sky;
  readonly terrain: Terrain;
  readonly plants: Vegetation;
  readonly particles = new Particles(heightAt);
  readonly weather = new WeatherSystem();
  readonly headlight = new SpotLight(0xfff0d8, 0, 130, 0.52, 0.65, 1.6);
  readonly post: Post;
  private readonly workers: GroundWorkers;
  private readonly camera: PerspectiveCamera;
  private readonly renderer: WebGPURenderer;

  static async create(renderer: WebGPURenderer, camera: PerspectiveCamera, options: PostOptions): Promise<Stage> {
    const scene = new Scene();
    const [sky, ground] = await Promise.all([Sky.load(scene), loadGround(8)]);
    const workers = new GroundWorkers();
    const plants = await Vegetation.create(renderer, workers, ground.colors);
    return new Stage(renderer, camera, scene, sky, workers, createGroundMaterial(ground), plants, options);
  }

  private constructor(
    renderer: WebGPURenderer, camera: PerspectiveCamera, scene: Scene, sky: Sky, workers: GroundWorkers,
    ground: ReturnType<typeof createGroundMaterial>, plants: Vegetation, options: PostOptions,
  ) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.sky = sky;
    this.workers = workers;
    this.plants = plants;
    this.terrain = new Terrain(this.workers, ground);
    const { headlight } = this;
    headlight.position.set(0, 0.36, -0.62);
    headlight.target = new Object3D();
    headlight.target.position.set(0, -1.6, -18);
    scene.add(this.terrain.group, createFarMountains(), plants.group, this.particles.mesh);
    this.post = new Post(renderer, scene, camera, options);
  }

  /** True once everything that should be visible from here is built. */
  get complete(): boolean {
    return this.terrain.missing === 0 && this.plants.missing === 0 && !this.workers.busy;
  }

  resize(): void {
    this.sky.resize();
  }

  /** Fixes the headlight to the bike. */
  attachTo(bike: Object3D): void {
    bike.add(this.headlight, this.headlight.target);
    this.scene.add(bike);
  }

  /** Moves the world along with the camera. Does not draw. */
  update(seconds: number): void {
    look.time.value += seconds;
    const { x, y, z } = this.camera.position;
    this.weather.apply(this.sky, this.headlight);
    this.sky.update(x, y, z);
    this.terrain.update(x, z);
    this.plants.update(x, z);
  }

  /** Draws until the world around the camera is built and every shader is ready. */
  async prepare(onProgress: (share: number) => void): Promise<void> {
    const frame = (): Promise<void> => new Promise((resolve) => { requestAnimationFrame(() => resolve()); });
    this.update(0);
    const all = Math.max(1, this.terrain.missing + this.plants.missing);
    while (!this.complete) {
      onProgress(1 - (this.terrain.missing + this.plants.missing) / all);
      await frame();
      this.update(0);
    }
    for (let i = 0; i < 4; i++) {
      this.update(0);
      this.plants.showEverything();
      this.post.render(0);
      await frame();
    }
    // Waits for the graphics chip to finish what it was given.
    await (this.renderer.backend as unknown as { device?: GPUDevice }).device?.queue.onSubmittedWorkDone();
    this.update(0);
    onProgress(1);
  }

  render(seconds: number): void {
    this.update(seconds);
    this.post.render(seconds);
  }
}
