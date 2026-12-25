import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, DirectionalLight, Fog, HemisphereLight, InstancedMesh, Mesh,
  MeshStandardMaterial, MeshStandardNodeMaterial, Object3D, Scene,
} from 'three/webgpu';
import { float, fwidth, max, min, mix, positionWorld, smoothstep, vec3 } from 'three/tsl';
import type { BikeWorld } from '../bike/physics.ts';
import { heightAt } from '../world/height.ts';
import { createSurface, surfaceAt, type SurfaceName } from '../world/surfaces.ts';

/** Metres. Tiles that the camera cannot see are skipped. */
const TILE = 40;
const TILES_ACROSS = 9;
/** Grid spacings to try, coarse first. A tile uses the first one that is accurate enough. */
const SPACINGS = [4, 1, 0.5, 0.25] as const;
/** Largest allowed gap in metres between the drawn ground and `heightAt`. */
const TOLERANCE = 0.02;
/** The tile edges hang down this far, to hide hairline gaps between coarse and fine tiles. */
const SKIRT = 0.3;

const SURFACE_COLORS: Record<SurfaceName, number> = {
  packed: 0xa39a88, loose: 0xc98f4a, mud: 0x6b4a30, rock: 0x7f93a8, roots: 0x6f8f4f, puddle: 0x3f86b5,
};
const BASE_COLOR = new Color(0x83878a);

const sample = createSurface();

/** Largest error of a flat grid with this spacing, in height and in surface edges. */
function gridError(x0: number, z0: number, spacing: number): number {
  const cells = TILE / spacing;
  const per = Math.max(1, Math.round(spacing));
  let worst = 0;
  const blendAt = (x: number, z: number): number => {
    surfaceAt(x, z, sample);
    return sample.blend * 0.04;
  };
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      const x = x0 + i * spacing;
      const z = z0 + j * spacing;
      const [a, b, c, d] = [heightAt(x, z), heightAt(x + spacing, z), heightAt(x, z + spacing), heightAt(x + spacing, z + spacing)];
      const [p, q, r, s] = [blendAt(x, z), blendAt(x + spacing, z), blendAt(x, z + spacing), blendAt(x + spacing, z + spacing)];
      for (let m = 0; m < per; m++) {
        for (let n = 0; n < per; n++) {
          const u = (m + 0.5) / per;
          const v = (n + 0.5) / per;
          const mixed = (e: number, f: number, g: number, h: number): number => (e * (1 - u) + f * u) * (1 - v) + (g * (1 - u) + h * u) * v;
          const px = x + u * spacing;
          const pz = z + v * spacing;
          worst = Math.max(worst, Math.abs(mixed(a, b, c, d) - heightAt(px, pz)), Math.abs(mixed(p, q, r, s) - blendAt(px, pz)));
        }
      }
      if (worst > TOLERANCE) return worst;
    }
  }
  return worst;
}

function buildTile(x0: number, z0: number): BufferGeometry {
  const spacing = SPACINGS.find((s) => gridError(x0, z0, s) <= TOLERANCE) ?? 0.25;
  const cells = TILE / spacing;
  // One extra ring of points on each side makes the skirt.
  const side = cells + 3;
  const position = new Float32Array(side * side * 3);
  const normal = new Float32Array(side * side * 3);
  const color = new Float32Array(side * side * 3);
  const tint = new Color();
  const patch = new Color();
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const at = (j * side + i) * 3;
      const x = x0 + Math.min(cells, Math.max(0, i - 1)) * spacing;
      const z = z0 + Math.min(cells, Math.max(0, j - 1)) * spacing;
      const edge = i === 0 || j === 0 || i === side - 1 || j === side - 1;
      position[at] = x;
      position[at + 1] = heightAt(x, z) - (edge ? SKIRT : 0);
      position[at + 2] = z;
      const nx = (heightAt(x - 0.1, z) - heightAt(x + 0.1, z)) / 0.2;
      const nz = (heightAt(x, z - 0.1) - heightAt(x, z + 0.1)) / 0.2;
      const length = Math.hypot(nx, 1, nz);
      normal[at] = nx / length;
      normal[at + 1] = 1 / length;
      normal[at + 2] = nz / length;
      surfaceAt(x, z, sample);
      // Just outside a patch the sample is called "packed", so ask for the patch itself.
      const name = sample.blend > 0 && sample.name === 'packed' ? nearbyPatch(x, z) : sample.name;
      tint.copy(BASE_COLOR).lerp(patch.set(SURFACE_COLORS[name]), sample.blend);
      tint.toArray(color, at);
    }
  }
  const index = new Uint32Array((side - 1) ** 2 * 6);
  let k = 0;
  for (let j = 0; j < side - 1; j++) {
    for (let i = 0; i < side - 1; i++) {
      const a = j * side + i;
      index.set([a, a + side, a + 1, a + 1, a + side, a + side + 1], k);
      k += 6;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('color', new BufferAttribute(color, 3));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}

const nearby = createSurface();
function nearbyPatch(x: number, z: number): SurfaceName {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    surfaceAt(x + dx, z + dz, nearby);
    if (nearby.blend > 0.5) return nearby.name;
  }
  return 'packed';
}

/** Grey ground with drawn lines every metre and every 10 metres, to judge speed and slope by. */
function groundMaterial(): MeshStandardNodeMaterial {
  const lines = (size: number, width: number) => {
    const p = positionWorld.xz.div(size);
    const blur = fwidth(p).max(1e-5);
    const away = p.fract().sub(0.5).abs().sub(0.5).abs().sub(width / size / 2).max(0).div(blur);
    const strength = float(1).sub(min(min(away.x, away.y), 1));
    // Far away the lines would shimmer, so they fade out first.
    return strength.mul(float(1).sub(smoothstep(0.15, 0.6, max(blur.x, blur.y))));
  };
  const material = new MeshStandardNodeMaterial({ roughness: 1, vertexColors: true });
  const shade = float(1).sub(lines(1, 0.03).mul(0.22)).sub(lines(10, 0.12).mul(0.3));
  material.colorNode = mix(vec3(0), vec3(1), shade.max(0.4));
  return material;
}

/** The Phase 1 test field in plain colours. */
export class FieldScene {
  readonly scene = new Scene();

  constructor(world: BikeWorld) {
    const { scene } = this;
    const sky = new Color(0xb9c4cc);
    scene.background = sky;
    scene.fog = new Fog(sky, 90, 320);
    scene.add(new HemisphereLight(0xdfe9f2, 0x5b554c, 1.7));
    const sun = new DirectionalLight(0xfff0dc, 3);
    // Low and from the side, so slopes and bumps are easy to read.
    sun.position.set(-50, 38, -25);
    scene.add(sun);

    const ground = groundMaterial();
    const start = (-TILE * TILES_ACROSS) / 2;
    for (let i = 0; i < TILES_ACROSS; i++) {
      for (let j = 0; j < TILES_ACROSS; j++) {
        const tile = new Mesh(buildTile(start + i * TILE, start + j * TILE), ground);
        tile.matrixAutoUpdate = false;
        scene.add(tile);
      }
    }

    const placer = new Object3D();
    const solids = new InstancedMesh(new BoxGeometry(2, 2, 2), new MeshStandardMaterial({ color: 0xe2571e, roughness: 0.7 }), world.obstacles.length);
    world.obstacles.forEach((o, i) => {
      placer.position.set(o.x, heightAt(o.x, o.z) + o.halfY, o.z);
      placer.rotation.set(0, o.heading, 0);
      placer.scale.set(o.halfX, o.halfY, o.halfZ);
      placer.updateMatrix();
      solids.setMatrixAt(i, placer.matrix);
    });
    solids.frustumCulled = false;
    scene.add(solids);

    // Thin blue poles mark a checkpoint. They are not solid.
    const poles = new InstancedMesh(new BoxGeometry(0.08, 2.4, 0.08).translate(0, 1.2, 0),
      new MeshStandardMaterial({ color: 0x2f7fd0, roughness: 0.7 }), world.checkpoints.length * 2);
    placer.scale.set(1, 1, 1);
    world.checkpoints.forEach((c, i) => {
      for (const side of [-1, 1]) {
        const x = c.x + Math.cos(c.heading) * 3.5 * side;
        const z = c.z - Math.sin(c.heading) * 3.5 * side;
        placer.position.set(x, heightAt(x, z), z);
        placer.updateMatrix();
        poles.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), placer.matrix);
      }
    });
    poles.frustumCulled = false;
    scene.add(poles);
  }
}
