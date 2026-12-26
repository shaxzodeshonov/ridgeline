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
import { GhostBike } from './ghostBike.ts';
import { Post } from './post.ts';
import type { QualityLevel } from './quality.ts';
import { Sky } from './sky.ts';
import { VisorView } from './visorView.ts';
import { Bolt, Rain } from '../weather/rain.ts';
import { Visor } from '../weather/visor.ts';
import type { BikeState } from '../bike/physics.ts';
import type { SurfaceName } from '../world/surfaces.ts';

/** Everything you can see except the bike. */
export class Stage {
  readonly scene: Scene;
  readonly sky: Sky;
  readonly terrain: Terrain;
  readonly plants: Vegetation;
  readonly particles = new Particles(heightAt);
  readonly weather = new WeatherSystem();
  readonly visor = new Visor();
  readonly visorView = new VisorView(this.visor);
  private readonly rain = new Rain();
  private readonly bolt = new Bolt();
  readonly ghost = new GhostBike();
  /** Distance of each lightning bolt, for the thunder. */
  onThunder: ((distance: number) => void) | null = null;
  readonly headlight = new SpotLight(0xfff0d8, 0, 130, 0.6, 0.8, 1.3);
  readonly post: Post;
  private readonly workers: GroundWorkers;
  private readonly camera: PerspectiveCamera;
  private readonly renderer: WebGPURenderer;

  static async create(renderer: WebGPURenderer, camera: PerspectiveCamera, level: QualityLevel): Promise<Stage> {
    const scene = new Scene();
    const [sky, ground] = await Promise.all([Sky.load(scene, level), loadGround(level.anisotropy)]);
    const workers = new GroundWorkers();
    const plants = await Vegetation.create(renderer, workers, ground.colors, level);
    return new Stage(renderer, camera, scene, sky, workers, createGroundMaterial(ground), plants, level);
  }

  private constructor(
    renderer: WebGPURenderer, camera: PerspectiveCamera, scene: Scene, sky: Sky, workers: GroundWorkers,
    ground: ReturnType<typeof createGroundMaterial>, plants: Vegetation, level: QualityLevel,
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
    headlight.target.position.set(0, -1.2, -18);
    scene.add(this.terrain.group, createFarMountains(), plants.group, this.particles.mesh, this.rain.mesh, this.bolt.mesh, this.ghost.mesh);
    this.weather.onLightning = (distance, angle) => {
      const { x, y, z } = this.camera.position;
      this.bolt.strike(x, y, z, angle, distance);
      this.onThunder?.(distance);
    };
    this.post = new Post(renderer, scene, camera, { ambientOcclusion: level.ambientOcclusion, bloom: level.bloom, visor: this.visorView });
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

  /** A new ride: clean visor, no dirt in the air, weather from the beginning. */
  reset(): void {
    this.weather.reset();
    this.particles.clear();
    this.visor.reset();
    this.visorView.clear();
    this.rain.reset();
    this.plants.refresh();
    this.bolt.reset();
  }

  /** Everything that follows the bike and is only for the eyes. Once per frame. */
  follow(state: BikeState, surface: SurfaceName, grounded: boolean, seconds: number): void {
    this.particles.update(state, surface, grounded, this.weather.now.wetness, seconds);
    this.rain.update(seconds, state.vx, state.vy, state.vz);
  }

  /** Moves the world along with the camera. Does not draw. */
  update(seconds: number): void {
    look.time.value += seconds;
    const { x, y, z } = this.camera.position;
    this.weather.apply(this.sky, this.headlight);
    this.bolt.update();
    this.visorView.update(seconds, this.camera.aspect);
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
      this.rain.mesh.visible = this.bolt.mesh.visible = this.ghost.mesh.visible = true;
      this.post.render(0);
      await frame();
    }
    // Waits for the graphics chip to finish what it was given.
    await (this.renderer.backend as unknown as { device?: GPUDevice }).device?.queue.onSubmittedWorkDone();
    this.ghost.hide();
    this.update(0);
    onProgress(1);
  }

  render(seconds: number): void {
    this.update(seconds);
    this.post.render(seconds);
  }
}
