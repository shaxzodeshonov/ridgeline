import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Group, Mesh, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu';
import { attribute, float, mix, positionGeometry, screenUV, smoothstep, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { mudBlots, waterDrop } from '../view/plantTextures.ts';
import { MAX_SPOTS, VisorModel } from './visorModel.ts';

/** Draws the visor on top of everything: its edge, the mud and the drops. */
export class Visor {
  readonly model = new VisorModel();
  readonly group = new Group();
  private readonly spot = new InstancedBufferAttribute(new Float32Array(MAX_SPOTS * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private readonly look = new InstancedBufferAttribute(new Float32Array(MAX_SPOTS * 2), 2).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private readonly aspect = uniform(16 / 9);
  private readonly brightness = uniform(1);

  constructor() {
    const geometry = new InstancedBufferGeometry();
    const plane = new PlaneGeometry(2, 2);
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.attributes.position!);
    geometry.setAttribute('uv', plane.attributes.uv!);
    geometry.setAttribute('spot', this.spot);
    geometry.setAttribute('look', this.look);
    geometry.instanceCount = MAX_SPOTS;
    const material = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false });
    const spot = attribute<'vec4'>('spot', 'vec4');
    const look = attribute<'vec2'>('look', 'vec2');
    const p = positionGeometry.xy.mul(spot.z).div(vec2(this.aspect, 1)).add(spot.xy);
    material.vertexNode = vec4(p, 0.5, 1);
    const mud = texture(mudBlots(), vec2(uv().x.add(look.x).div(4), uv().y));
    const drop = texture(waterDrop(), uv());
    material.colorNode = mix(drop.rgb, mud.rgb.mul(0.55), look.y).mul(this.brightness);
    material.opacityNode = mix(drop.a.mul(0.7), smoothstep(0.05, 0.6, mud.a).mul(0.94), look.y).mul(spot.w);
    const spots = new Mesh(geometry, material);

    // The rim of the helmet opening: soft, dark, and rounder at the bottom.
    const rim = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false });
    rim.vertexNode = vec4(positionGeometry.xy, 0.5, 1);
    const q = screenUV.sub(0.5).mul(2);
    const edge = q.x.abs().pow(5).add(q.y.abs().pow(6)).pow(float(1 / 5.5));
    rim.colorNode = vec3(0.004);
    rim.opacityNode = smoothstep(0.985, 1.13, edge).mul(0.96);
    const frame = new Mesh(new PlaneGeometry(2, 2), rim);
    spots.renderOrder = 20;
    frame.renderOrder = 21;
    spots.frustumCulled = frame.frustumCulled = false;
    this.group.add(spots, frame);
  }

  resize(aspect: number): void {
    this.aspect.value = aspect;
  }

  update(brightness: number): void {
    this.brightness.value = brightness;
    this.model.spots.forEach((s, i) => {
      if (!s.on) { this.spot.setXYZW(i, 5, 5, 0, 0); return; }
      const fade = s.mud ? Math.min(1, s.age * 20) : Math.min(1, s.age * 12) * Math.min(1, (3.5 - s.age) * 1.5);
      this.spot.setXYZW(i, s.x, s.y, s.size * (s.mud ? 1.25 : 1), fade);
      this.look.setXY(i, s.look, s.mud ? 1 : 0);
    });
    this.spot.needsUpdate = true;
    this.look.needsUpdate = true;
  }
}
