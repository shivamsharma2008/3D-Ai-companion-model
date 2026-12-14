import { readGLB, loadGeometry } from "./model-utils.mjs";
import { writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import * as THREE from "three";
const file = new URL("../public/assets/models/elaina.glb", import.meta.url);
const { bytes, json } = await readGLB(file);
const gltf = await loadGeometry(file);
gltf.scene.updateMatrixWorld(true);
const meshes = [];
gltf.scene.traverse((o) => {
  if (o.isMesh) {
    o.computeBoundingBox?.();
    meshes.push({
      name: o.name,
      skinned: !!o.isSkinnedMesh,
      worldBox: new THREE.Box3().setFromObject(o, true),
      matrix: o.matrixWorld.toArray(),
    });
  }
});
const report = {
  sha256: createHash("sha256").update(bytes).digest("hex"),
  nodes: json.nodes.length,
  joints: json.skins[0].joints.length,
  meshes: json.meshes.length,
  materials: json.materials,
  textures: json.textures.length,
  morphTargets: json.meshes.reduce(
    (n, m) =>
      n + m.primitives.reduce((k, p) => k + (p.targets?.length || 0), 0),
    0,
  ),
  animations: json.animations.map((a) => ({
    name: a.name,
    channels: a.channels.length,
  })),
  meshBounds: meshes,
};
await writeFile(
  new URL("../model-report.json", import.meta.url),
  JSON.stringify(report, null, 2),
);
console.log(
  JSON.stringify(
    {
      sha256: report.sha256,
      nodes: report.nodes,
      joints: report.joints,
      morphTargets: report.morphTargets,
      animations: report.animations,
      box: new THREE.Box3().setFromObject(gltf.scene, true),
      meshes: meshes.map((m) => ({ name: m.name, box: m.worldBox })),
    },
    null,
    2,
  ),
);
