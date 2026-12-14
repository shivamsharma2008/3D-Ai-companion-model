import * as THREE from "three";

/** Ground the skinned shoe soles without changing bone or bind transforms. */
export class FootGrounding {
  private shoes?: THREE.SkinnedMesh;
  private indices: number[] = [];
  private ground = 0;
  private point = new THREE.Vector3();
  constructor(
    private wrapper: THREE.Object3D,
    root: THREE.Object3D,
  ) {
    this.wrapper.updateMatrixWorld(true);
    const shoes = root.getObjectByName("Object_163") as THREE.SkinnedMesh;
    if (!shoes?.isSkinnedMesh) return;
    this.shoes = shoes;
    const bounds = new THREE.Box3().setFromObject(shoes, true);
    this.ground = bounds.min.y;
    const cutoff = bounds.min.y + (bounds.max.y - bounds.min.y) * 0.4;
    const seen = new Set<string>();
    // Actual skinned samples include heel/toe blend weights. Deduplicate seams.
    for (let i = 0; i < shoes.geometry.attributes.position.count; i++) {
      shoes.getVertexPosition(i, this.point).applyMatrix4(shoes.matrixWorld);
      if (this.point.y > cutoff) continue;
      const key = this.point
        .toArray()
        .map((v) => v.toFixed(5))
        .join(",");
      if (!seen.has(key)) {
        seen.add(key);
        this.indices.push(i);
      }
    }
  }
  update() {
    if (!this.shoes || !this.indices.length) return;
    this.wrapper.updateMatrixWorld(true);
    let lowest = Infinity;
    for (const i of this.indices) {
      this.shoes
        .getVertexPosition(i, this.point)
        .applyMatrix4(this.shoes.matrixWorld);
      lowest = Math.min(lowest, this.point.y);
    }
    const correction=lowest-this.ground;
    if(!Number.isFinite(correction)||Math.abs(correction)<1e-7)return;
    this.wrapper.position.y -= correction;
    this.wrapper.updateMatrixWorld(true);
  }
}
