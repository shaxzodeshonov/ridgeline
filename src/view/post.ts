import { type Camera, type Node, RenderPipeline, type Scene, type WebGPURenderer } from 'three/webgpu';
import { convertToTexture, float, hash, mrt, mix, normalView, output, pass, renderOutput, screenCoordinate, screenUV, uniform, vec3, vec4, velocity, smoothstep, luminance, packNormalToRGB, sample, unpackRGBToNormal } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import type { Quality } from './quality.ts';

/** Everything between the 3D picture and the screen. */
export class Post {
  readonly pipeline: RenderPipeline;
  /** 0 = normal, 1 = black, for restarts. */
  readonly fade = uniform(0);
  /** Red-dark edges and less colour after a crash. */
  readonly hurt = uniform(0);
  private readonly grain = uniform(0);
  private readonly scenePass: ReturnType<typeof pass>;

  constructor(renderer: WebGPURenderer, scene: Scene, camera: Camera, quality: Quality) {
    this.pipeline = new RenderPipeline(renderer);
    this.pipeline.outputColorTransform = false;
    this.scenePass = pass(scene, camera, { samples: 0 });
    const parts: Record<string, Node> = { output };
    if (quality.occlusion) parts.normal = packNormalToRGB(normalView);
    if (quality.temporal) parts.velocity = velocity;
    if (quality.occlusion || quality.temporal) this.scenePass.setMRT(mrt(parts));
    let color: Node<'vec4'> = this.scenePass.getTextureNode('output') as unknown as Node<'vec4'>;
    const depth = this.scenePass.getTextureNode('depth');
    if (quality.occlusion) {
      const packed = this.scenePass.getTextureNode('normal');
      const normals = sample((place: Node<'vec2'>) => unpackRGBToNormal(packed.sample(place).rgb) as never);
      const shade = ao(depth as never, normals as never, camera);
      shade.resolutionScale = 0.5;
      shade.radius.value = 0.6;
      // Each frame looks in other directions, and the smoothing over time joins them.
      shade.useTemporalFiltering = quality.temporal;
      // Haze has no corners, so far things get none.
      const close = float(1).sub(smoothstep(12, 55, this.scenePass.getViewZNode().negate()));
      color = vec4(color.rgb.mul(mix(float(1), shade.getTextureNode().r, close.mul(0.75))), 1);
    }
    if (quality.temporal) color = traa(color as never, depth as never, this.scenePass.getTextureNode('velocity') as never, camera) as unknown as Node<'vec4'>;
    let light: Node<'vec3'> = color.rgb;
    if (quality.bloom) light = light.add((bloom(color as never, 0.22, 0.6, 1.1) as unknown as Node<'vec4'>).rgb);

    const middle = screenUV.sub(0.5);
    const edge = smoothstep(0.32, 0.95, middle.length().mul(1.25));
    light = light.mul(float(1).sub(edge.mul(0.42)));
    light = mix(light, vec3(luminance(light)), this.hurt.mul(0.75));
    light = light.mul(float(1).sub(edge.mul(this.hurt).mul(0.8)));
    // Film curve and screen colours, then a little grain so dark skies have no bands.
    let shown = renderOutput(vec4(light, 1)) as unknown as Node<'vec4'>;
    if (!quality.temporal) shown = fxaa(convertToTexture(shown) as never) as unknown as Node<'vec4'>;
    const noise = hash(screenCoordinate.x.add(screenCoordinate.y.mul(4096)).add(this.grain.mul(7919))).sub(0.5).mul(0.024);
    this.pipeline.outputNode = vec4(shown.rgb.add(noise).mul(float(1).sub(this.fade)), 1);
  }

  /** Share of the full resolution, for slower computers. */
  setScale(scale: number): void {
    this.scenePass.setResolutionScale(scale);
  }

  /** Builds every shader before the first real frame, so none of them causes a freeze later. */
  compile(renderer: WebGPURenderer): Promise<void> {
    return this.scenePass.compileAsync(renderer);
  }

  render(frame: number): void {
    this.grain.value = frame % 61;
    this.pipeline.render();
  }

  dispose(): void {
    this.pipeline.dispose();
  }
}
