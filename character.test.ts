import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { loadGeometry } from "../scripts/model-utils.mjs";
import { retargetClips, JOINT_MAP } from "../src/character/BoneRetargeting";
import { correctImportedCoat } from "../src/character/AssetCorrections";
import { stepSpring } from "../src/character/referenceAnimations";
import { LipSyncController } from "../src/character/LipSyncController";
import { FootGrounding } from "../src/character/FootGrounding";

test("bow and walk keep the lower shoe near its rest ground height", async () => {
  const g = await loadGeometry("public/assets/models/elaina.glb");
  correctImportedCoat(g.scene);
  const wrapper = new THREE.Group();
  wrapper.add(g.scene);
  wrapper.updateMatrixWorld(true);
  const shoes = g.scene.getObjectByName("Object_163")!;
  const ground = new THREE.Box3().setFromObject(shoes, true).min.y;
  const grounding = new FootGrounding(wrapper, g.scene);
  const clips = retargetClips(g.scene);
  for (const name of ["walk", "bow"]) {
    const mixer = new THREE.AnimationMixer(g.scene);
    const clip = clips.find((c) => c.name === name)!;
    mixer.clipAction(clip).play();
    for (let i = 0; i < 12; i++) {
      mixer.update(clip.duration / 12);
      grounding.update();
      const current = new THREE.Box3().setFromObject(shoes, true).min.y;
      assert.ok(
        Math.abs(current - ground) < 0.025,
        `${name}: sole error ${current - ground}`,
      );
    }
    mixer.stopAllAction();
  }
});
test("actual avatar: every retarget and embedded clip binds and produces finite geometry", async () => {
  const g = await loadGeometry("public/assets/models/elaina.glb");
  correctImportedCoat(g.scene);
  g.scene.updateMatrixWorld(true);
  for (const name of Object.values(JOINT_MAP))
    assert.ok(g.scene.getObjectByName(name), name);
  const clips = [...retargetClips(g.scene), ...g.animations];
  assert.equal(clips.length, 14);
  const rest = new THREE.Box3().setFromObject(g.scene, true);
  assert.ok(rest.getSize(new THREE.Vector3()).y < 15);
  for (const clip of clips) {
    const mixer = new THREE.AnimationMixer(g.scene);
    const action = mixer.clipAction(clip);
    action.play();
    for (const track of clip.tracks) {
      assert.ok(g.scene.getObjectByName(track.name.split(".")[0]), track.name);
      assert.ok([...track.values].every(Number.isFinite), clip.name);
    }
    for (let i = 0; i < 8; i++) {
      mixer.update(clip.duration / 8);
      g.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(g.scene, true);
      for (const value of [...box.min.toArray(), ...box.max.toArray()])
        assert.ok(Number.isFinite(value), clip.name);
      assert.ok(
        box.getSize(new THREE.Vector3()).length() < 40,
        clip.name + " should remain avatar-sized",
      );
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(g.scene);
  }
});
test("unsupported mouth controls leave original geometry untouched", async () => {
  const g = await loadGeometry("public/assets/models/elaina.glb");
  const mesh = g.scene.getObjectByName("Object_185") as THREE.Mesh;
  const original = Array.from(mesh.geometry.attributes.position.array);
  const lip = new LipSyncController(g.scene);
  assert.deepEqual(
    Array.from(mesh.geometry.attributes.position.array),
    original,
  );
  lip.update(0.2, 0.05);
  assert.equal(lip.supported,false);
  assert.equal(mesh.morphTargetInfluences,undefined);
  for (let i = 0; i < 120; i++) lip.update(0, 1 / 60);
  assert.equal(lip.value,0);
  lip.enabled = false;
  lip.update(1, 1);
  assert.equal(lip.value,0);
});
test("spring remains bounded through tab stalls", () => {
  const s = { value: 0, velocity: 0 };
  for (let i = 0; i < 500; i++)
    stepSpring(s, 0.02, 35, 9, i % 20 === 0 ? 5 : 1 / 60);
  assert.ok(Math.abs(s.value - 0.02) < 0.001);
  assert.ok(Number.isFinite(s.velocity));
});

test("cancel clears deferred emotion and manual animation priority without changing clips",async()=>{
 const {AnimationController}=await import("../src/character/AnimationController");
 const g=await loadGeometry("public/assets/models/elaina.glb");const c=new AnimationController(g.scene,g.animations);
 const clips=c.clips.map(x=>JSON.stringify(x.toJSON()));
 c.setState("thinking");c.react({emotion:"happy",intensity:.6,voice_style:"cheerful",animation:"Nod_Yes"});
 c.playExplicit("wave");c.setState("speaking");assert.equal(c.current?.getClip().name,"wave");
 c.resetInteraction();c.setState("speaking");assert.equal(c.current?.getClip().name,"Talking_Gesture");
 c.setState("idle");assert.equal(c.current?.getClip().name,"idle");
 assert.deepEqual(c.clips.map(x=>JSON.stringify(x.toJSON())),clips);c.dispose();
});
