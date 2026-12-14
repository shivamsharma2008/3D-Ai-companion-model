import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { correctImportedCoat } from "./AssetCorrections";
export async function loadModel(renderer: THREE.WebGLRenderer) {
  const gltf = await new GLTFLoader().loadAsync("/assets/models/elaina.glb");
  correctImportedCoat(gltf.scene);
  gltf.scene.updateMatrixWorld(true);
  // The prop and ribbon were exported as static meshes. Attach them while
  // preserving their rest-world transforms so they follow gestures correctly.
  const wand = gltf.scene.getObjectByName("Wand"),
    wrist = gltf.scene.getObjectByName("Wrist_R_051");
  if (wand && wrist) wrist.attach(wand);
  const ribbon = gltf.scene.getObjectByName("ribbon"),
    chest = gltf.scene.getObjectByName("Chest_018");
  if (ribbon && chest) chest.attach(ribbon);
  gltf.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.frustumCulled = false;
      o.castShadow = true;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        // The original author uses emissive maps for anime shading. Keep all colors.
        m.toneMapped = false;
        for (const value of Object.values(m))
          if (value instanceof THREE.Texture) {
            value.anisotropy = Math.min(
              8,
              renderer.capabilities.getMaxAnisotropy(),
            );
            value.minFilter = THREE.LinearMipmapLinearFilter;
            value.magFilter = THREE.LinearFilter;
            value.generateMipmaps = true;
          }
      }
    }
  });
  gltf.scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gltf.scene, true);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const wrapper = new THREE.Group();
  wrapper.add(gltf.scene);
  wrapper.scale.setScalar(2.15 / size.y);
  gltf.scene.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
  return { gltf, wrapper };
}
