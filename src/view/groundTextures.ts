import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace } from 'three/webgpu';

/** Ground scans, packed by tools/textures.sh. Every one repeats without a seam. */
export const LAYERS = ['packed', 'loose', 'mud', 'rock', 'floor'] as const;

export interface GroundTextures {
  /** Colour, with the height in alpha. */
  color: DataArrayTexture;
  /** Slope x and z, roughness, and how open to the sky. */
  detail: DataArrayTexture;
}

async function pixels(name: string, size: number): Promise<Uint8ClampedArray> {
  const answer = await fetch(`${import.meta.env.BASE_URL}assets/textures/${name}.jpg`);
  if (!answer.ok) throw new Error(`Could not load the picture ${name}.jpg (${answer.status}).`);
  const picture = await createImageBitmap(await answer.blob(), { colorSpaceConversion: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size * LAYERS.length;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return g.getImageData(0, 0, canvas.width, canvas.height).data;
}

export async function loadGroundTextures(size: 512 | 1024, anisotropy: number): Promise<GroundTextures> {
  const [paint, slopes, relief] = await Promise.all([pixels('ground-color', size), pixels('ground-detail', size), pixels('ground-relief', size)]);
  const color = new Uint8Array(paint);
  const detail = new Uint8Array(slopes);
  // Graphics memory wants four values per point, and a JPEG only holds three.
  for (let i = 0; i < color.length; i += 4) {
    color[i + 3] = relief[i]!;
    detail[i + 3] = relief[i + 1]!;
  }
  const make = (data: Uint8Array<ArrayBuffer>, space: string): DataArrayTexture => {
    const texture = new DataArrayTexture(data, size, size, LAYERS.length);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = anisotropy;
    texture.colorSpace = space;
    texture.needsUpdate = true;
    return texture;
  };
  return { color: make(color, SRGBColorSpace), detail: make(detail, NoColorSpace) };
}
