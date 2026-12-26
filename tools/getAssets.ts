/**
 * npm run assets:get: downloads the original files from Poly Haven (CC0) into assets-original,
 * checking each against the checksum Poly Haven publishes. Files that are already there are kept.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const TEXTURES = ['brown_mud_dry', 'rocky_trail_02', 'brown_mud_02', 'rock_boulder_dry', 'forrest_ground_01', 'sparse_grass', 'aerial_grass_rock', 'pine_bark'];
const MODELS = ['fern_02', 'grass_medium_02', 'rock_moss_set_01', 'tree_stump_01', 'dead_tree_trunk', 'dry_branches_medium_01'];
const SKY = 'belfast_sunset_puresky';

interface RemoteFile { url: string; size: number; md5: string }
type Listing = Record<string, Record<string, Record<string, RemoteFile & { include?: Record<string, RemoteFile> }>>>;

let total = 0;
async function listing(id: string): Promise<Listing> {
  const response = await fetch(`https://api.polyhaven.com/files/${id}`, { headers: { 'User-Agent': 'asset-downloader' } });
  if (!response.ok) throw new Error(`${id}: ${response.status}`);
  return await response.json() as Listing;
}
async function save(file: RemoteFile, path: string): Promise<void> {
  if (new URL(file.url).host !== 'dl.polyhaven.org') throw new Error(`Unexpected host: ${file.url}`);
  const good = (data: Buffer): boolean => createHash('md5').update(data).digest('hex') === file.md5;
  if (existsSync(path) && good(readFileSync(path))) return;
  const response = await fetch(file.url);
  const data = Buffer.from(await response.arrayBuffer());
  if (!good(data)) throw new Error(`Checksum does not match: ${file.url}`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  total += data.length;
}

await Promise.all([
  ...TEXTURES.map(async (id) => {
    const files = await listing(id);
    await Promise.all(['Diffuse', 'nor_gl', 'arm', 'Displacement'].map((map) =>
      save(files[map]!['1k']!.jpg!, join('assets-original', 'textures', id, `${map}.jpg`))));
  }),
  ...MODELS.map(async (id) => {
    const model = (await listing(id)).gltf!['1k']!.gltf!;
    const folder = join('assets-original', 'models', id);
    await Promise.all([save(model, join(folder, 'model.gltf')),
      ...Object.entries(model.include ?? {}).map(([name, file]) => {
        if (name.includes('..')) throw new Error(`Unexpected path: ${name}`);
        return save(file, join(folder, name));
      })]);
  }),
  (async () => {
    // Only the needle textures: the full model is 78 MB.
    const model = (await listing('fir_sapling_medium')).gltf!['1k']!.gltf!;
    await Promise.all(Object.entries(model.include ?? {}).filter(([name]) => name.endsWith('.jpg') || name.endsWith('.png'))
      .map(([name, file]) => save(file, join('assets-original', 'fir', name.replaceAll('/', '_')))));
  })(),
  (async () => save((await listing(SKY)).hdri!['2k']!.hdr!, join('assets-original', 'sky.hdr')))(),
]);
console.log(`Downloaded ${(total / 1e6).toFixed(1)} MB`);
