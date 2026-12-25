import { type BufferGeometry, Group, type Material, Mesh, type Object3D } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Joins the meshes directly inside each group into one per material, so a detailed model costs a few
 * draw calls instead of hundreds. Groups stay separate, because they move.
 */
export function mergeMeshes(group: Object3D, keep: readonly Mesh[] = []): void {
  for (const child of [...group.children]) if (child instanceof Group) mergeMeshes(child, keep);
  const byMaterial = new Map<Material, Mesh[]>();
  for (const child of group.children) {
    if (!(child instanceof Mesh) || keep.includes(child)) continue;
    const material = child.material as Material;
    (byMaterial.get(material) ?? byMaterial.set(material, []).get(material)!).push(child);
  }
  for (const [material, meshes] of byMaterial) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((mesh): BufferGeometry => {
      mesh.updateMatrix();
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      return g.applyMatrix4(mesh.matrix);
    });
    const joined = new Mesh(mergeGeometries(parts)!, material);
    joined.castShadow = meshes.some((m) => m.castShadow);
    joined.receiveShadow = meshes.some((m) => m.receiveShadow);
    for (const mesh of meshes) {
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    group.add(joined);
  }
}
