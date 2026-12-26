import {
  DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardNodeMaterial, RepeatWrapping, RGBAFormat, SRGBColorSpace, UnsignedByteType, type Node,
} from 'three/webgpu';
import {
  attribute, cameraPosition, cameraViewMatrix, dFdx, dFdy, float, Fn, If, int, mix, normalWorldGeometry, positionWorld, smoothstep, struct, texture, transformDirection, vec2, vec3, vec4,
} from 'three/tsl';
import { look } from '../view/look.ts';

/** Order of the pictures in the array. The same as the first six of LAYERS in mountain.ts. */
const PICTURES = ['packed', 'loose', 'mud', 'rock', 'forest', 'grass'] as const;
const SIZE = 1024;
/** Metres one picture covers. */
const METRES = [2.6, 2.4, 2.8, 4.2, 2.6, 5.5] as const;
/** The photos were taken in different light. These bring them together. */
const TINTS: readonly (readonly [number, number, number])[] = [
  [0.5, 0.56, 0.5], [0.55, 0.6, 0.53], [0.62, 0.57, 0.52], [0.58, 0.57, 0.56], [0.5, 0.49, 0.36], [0.5, 0.52, 0.36],
];
/** How deep the bumps look. */
const RELIEF = [0.75, 1, 1.1, 1.2, 1, 0.9] as const;
/** How strongly water darkens each one. */
const SOAKS = [0.55, 0.6, 0.55, 0.45, 0.5, 0.35] as const;

/** What one look at the textures gives: colour and roughness, then bump direction and water. */
const Shade = struct({ paint: 'vec4', bump: 'vec3' }, 'GroundShade') as unknown as (values: { paint: Node<'vec4'>; bump: Node<'vec3'> }) => Node<'vec4'>;

export interface GroundTextures { colors: DataArrayTexture; bumps: DataArrayTexture }

async function pixels(name: string, context: OffscreenCanvasRenderingContext2D): Promise<Uint8ClampedArray> {
  const response = await fetch(`${import.meta.env.BASE_URL}assets/textures/${name}.jpg`);
  if (!response.ok) throw new Error(`Texture "${name}" is missing (${response.status}).`);
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  context.drawImage(image, 0, 0, SIZE, SIZE);
  image.close();
  return context.getImageData(0, 0, SIZE, SIZE).data;
}

/** Loads every ground picture into two texture stacks: colour + height, and normal + roughness. */
export async function loadGround(anisotropy: number): Promise<GroundTextures> {
  const layer = SIZE * SIZE * 4;
  const colors = new Uint8Array(layer * PICTURES.length);
  const bumps = new Uint8Array(layer * PICTURES.length);
  await Promise.all(PICTURES.map(async (name, i) => {
    const context = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true })!;
    colors.set(await pixels(`${name}-color`, context), i * layer);
    const height = await pixels(`${name}-height`, context);
    for (let p = 0; p < layer; p += 4) colors[i * layer + p + 3] = height[p]!;
    bumps.set(await pixels(`${name}-bumps`, context), i * layer);
  }));
  const stack = (data: Uint8Array<ArrayBuffer>, color: boolean): DataArrayTexture => {
    const t = new DataArrayTexture(data, SIZE, SIZE, PICTURES.length);
    t.format = RGBAFormat;
    t.type = UnsignedByteType;
    if (color) t.colorSpace = SRGBColorSpace;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    t.needsUpdate = true;
    return t;
  };
  return { colors: stack(colors, true), bumps: stack(bumps, false) };
}

/** The ground: up to eight kinds of it, blended so that stones poke through the mud. */
export function createGroundMaterial({ colors, bumps }: GroundTextures): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ metalness: 0 });
  const shareA = attribute<'vec4'>('layersA', 'vec4');
  const shareB = attribute<'vec4'>('layersB', 'vec4');

  /** rgb = colour, a = roughness; and the bump direction. Worked out once for both. */
  const shaded = Fn(() => {
    const place = positionWorld.xz.toVar();
    const across = dFdx(place).toVar();
    const down = dFdy(place).toVar();
    const puddle = shareB.z;
    const roots = shareB.w;
    const shares = [
      shareA.x, shareA.y.add(roots.mul(0.45)), shareA.z.add(puddle), shareA.w, shareB.x.add(roots.mul(0.55)), shareB.y,
    ];
    const color = vec3(0).toVar();
    const slope = vec2(0).toVar();
    const rough = float(0).toVar();
    const level = float(0).toVar();
    const total = float(0.0001).toVar();
    for (let i = 0; i < PICTURES.length; i++) {
      const share = shares[i]!.toVar();
      If(share.greaterThan(0.02), () => {
        const scale = 1 / METRES[i]!;
        const uv = place.mul(scale);
        const near = texture(colors, uv).depth(int(i)).grad(across.mul(scale), down.mul(scale)).toVar();
        // The same picture again, larger and turned, hides the repeats.
        const wide = vec2(place.y, place.x.negate()).mul(scale * 0.19).add(0.37);
        const far = texture(colors, wide).depth(int(i)).grad(vec2(across.y, across.x.negate()).mul(scale * 0.19), vec2(down.y, down.x.negate()).mul(scale * 0.19)).toVar();
        const bump = texture(bumps, uv).depth(int(i)).grad(across.mul(scale), down.mul(scale)).toVar();
        const height = near.a.mul(0.75).add(far.a.mul(0.25));
        // High parts win where two kinds meet.
        const weight = share.mul(height.mul(6).exp()).toVar();
        const [r, g, b] = TINTS[i]!;
        const soaked = look.wetness.mul(-SOAKS[i]!).add(1);
        // Two of the photos are redder than any trail.
        const paint = i < 2 ? mix(near.rgb.dot(vec3(0.3, 0.55, 0.15)).mul(vec3(1.12, 1, 0.84)), near.rgb, 0.4) : near.rgb;
        color.addAssign(paint.mul(mix(vec3(1), far.rgb.div(far.rgb.dot(vec3(0.33)).max(0.02)).mul(far.a.mul(0.7).add(0.6)), 0.55))
          .mul(vec3(r, g, b)).mul(soaked).mul(near.a.mul(0.7).add(0.55)).mul(weight));
        slope.addAssign(bump.xy.mul(2).sub(1).mul(RELIEF[i]!).mul(weight));
        rough.addAssign(bump.z.mul(weight));
        level.addAssign(height.mul(weight));
        total.addAssign(weight);
      });
    }
    color.divAssign(total);
    slope.divAssign(total);
    rough.divAssign(total);
    level.divAssign(total);
    color.mulAssign(mix(vec3(1), vec3(0.42, 0.33, 0.27), roots.mul(0.6)));
    // Water fills the low parts first.
    const water = smoothstep(0.42, 0.62, puddle.add(look.wetness.mul(shareA.z).mul(0.34)).add(float(0.45).sub(level).mul(0.5))).toVar();
    color.assign(mix(color, color.mul(0.35), water));
    rough.assign(mix(mix(rough, rough.mul(0.5).add(0.14), look.wetness.mul(shareB.x.add(shareB.y).mul(-0.75).add(1))), 0.045, water));
    // Only standing water may mirror the sun.
    rough.assign(rough.max(mix(float(0.82), float(0.34), look.wetness)).mul(water.oneMinus()).add(water.mul(0.045)));
    slope.mulAssign(float(1).sub(water));
    // Raindrops on the water.
    const drop = place.mul(5);
    const ring = drop.fract().sub(0.5);
    const beat = look.time.mul(1.7).add(drop.floor().dot(vec2(0.37, 0.71)).mul(43.7).sin().mul(5)).fract();
    const wave = ring.length().sub(beat.mul(0.5)).mul(40).sin().mul(smoothstep(0.5, 0.1, ring.length())).mul(float(1).sub(beat));
    slope.addAssign(ring.mul(wave).mul(water).mul(look.rain).mul(0.9));
    return Shade({ paint: vec4(color, rough.clamp(0.04, 1)), bump: vec3(slope, water) });
  });

  const result = shaded().toVar('groundShade');
  const paint = (result as unknown as { get(name: string): unknown }).get('paint') as Node<'vec4'>;
  const bump = (result as unknown as { get(name: string): unknown }).get('bump') as Node<'vec3'>;
  material.colorNode = paint.rgb;
  material.roughnessNode = paint.a;
  material.normalNode = Fn(() => {
    const flat = mix(normalWorldGeometry, vec3(0, 1, 0), bump.z.mul(0.92));
    // Seen from far away the bumps would only shimmer.
    const strength = smoothstep(120, 20, positionWorld.sub(cameraPosition).length()).mul(0.75).add(0.25);
    const bent = flat.add(vec3(bump.x, 0, bump.y.negate()).mul(strength)).normalize();
    return transformDirection(bent, cameraViewMatrix);
  })();
  return material;
}
