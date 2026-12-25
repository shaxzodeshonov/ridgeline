import { MeshStandardNodeMaterial, type Node } from 'three/webgpu';
import {
  attribute, cameraViewMatrix, float, int, max, mix, normalWorld, positionView, positionWorld, select, smoothstep, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import type { GroundTextures } from './groundTextures.ts';

/** Metres covered by one repeat of the ground texture. */
const REPEAT = 2.4;

/** Set when a debug key forces the weather; below 0 the ground's own wetness counts. */
export const forcedWetness = uniform(-1);

/**
 * Five ground materials blended by height, so stones poke through mud. Expects per vertex:
 * `kinds` (loose, mud, rock, floor; the rest is packed) and `extra` (puddle, wetness, shade).
 */
export function createGroundMaterial(textures: GroundTextures, detailed: boolean): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const kinds = attribute<'vec4'>('kinds', 'vec4');
  const extra = attribute<'vec3'>('extra', 'vec3');
  const place = positionWorld.xz.div(REPEAT);
  // Steep walls use the height as the second direction, or the texture would smear down them.
  const steep = normalWorld.y.lessThan(0.62);
  const side = vec2(positionWorld.x.add(positionWorld.z), positionWorld.y.mul(1.2)).div(REPEAT * 1.8);
  const rockPlace = select(steep, side, place.mul(0.6));

  const places = [place, place.mul(0.9), place.mul(0.7), rockPlace, place.mul(0.8)];
  const weights = [float(1).sub(kinds.x).sub(kinds.y).sub(kinds.z).sub(kinds.w).max(0), kinds.x, kinds.y, kinds.z, kinds.w];
  const colors = places.map((p, i) => texture(textures.color, p).depth(int(i)));
  // The tallest material wins, within a narrow band. That is what makes stones stick out.
  const tall = weights.map((w, i) => colors[i]!.a.mul(0.6).add(w.mul(1.3)).mul(smoothstep(0, 0.06, w)));
  const top = tall.reduce<Node<'float'>>((a, b) => max(a, b), float(0)).sub(0.16);
  const shares = tall.map((t) => t.sub(top).max(0));
  const total = shares.reduce<Node<'float'>>((a, b) => a.add(b), float(0.0001));

  let color: Node<'vec3'> = vec3(0);
  let detail: Node<'vec4'> = vec4(0);
  let height: Node<'float'> = float(0);
  places.forEach((p, i) => {
    const share = shares[i]!.div(total);
    color = color.add(colors[i]!.rgb.mul(share));
    height = height.add(colors[i]!.a.mul(share));
    detail = detail.add(texture(textures.detail, p).depth(int(i)).mul(share));
  });
  const away = positionView.z.negate();
  if (detailed) {
    // The same dirt at another size and angle hides the repeats in the distance.
    const large = texture(textures.color, vec2(place.x.mul(0.21).sub(place.y.mul(0.09)), place.y.mul(0.21).add(place.x.mul(0.09)))).depth(int(0)).a;
    color = color.mul(large.sub(0.45).mul(1.5).add(1).clamp(0.6, 1.4));
  }
  color = color.mul(extra.z);

  const wetness = select(forcedWetness.lessThan(0), extra.y, forcedWetness);
  // Water collects in the low places first.
  const water = smoothstep(0.4, 0.62, extra.x.add(float(0.35).sub(height).mul(0.35))).toVar();
  const soaked = max(wetness, extra.x).toVar();
  const film = soaked.mul(smoothstep(0.5, 0.2, height)).mul(0.6);
  color = color.mul(mix(float(1), float(0.5), soaked)).mul(mix(float(1), float(0.35), water));
  material.colorNode = color;
  const rough = detail.z.sub(soaked.mul(0.3)).sub(film.mul(0.5)).clamp(0.12, 1);
  material.roughnessNode = mix(rough, float(0.05), water);
  material.metalnessNode = float(0);
  material.aoNode = mix(detail.w, float(1), water);

  // Bumps fade out far away, where they would only shimmer.
  const strength = float(1).sub(water).mul(smoothstep(70, 15, away).mul(0.75).add(0.25)).mul(1.5);
  const bump = detail.xy.mul(2).sub(1).mul(strength);
  const world = normalWorld.add(vec3(bump.x, 0, bump.y)).normalize();
  material.normalNode = cameraViewMatrix.transformDirection(world);
  return material;
}
