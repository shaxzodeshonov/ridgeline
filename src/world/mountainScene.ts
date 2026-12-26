import { type Object3D, Mesh, MeshStandardNodeMaterial, BoxGeometry, CylinderGeometry, Group, PlaneGeometry, Scene, type WebGPURenderer, DoubleSide } from 'three/webgpu';
import { mix, sin, step, uv, vec3 } from 'three/tsl';
import type { BikeSim, BikeState } from '../bike/physics.ts';
import type { Controls } from '../core/input.ts';
import type { RiderCamera } from '../view/camera.ts';
import { mergeMeshes } from '../view/merge.ts';
import { Cockpit } from '../view/cockpit.ts';
import { createGroundMaterial, forcedWetness } from '../view/groundMaterial.ts';
import { loadGroundTextures } from '../view/groundTextures.ts';
import { Particles } from '../view/particles.ts';
import type { Quality } from '../view/quality.ts';
import { Lightning } from '../weather/lightning.ts';
import { Rain } from '../weather/rain.ts';
import { Sky } from '../weather/sky.ts';
import { Visor } from '../weather/visor.ts';
import { forced, weatherAt, type Weather } from '../weather/weather.ts';
import { heightAt, mountainWorld } from './mountain.ts';
import { createTerrain } from './terrain.ts';
import { along, createTrailPoint, lineHeading, lineX, lineZ, locate, TRAIL_LENGTH } from './trail.ts';
import { Vegetation } from './vegetation.ts';

/** Lets the page draw between the heavy steps, so the loading bar moves. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

/** The whole visible mountain, and everything on it that moves. */
export class MountainScene {
  readonly scene = new Scene();
  readonly lightning = new Lightning();
  readonly visor = new Visor();
  readonly cockpit = new Cockpit();
  readonly particles = new Particles();
  weather: Weather = { ...weatherAt(0) };
  /** Where the rider is along the trail. */
  s = 0;
  sky!: Sky;
  private rain!: Rain;
  private vegetation!: Vegetation;
  private readonly spot = createTrailPoint();
  private dirt = 0;
  private lamp = 0;
  private wasCrashed = false;

  static async create(renderer: WebGPURenderer, quality: Quality, progress: (share: number, what: string) => void): Promise<MountainScene> {
    const self = new MountainScene();
    const { scene } = self;
    progress(0.1, 'Fetching dirt');
    await breathe();
    const textures = await loadGroundTextures(quality.detailedGround ? 1024 : 512, quality.detailedGround ? 8 : 2);
    progress(0.35, 'Shaping the mountain');
    await breathe();
    scene.add(createTerrain(createGroundMaterial(textures, quality.detailedGround)));
    progress(0.6, 'Planting trees');
    await breathe();
    self.vegetation = new Vegetation(quality.plants, textures);
    scene.add(self.vegetation.group);
    progress(0.8, 'Hanging clouds');
    await breathe();
    self.sky = new Sky(scene, quality.shadows);
    self.sky.bake(renderer);
    self.rain = new Rain(quality.rain);
    scene.add(self.rain.mesh, self.particles.mesh, self.cockpit.group, self.visor.group, gates());
    return self;
  }

  /** Draws every object once, even those behind the camera. */
  async warm(compile: () => Promise<void>, draw: () => void): Promise<void> {
    this.vegetation.showAll();
    const culled: Object3D[] = [];
    this.scene.traverse((o) => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
    this.rain.mesh.visible = true;
    await compile();
    draw();
    for (const o of culled) o.frustumCulled = true;
  }

  /** After a restart: nothing from before may stay on the screen. */
  reset(): void {
    this.particles.clear();
    this.visor.model.clear();
    this.dirt = 0;
    this.lamp = weatherAt(this.s).light < 0.4 ? 1 : 0;
  }

  update(state: BikeState, sim: BikeSim, controls: Controls, wipe: boolean, rider: RiderCamera, seconds: number): void {
    if (locate(state.x, state.z, this.spot)) this.s = this.spot.s;
    Object.assign(this.weather, weatherAt(this.s));
    const w = this.weather;
    forcedWetness.value = forced.name ? w.wetness : -1;
    this.lightning.update(w.storm, seconds);
    const flash = this.lightning.brightness;
    this.lamp += ((w.light < 0.4 ? 1 : 0) - this.lamp) * (1 - Math.exp(-seconds * 3));
    const { camera } = rider;
    this.sky.update(w, camera, flash, this.lamp, seconds);

    // The headlight sits on the bars and turns with them.
    const fx = -2 * (state.qx * state.qz + state.qw * state.qy);
    const fz = -(1 - 2 * (state.qx * state.qx + state.qy * state.qy));
    const turn = -state.handlebar * 0.6;
    const hx = fx * Math.cos(turn) + fz * Math.sin(turn);
    const hz = -fx * Math.sin(turn) + fz * Math.cos(turn);
    const { headlight } = this.sky;
    headlight.position.set(state.x + fx * 1.05, state.y + 0.42, state.z + fz * 1.05);
    headlight.target.position.set(state.x + hx * 16, state.y - 0.95 + state.pitch * 14, state.z + hz * 16);

    // Things that only glow with the light around them.
    const brightness = Math.min(1, 0.025 + w.light * 0.9 + this.lamp * 0.13 + flash * 0.7);
    this.rain.update(w.rain, w.wind, state.vx, state.vy, state.vz, brightness * 0.9, seconds);
    if (sim.crashed && !this.wasCrashed) this.particles.burst(state, w.wetness > 0.5);
    this.wasCrashed = sim.crashed;
    this.particles.update(state, sim, w, brightness, seconds);
    this.vegetation.update(camera.position.x, camera.position.z, seconds, w.wind);

    const speed = Math.max(0, state.speed);
    const wet = sim.surfaceName === 'mud' || sim.surfaceName === 'puddle';
    const spray = wet && state.frontLoad > 0 && !sim.crashed ? Math.min(1, speed / 11) * (sim.surfaceName === 'puddle' ? 2 : 0.8) : 0;
    if (wipe && !sim.crashed && !this.cockpit.wiping) {
      this.cockpit.startWipe();
      this.visor.model.step(0, 0, speed, true, 0);
    }
    this.visor.model.step(spray, w.rain, speed, false, seconds);
    this.visor.update(brightness);
    this.dirt = Math.max(0, Math.min(1, this.dirt + (spray * 0.025 + (w.wetness < 0.3 ? speed * 0.00012 : -0.002)) * seconds));
    this.cockpit.dirt.value = this.dirt;
    this.cockpit.group.visible = !sim.crashed;
    this.cockpit.update(state, Math.max(controls.frontBrake, 0), seconds);
  }
}

/** Start and finish arches, and two poles at every checkpoint. */
function gates(): Group {
  const group = new Group();
  const post = new MeshStandardNodeMaterial({ roughness: 0.6 });
  post.colorNode = mix(vec3(0.75, 0.75, 0.72), vec3(0.8, 0.13, 0.03), step(0, sin(uv().y.mul(Math.PI * 10))));
  const cloth = new MeshStandardNodeMaterial({ roughness: 0.8, side: DoubleSide });
  const checks = step(0, sin(uv().x.mul(Math.PI * 24)).mul(sin(uv().y.mul(Math.PI * 4))));
  cloth.colorNode = mix(vec3(0.02), vec3(0.8), checks);
  const flag = new MeshStandardNodeMaterial({ roughness: 0.8, side: DoubleSide });
  flag.colorNode = vec3(0.85, 0.2, 0.03);
  const put = (s: number, tall: number, off: number, arch: boolean): void => {
    const heading = along(lineHeading, s);
    const gate = new Group();
    const x = along(lineX, s); const z = along(lineZ, s);
    gate.position.set(x, 0, z);
    gate.rotation.y = heading;
    let top = 0;
    for (const side of [-1, 1]) {
      const px = x + Math.cos(heading) * off * side; const pz = z - Math.sin(heading) * off * side;
      const pole = new Mesh(new CylinderGeometry(arch ? 0.07 : 0.03, arch ? 0.07 : 0.03, tall, 10).translate(0, tall / 2, 0), post);
      const y = heightAt(px, pz) - 0.1;
      top = Math.max(top, y + tall);
      pole.position.set(off * side, y, 0);
      pole.castShadow = true;
      gate.add(pole);
      if (!arch) {
        const f = new Mesh(new PlaneGeometry(0.5, 0.3).translate(0.25 * side, 0, 0), flag);
        f.position.set(off * side, y + tall - 0.2, 0);
        gate.add(f);
      }
    }
    if (arch) {
      const banner = new Mesh(new PlaneGeometry(off * 2, 0.8), cloth);
      banner.position.y = top - 0.45;
      const bar = new Mesh(new BoxGeometry(off * 2, 0.08, 0.08), post);
      bar.position.y = top;
      banner.castShadow = true;
      gate.add(banner, bar);
    }
    gate.updateMatrixWorld(true);
    for (const mesh of [...gate.children]) {
      mesh.applyMatrix4(gate.matrix);
      group.add(mesh);
    }
  };
  put(6, 3.9, 4.4, true);
  put(TRAIL_LENGTH, 3.9, 4.4, true);
  mountainWorld.checkpoints.forEach((_, i) => { if (i > 0) put(i * 250, 2, 4.3, false); });
  mergeMeshes(group);
  return group;
}
