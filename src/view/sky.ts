import {
  BackSide, DirectionalLight, EquirectangularReflectionMapping, Group, HemisphereLight, Mesh, MeshBasicNodeMaterial, RepeatWrapping,
  SphereGeometry, type DataTexture, type Node, type Scene,
} from 'three/webgpu';
import {
  cameraPosition, equirectUV, float, fog, Fn, mix, mx_fractal_noise_float, pmremTexture, positionView, positionWorld, smoothstep, texture, vec3,
} from 'three/tsl';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { look } from './look.ts';
import type { QualityLevel } from './quality.ts';

/** Where the sun sits in the photographed sky, as a share of its width. */
const PHOTO_SUN = 0.6045;
/** Where we want it: ahead and to the left, so the ridge is lit from the side. */
const SUN_HEADING = 0.72;
const SUN_HEIGHT = 0.24;

/** Turns the photo, so its sun stands where our light comes from. */
function turnSky(sky: DataTexture): void {
  const { data, width, height } = sky.image as { data: Uint16Array; width: number; height: number };
  const wanted = Math.atan2(-Math.cos(SUN_HEADING), -Math.sin(SUN_HEADING)) / (Math.PI * 2) + 0.5;
  const shift = Math.round(((((wanted - PHOTO_SUN) % 1) + 1) % 1) * width);
  const row = new Uint16Array(width * 4);
  for (let y = 0; y < height; y++) {
    const line = data.subarray(y * width * 4, (y + 1) * width * 4);
    row.set(line);
    line.set(row.subarray(0, (width - shift) * 4), shift * 4);
    line.set(row.subarray((width - shift) * 4), 0);
  }
}

/** Sun, sky and fog. */
export class Sky {
  readonly group = new Group();
  readonly sun = new DirectionalLight(0xffffff, 1);
  /** Fills the shadows when the sky is hidden by cloud. */
  readonly fill = new HemisphereLight(0xffffff, 0x554433, 0);
  readonly shadows: CSMShadowNode;
  private readonly dome: Mesh;

  static async load(scene: Scene, level: QualityLevel): Promise<Sky> {
    const sky = await new HDRLoader().loadAsync(`${import.meta.env.BASE_URL}assets/textures/sky.hdr`);
    turnSky(sky);
    return new Sky(scene, sky, level);
  }

  private constructor(scene: Scene, sky: DataTexture, level: QualityLevel) {
    sky.mapping = EquirectangularReflectionMapping;
    sky.wrapS = RepeatWrapping;
    sky.needsUpdate = true;
    look.sunDirection.value.set(-Math.sin(SUN_HEADING), Math.tan(SUN_HEIGHT), -Math.cos(SUN_HEADING)).normalize();

    // ---- dome
    const view = positionWorld.sub(cameraPosition).normalize();
    const toSun = view.dot(look.sunDirection).max(0);
    const raw = texture(sky, equirectUV(view)).level(float(0)).rgb;
    // The photo is so bright near the sun that it would turn plain white.
    const photo = raw.div(raw.dot(vec3(0.33)).mul(0.55).add(1)).mul(1.25).mul(look.skyTint);
    const cloudy = Fn(() => {
      const up = view.y.max(0.03);
      const drift = vec3(look.time.mul(0.008), 0, look.time.mul(0.003));
      const p = vec3(view.x.div(up), 0, view.z.div(up)).mul(0.55).add(drift);
      const billow = mx_fractal_noise_float(p, 4, 2.1, 0.55).mul(0.5).add(0.5);
      const shade = billow.mul(0.83).add(0.42).mul(float(1.15).sub(smoothstep(0, 0.6, view.y).mul(0.35)));
      return look.cloudColor.mul(shade).add(vec3(0.75, 0.8, 1).mul(look.flash).mul(billow.mul(1.6)));
    })();
    const haze = Fn(() => {
      const low = smoothstep(0.32, -0.02, view.y);
      return low.mul(look.fogDensity.mul(260).clamp(0.25, 1));
    })();
    const glow = look.sunColor.mul(toSun.pow(1600).mul(5).add(toSun.pow(50).mul(0.06))).mul(float(1).sub(look.cloud));
    const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    material.colorNode = mix(mix(photo.add(glow), cloudy, look.cloud), fogColorTowards(toSun), haze);
    this.dome = new Mesh(new SphereGeometry(1, 48, 24), material);
    this.dome.scale.setScalar(2500);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;

    // ---- light from the whole sky
    scene.environmentNode = mix(pmremTexture(sky).mul(look.skyTint), look.cloudColor.mul(1.1), look.cloud).add(vec3(0.6, 0.7, 1).mul(look.flash));

    // ---- fog, thicker with distance and warm towards the sun
    const depth = positionView.length();
    const towards = positionWorld.sub(cameraPosition).normalize().dot(look.sunDirection).max(0);
    scene.fogNode = fog(fogColorTowards(towards), float(1).sub(depth.mul(look.fogDensity).pow(1.35).negate().exp()));

    // ---- sun with shadows in steps: sharp near the bike, softer far away
    const { sun } = this;
    sun.castShadow = true;
    sun.shadow.mapSize.set(level.shadowSize, level.shadowSize);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 420;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    this.shadows = new CSMShadowNode(sun, {
      cascades: level.shadowSteps.length, maxFar: level.shadowReach, lightMargin: 120, mode: 'custom',
      customSplitsCallback: (_count: number, _near: number, _far: number, target: number[]) => { target.push(...level.shadowSteps); },
    });
    this.shadows.fade = true;
    (sun.shadow as unknown as { shadowNode: CSMShadowNode }).shadowNode = this.shadows;
    this.group.add(this.dome, sun, sun.target, this.fill);
    scene.add(this.group);
  }

  /** Keeps the dome around the camera and the sun pointing the right way. */
  update(x: number, y: number, z: number): void {
    this.dome.position.set(x, y, z);
    this.sun.target.position.set(x, y, z);
    this.sun.position.copy(look.sunDirection.value).multiplyScalar(150).add(this.sun.target.position);
  }

  /** After the picture changes shape. */
  resize(): void {
    if (this.shadows.mainFrustum) this.shadows.updateFrustums();
  }

}

/** Fog colour in one direction. `toSun` is 1 when looking straight at the sun. */
function fogColorTowards(toSun: Node<'float'>) {
  return mix(look.fogColor, look.fogGlow, toSun.pow(3).mul(0.75)).add(vec3(0.5, 0.55, 0.7).mul(look.flash));
}
