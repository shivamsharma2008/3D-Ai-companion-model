import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { loadGeometry } from "../scripts/model-utils.mjs";
import { AnimationController } from "../src/character/AnimationController";
import { FootGrounding } from "../src/character/FootGrounding";
import { AvatarExecutor } from "../src/character/AvatarExecutor";
import { localMovement, previews } from "../src/lib/movementCommands";
import { validateCommand } from "../src/lib/avatarCommands";

async function rig() {
  const g = await loadGeometry("public/assets/models/elaina.glb");
  return new AnimationController(g.scene, g.animations);
}
test("local phrases and Groq capability targets are real, bounded movements", async () => {
  const c = await rig();
  assert.equal(c.capabilities.boneCount, 156);
  for (const name of Object.keys(previews))
    assert.ok(
      c.clips.some((a) => a.name === name),
      name,
    );
  for (const s of [
    "Wave your hand.",
    "Wave with your left hand.",
    "Look at me.",
    "Nod your head.",
    "Shake your head.",
    "Give me a thumbs-up.",
    "Show me your thinking pose.",
    "Can you walk?",
    "Point to the left.",
    "Bow.",
    "Stretch.",
    "Stop moving.",
    "Return to your normal position.",
  ]) {
    assert.ok(validateCommand(localMovement(s), c.snapshot()), s);
  }
  for (const s of [
    "Do not wave",
    "I can walk",
    "Open GitHub",
    "What is a thumbs-up?",
  ])
    assert.equal(localMovement(s), null);
  c.dispose();
});
test("all runtime tracks bind, remain finite and release the mixer after repeats", async () => {
  const c = await rig();
  for (const clip of c.clips) {
    for (const t of clip.tracks)
      assert.ok(c.root.getObjectByName(t.name.split(".")[0]), t.name);
    c.playExplicit(clip.name);
    const frames = Math.ceil(clip.duration * 30);
    for (let i = 0; i < frames + 2; i++) {
      c.update(1 / 30, 0);
      c.root.traverse((b) => {
        if ((b as T.Bone).isBone)
          assert.ok(
            Math.abs(1 - b.quaternion.length()) < 0.0001,
            clip.name + " " + b.name,
          );
      });
    }
    assert.equal(c.current?.getClip().name, "idle");
    assert.equal(c.mixer.stats.actions.inUse, 1);
  }
  c.dispose();
});
test("hand excursion, relaxed recovery, repeated waves, speech priority and speed", async () => {
  const c = await rig(),
    at = (name: string) => c.root.getObjectByName(name)!,
    w = at("Wrist_R_051"),
    finger = at("Index_L_2_082");
  const initial = w.getWorldPosition(new T.Vector3()),
    rest = finger.quaternion.clone();
  c.playExplicit("wave");
  for (let i = 0; i < 60; i++) c.update(1 / 60, 0);
  assert.ok(w.getWorldPosition(new T.Vector3()).y > initial.y + 0.4);
  const before = w.quaternion.clone();
  c.playExplicit("wave");
  assert.equal(c.current?.time, 0);
  assert.ok(before.angleTo(w.quaternion) < 0.001);
  c.setState("speaking");
  c.configure(1.25, 1);
  for (let i = 0; i < 140; i++) c.update(1 / 60, 0.2);
  assert.equal(c.current?.getClip().name, "wave");
  for (let i = 0; i < 8; i++) c.update(1 / 60, 0.2);
  assert.equal(c.current?.getClip().name, "Talking_Gesture");
  c.playExplicit("fist");
  for (let i = 0; i < 60; i++) c.update(1 / 60, 0);
  assert.ok(rest.angleTo(finger.quaternion) > 1);
  c.resetInteraction();
  for (let i = 0; i < 40; i++) c.update(1 / 60, 0);
  assert.ok(rest.angleTo(finger.quaternion) < 0.001);
  c.dispose();
});
test("walk lifts alternating feet with a planted support foot and no root drift", async () => {
  const c = await rig(),
    wrapper = new T.Group();
  wrapper.add(c.root);
  const ground = new FootGrounding(wrapper, c.root),
    mesh = c.root.getObjectByName("Object_163")!;
  const sole = () => new T.Box3().setFromObject(mesh, true).min.y,
    base = sole();
  const positions = () =>
    ["Foot_L_05", "Foot_R_012"].map((k) =>
      c.root.getObjectByName(k)!.getWorldPosition(new T.Vector3()),
    );
  const rest = positions(),
    lift = [0, 0];
  let slip = 0,
    error = 0;
  c.playExplicit("walk");
  for (let i = 0; i < 84; i++) {
    c.update(1 / 30, 0);
    ground.update();
    const feet = positions();
    assert.ok(feet[0].x > feet[1].x);
    slip = Math.max(
      slip,
      Math.min(...feet.map((p, i) => p.distanceTo(rest[i]))),
    );
    error = Math.max(error, Math.abs(sole() - base));
    feet.forEach((p, i) => (lift[i] = Math.max(lift[i], p.y - rest[i].y)));
  }
  console.log({ lift, slip, error });
  assert.ok(Math.min(...lift) > 0.12 && slip < 0.03 && error < 0.008);
  assert.equal(wrapper.position.z, 0);
  c.dispose();
});
test("head and arm share a frame clock, then return to listening", async () => {
  const c = await rig(),
    x = new AvatarExecutor(c, () => {});
  c.setState("listening");
  const pending = x.run([
    localMovement("Wave with your left hand."),
    localMovement("Look right"),
  ]);
  for (let i = 0; i < 94; i++) {
    c.update(1 / 30, 0);
    await Promise.resolve();
  }
  assert.equal(c.snapshot().isListening, true);
  assert.equal(c.current?.getClip().name, "idle");
  assert.ok((await pending).every((r) => r.success));
  c.dispose();
});
