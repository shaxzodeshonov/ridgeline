import {
  BackSide, Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicNodeMaterial, type Node, PMREMGenerator, Scene, SphereGeometry, SpotLight,
  Vector3, type PerspectiveCamera, type Texture, type WebGPURenderer,
} from 'three/webgpu';
import {
  cameraPosition, dot, float, fog, max, mix, mx_fractal_noise_float, normalize, pmremTexture, positionView, positionWorld, pow, smoothstep, uniform, vec2, vec3,
} from 'three/tsl';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import type { Weather } from './weather.ts';

/** Sky, sun, headlight and fog. One low sun lights the whole run; clouds and night take it away. */

/** Points at the sun: ahead of the rider and a little to the left, low above the hills. */
export const SUN = new Vector3(-0.62, 0.3, -0.72).normalize();
export type ShadowQuality = 'off' | 'one' | 'three';

const linear = (hex: number): Color => new Color(hex);
const SUN_LOW = linear(0xffb066);
const SUN_GREY = linear(0xc9d2dc);

export class Sky {
  readonly scene: Scene;
  readonly headlight = new SpotLight(0xfff1d8, 0, 110, 0.66, 0.95, 1.2);
  private readonly sun = new DirectionalLight(0xffffff, 1);
  private readonly fill = new HemisphereLight(0xffffff, 0x4a3a2a, 1);
  private readonly dome: Mesh;
  private readonly haze = uniform(new Color());
  private readonly density = uniform(0.002);
  private readonly cloud = uniform(0);
  private readonly light = uniform(1);
  private readonly flash = uniform(0);
  private readonly time = uniform(0);
  /** How much of the sky the fog hides. */
  private readonly veil = uniform(0);
  private csm: CSMShadowNode | null = null;
  private readonly shadows: ShadowQuality;

  constructor(scene: Scene, shadows: ShadowQuality) {
    this.scene = scene;
    this.shadows = shadows;
    const direction = normalize(positionWorld.sub(cameraPosition));
    this.dome = new Mesh(new SphereGeometry(1000, 48, 32), new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false }));
    (this.dome.material as MeshBasicNodeMaterial).colorNode = this.skyColor(direction, true);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    scene.add(this.dome);

    // Haze glows when you look towards the sun.
    const view = normalize(positionWorld.sub(cameraPosition));
    const towards = pow(max(dot(view, vec3(SUN)), 0), 6).mul(float(1).sub(this.cloud)).mul(this.light);
    const hazeColor = mix(this.haze, vec3(1.25, 0.72, 0.36), towards.mul(0.55)).add(this.flash.mul(vec3(0.25, 0.28, 0.36)));
    const depth = positionView.length();
    const thick = depth.mul(this.density);
    scene.fogNode = fog(hazeColor, float(1).sub(thick.negate().exp()));

    this.sun.position.copy(SUN).multiplyScalar(120);
    scene.add(this.sun, this.sun.target, this.fill, this.headlight, this.headlight.target);
    if (shadows !== 'off') {
      const { shadow } = this.sun;
      this.sun.castShadow = true;
      shadow.mapSize.set(2048, 2048);
      shadow.bias = -0.0004;
      shadow.normalBias = 0.05;
      const c = shadow.camera;
      c.left = c.bottom = -48; c.right = c.top = 48; c.near = 1; c.far = 320;
      if (shadows === 'three') {
        this.csm = new CSMShadowNode(this.sun, { cascades: 3, maxFar: 150, mode: 'practical', lightMargin: 90 });
        this.csm.fade = true;
        shadow.shadowNode = this.csm as unknown as typeof shadow.shadowNode;
      }
    }
  }

  private skyColor(direction: Node<'vec3'>, detailed: boolean): Node<'vec3'> {
    const height = direction.y;
    const up = smoothstep(-0.02, 0.6, height);
    const towards = max(dot(direction, vec3(SUN)), 0);
    // Clear evening.
    const clear = mix(mix(vec3(0.98, 0.55, 0.27), vec3(0.62, 0.55, 0.56), smoothstep(0, 0.16, height)), vec3(0.13, 0.24, 0.46), smoothstep(0.08, 0.7, height));
    const glow = pow(towards, 5).mul(0.5).mul(vec3(1.2, 0.55, 0.2)).add(pow(towards, 90).mul(vec3(2.2, 1.3, 0.6)));
    const disc = smoothstep(0.99935, 0.9996, towards).mul(vec3(26, 18, 9));
    let evening: Node<'vec3'> = clear.add(glow).add(disc.mul(detailed ? 1 : 0));
    const flat = direction.xz.div(height.max(0.05).add(0.12));
    if (detailed) {
      const wisps = mx_fractal_noise_float(vec3(flat.x.mul(1.1), flat.y.mul(2.6), this.time.mul(0.008)), 4).mul(0.5).add(0.5);
      const cover = smoothstep(0.5, 0.85, wisps).mul(smoothstep(0.02, 0.2, height));
      evening = mix(evening, mix(vec3(0.75, 0.45, 0.4), vec3(1.7, 0.9, 0.5), pow(towards, 3)), cover.mul(0.6));
    }
    // Rain cloud, lit from behind by lightning.
    let grey: Node<'vec3'> = mix(this.haze, this.haze.mul(0.55), up);
    const mist: Node<'vec3'> = mix(this.haze, vec3(0), float(0)).add(vec3(0.25, 0.28, 0.36).mul(this.flash));
    if (detailed) {
      const lumps = mx_fractal_noise_float(vec3(flat.mul(1.6), this.time.mul(0.03)), 4);
      grey = grey.mul(lumps.mul(0.5).add(1).max(0.3)).add(this.flash.mul(lumps.mul(0.6).add(0.8)).mul(vec3(0.5, 0.56, 0.75)));
    }
    let color: Node<'vec3'> = mix(evening.mul(this.light), grey, this.cloud);
    if (detailed) {
      // Far ridges, each paler than the one in front.
      const angle = vec2(direction.x, direction.z).normalize();
      for (const [size, tall, base, pale, seed] of [[2.2, 0.075, 0.035, 0.75, 3], [3.4, 0.06, 0.002, 0.5, 9]] as const) {
        const ridge = mx_fractal_noise_float(vec3(angle.mul(size), seed), 5).mul(tall).add(base);
        const mask = smoothstep(ridge.add(0.0015), ridge.sub(0.0015), height);
        const near = mix(vec3(0.1, 0.09, 0.13).mul(this.light), mist, float(pale).max(this.cloud.mul(0.9)));
        color = mix(color, near, mask);
      }
      color = mix(color, mist, this.veil.mul(float(1).sub(up.mul(0.5))));
      color = mix(color, mist, smoothstep(0.01, -0.06, height));
    }
    return color;
  }

  /** Bakes the clear and the cloudy sky for reflections, and crossfades between them. */
  bake(renderer: WebGPURenderer): void {
    const maker = new PMREMGenerator(renderer);
    const room = new Scene();
    const ball = new Mesh(new SphereGeometry(10, 32, 16), new MeshBasicNodeMaterial({ side: BackSide }));
    (ball.material as MeshBasicNodeMaterial).colorNode = this.skyColor(normalize(positionWorld), false);
    room.add(ball);
    const bake = (cloud: number): Texture => {
      this.cloud.value = cloud;
      this.light.value = 1;
      this.haze.value.setRGB(0.55, 0.6, 0.66);
      return maker.fromScene(room, 0, 0.1, 50).texture;
    };
    const clear = bake(0);
    const cloudy = bake(1);
    (this.scene as unknown as { environmentNode: Node }).environmentNode = mix(pmremTexture(clear), pmremTexture(cloudy), this.cloud) as unknown as Node;
    ball.geometry.dispose();
  }

  /** `flash` is lightning, from 0 to 1. `lamp` turns the headlight on. */
  update(weather: Weather, camera: PerspectiveCamera, flash: number, lamp: number, seconds: number): void {
    const { light, cloud } = weather;
    this.dome.position.copy(camera.position);
    this.time.value += seconds;
    this.haze.value.setRGB(weather.red, weather.green, weather.blue);
    this.density.value = weather.fog / 1000;
    this.cloud.value = cloud;
    this.light.value = light;
    this.flash.value = flash;
    this.veil.value = Math.min(1, weather.fog / 16) * 0.9;

    const direct = (1 - cloud * 0.93) * light;
    this.sun.color.copy(SUN_LOW).lerp(SUN_GREY, cloud);
    this.sun.intensity = direct * 5.2 + flash * 5;
    this.fill.intensity = light * (0.55 + cloud * 0.9) + 0.012 + flash * 1.4;
    this.fill.color.setRGB(0.62 + cloud * 0.2, 0.74 + cloud * 0.12, 0.98);
    this.scene.environmentIntensity = light * 0.75 + 0.006 + flash * 0.5;
    this.headlight.intensity = lamp * 300;

    if (this.shadows === 'one') {
      // One map that follows the rider, moved in whole texels so shadows do not swim.
      const texel = 96 / 2048;
      const ahead = 30;
      const f = camera.getWorldDirection(forward);
      const x = Math.round((camera.position.x + f.x * ahead) / texel / 8) * texel * 8;
      const z = Math.round((camera.position.z + f.z * ahead) / texel / 8) * texel * 8;
      this.sun.target.position.set(x, camera.position.y, z);
      this.sun.position.copy(SUN).multiplyScalar(150).add(this.sun.target.position);
    }
  }

  resize(): void {
    if (this.csm?.camera) this.csm.updateFrustums();
  }
}
const forward = new Vector3();
