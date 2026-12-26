import { AgXToneMapping, HalfFloatType, RenderPipeline, UnsignedByteType, type PerspectiveCamera, type Scene, type WebGPURenderer } from 'three/webgpu';
import {
  convertToTexture, float, Fn, mrt, normalView, output, packNormalToRGB, pass, renderOutput, screenUV, uniform, unpackRGBToNormal, sample, vec2, vec3, vec4, velocity,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { config } from '../core/config.ts';
import { look } from './look.ts';
import type { VisorView } from './visorView.ts';

export interface PostOptions { ambientOcclusion: boolean; bloom: boolean; visor: VisorView }

/** Everything between the drawn scene and the screen. */
export class Post {
  readonly scenePass: ReturnType<typeof pass>;
  private readonly pipeline: RenderPipeline;
  private readonly smoothing: ReturnType<typeof traa>;
  /** The player can switch it off. */
  motionBlur = true;
  private readonly blur = uniform(0);
  private readonly bloomStrength = uniform(0);
  private readonly contrast = uniform(1);
  private readonly saturation = uniform(1);
  private readonly grain = uniform(0);
  private readonly vignette = uniform(0);

  constructor(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, options: PostOptions) {
    renderer.toneMapping = AgXToneMapping;
    const scenePass = pass(scene, camera, { samples: 0 });
    this.scenePass = scenePass;
    scenePass.setMRT(mrt({ output, normal: packNormalToRGB(normalView), velocity }));
    scenePass.getTexture('normal').type = UnsignedByteType;
    scenePass.getTexture('velocity').type = HalfFloatType;
    const color = scenePass.getTextureNode('output');
    const depth = scenePass.getTextureNode('depth');
    const speed = scenePass.getTextureNode('velocity');

    let lit: ReturnType<typeof vec4> = color as unknown as ReturnType<typeof vec4>;
    if (options.ambientOcclusion) {
      const packed = scenePass.getTextureNode('normal');
      const normal = sample((uv) => unpackRGBToNormal(packed.sample(uv)));
      const shade = ao(depth, normal, camera);
      shade.resolutionScale = 0.5;
      shade.radius.value = 0.6;
      shade.samples.value = 8;
      shade.useTemporalFiltering = true;
      lit = vec4(color.rgb.mul(shade.getTextureNode().sample(screenUV).r.mul(0.9).add(0.1)), 1);
    }
    this.smoothing = traa(convertToTexture(lit), depth, speed, camera);
    let image: ReturnType<typeof vec4> = this.smoothing as unknown as ReturnType<typeof vec4>;
    // The ready-made blur in this three.js version brightens the picture, so this is our own.
    // Water drops on the visor bend the same samples, which saves a whole pass.
    const sharp = convertToTexture(image);
    const step = speed.xy.clamp(-0.25, 0.25).mul(this.blur).mul(vec2(0.5, -0.5)).div(5);
    const taps = 6;
    const seen = Fn(() => {
      const at = screenUV.add(options.visor.bend()).toVar();
      const sum = vec3(0).toVar();
      for (let i = 0; i < taps; i++) sum.addAssign(sharp.sample(at.add(step.mul(i - (taps - 1) / 2))).rgb);
      return vec4(options.visor.cover(sum.div(taps)), 1);
    });
    image = seen() as unknown as ReturnType<typeof vec4>;
    if (options.bloom) image = image.add(bloom(image, 1, 0.5, 0.9).mul(this.bloomStrength)) as unknown as ReturnType<typeof vec4>;

    const finish = Fn(() => {
      const shown = renderOutput(vec4(image.rgb.mul(look.exposure), 1)).toVar();
      // AgX is soft on purpose. A little contrast and colour bring the punch back.
      const grey = shown.rgb.dot(vec3(0.2126, 0.7152, 0.0722));
      const vivid = grey.add(shown.rgb.sub(grey).mul(this.saturation));
      shown.rgb.assign(vivid.sub(0.42).mul(this.contrast).add(0.42).clamp(0, 1));
      const from = screenUV.sub(0.5).mul(vec2(1.15, 1));
      const dark = float(1).sub(from.dot(from).mul(this.vignette));
      // Film grain that changes every frame.
      const speck = screenUV.mul(vec2(1920, 1080)).floor().dot(vec2(12.9898, 78.233)).add(look.time.mul(61.7).fract().mul(97)).sin().mul(43758.5453).fract().sub(0.5);
      return vec4(shown.rgb.mul(dark).add(speck.mul(this.grain)), 1);
    });
    this.pipeline = new RenderPipeline(renderer, finish());
    this.pipeline.outputColorTransform = false;
  }

  /** Forgets earlier frames, after a jump to another place. */
  restart(): void {
    const smoothing = this.smoothing as unknown as { _jitterIndex: number; _historyRenderTarget: { setSize(w: number, h: number): void } };
    smoothing._jitterIndex = 0;
    // A history of the wrong size makes it start from the current picture.
    smoothing._historyRenderTarget.setSize(1, 1);
  }

  /** `frameSeconds` keeps the blur the same length on fast and slow screens. */
  render(frameSeconds: number): void {
    const p = config.picture;
    this.blur.value = this.motionBlur && frameSeconds > 0 ? p.motionBlur * Math.min(2, (1 / 60) / Math.max(frameSeconds, 1 / 240)) : 0;
    this.bloomStrength.value = p.bloom;
    this.grain.value = p.grain;
    this.contrast.value = p.contrast;
    this.saturation.value = p.saturation;
    this.vignette.value = p.vignette;
    this.pipeline.render();
  }
}
