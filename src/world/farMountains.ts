import { BufferAttribute, BufferGeometry, Mesh, MeshStandardNodeMaterial } from 'three/webgpu';
import { attribute, mix, normalWorldGeometry, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { fbm, noise2 } from '../core/noise.ts';
import { mountainBounds } from './mountain.ts';
import { smooth } from './surfaces.ts';

/** Around the whole ring, and from its near edge to its far edge. */
const AROUND = 560;
const DEEP = 44;

/** Sharp crests, as on real mountains: noise folded at zero. */
const ridged = (x: number, z: number): number => {
  // Bent by more noise, so the crests wander instead of forming cones.
  const bx = x + 0.5 * noise2(x * 1.3 + 4, z * 1.3);
  const bz = z + 0.5 * noise2(x * 1.3, z * 1.3 + 9);
  let sum = 0;
  let size = 0.5;
  let scale = 1;
  let above = 1;
  for (let i = 0; i < 6; i++) {
    const fold = (1 - Math.min(1, Math.abs(noise2(bx * scale + i * 9.1, bz * scale)) * 1.5)) ** 1.6;
    sum += size * fold * above;
    above = Math.min(1, 0.35 + fold);
    size *= 0.5;
    scale *= 2.05;
  }
  return sum;
};

/** A ring of high peaks around the map. Only for looking at: nobody can ride there. */
export function createFarMountains(): Mesh {
  const midX = (mountainBounds.minX + mountainBounds.maxX) / 2;
  const midZ = (mountainBounds.minZ + mountainBounds.maxZ) / 2;
  const halfX = (mountainBounds.maxX - mountainBounds.minX) / 2;
  const halfZ = (mountainBounds.maxZ - mountainBounds.minZ) / 2;
  const position = new Float32Array((AROUND + 1) * (DEEP + 1) * 3);
  const index: number[] = [];
  for (let j = 0; j <= DEEP; j++) {
    const t = j / DEEP;
    for (let i = 0; i <= AROUND; i++) {
      const a = ((i % AROUND) / AROUND) * Math.PI * 2;
      // Starts a little inside the edge of the land, so no gap shows.
      const [x, z] = [midX + Math.cos(a) * (halfX * 1.12 + 1250 * t), midZ + Math.sin(a) * (halfZ * 1.12 + 1250 * t)];
      const rise = smooth(t / 0.7);
      const crest = ridged(x / 900, z / 900);
      const at = (j * (AROUND + 1) + i) * 3;
      position[at] = x;
      position[at + 1] = -330 + rise * (190 + 470 * crest) + 40 * fbm(x / 130, z / 130, 3) * rise;
      position[at + 2] = z;
      if (i < AROUND && j < DEEP) {
        const p = at / 3;
        index.push(p, p + 1, p + AROUND + 1, p + 1, p + AROUND + 2, p + AROUND + 1);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const m = new MeshStandardNodeMaterial({ roughness: 1, metalness: 0, side: 2 });
  const height = attribute<'vec3'>('position', 'vec3').y;
  const steep = smoothstep(0.86, 0.6, normalWorldGeometry.y.abs());
  const land = mix(vec3(0.12, 0.13, 0.07), vec3(0.2, 0.18, 0.17), steep);
  // Old snow lies on the high flat parts.
  const snow = smoothstep(130, 260, height.add(positionWorld.x.mul(0.05).sin().mul(18))).mul(steep.mul(0.85).oneMinus());
  m.colorNode = mix(land, vec3(0.5, 0.52, 0.57), snow);
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}
