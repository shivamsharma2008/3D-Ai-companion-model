import * as THREE from "three";
// The supplied GLBs share malformed, negatively scaled coat vertices (~60x the
// rest of the avatar). Apply a reversible per-mesh correction before skinning.
// Original files, UVs, material colors and all other geometry remain unchanged.
export function correctImportedCoat(root: THREE.Object3D) {
  root.traverse((o) => {
    if (
      !(o instanceof THREE.Mesh) ||
      !["Object_175", "Object_176", "Object_177"].includes(o.name)
    )
      return;
    const geometry = o.geometry.clone();
    geometry.scale(-1 / 60, -1 / 60, -1 / 60);
    const index = geometry.index;
    if (index)
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i);
        index.setX(i, index.getX(i + 2));
        index.setX(i + 2, a);
      }
    // Restored winding and outward normals must agree after the reflected export.
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    o.geometry.dispose();
    o.geometry = geometry;
  });
}
