import * as THREE from "three";
import { createElainaAnimationClips } from "./referenceAnimations";

// Logical joints in the supplied animation source -> inspected GLB joints.
// Its shoulder pivots represent upper arms, not the avatar's clavicles.
export const JOINT_MAP: Record<string, string> = {
  hips: "Hips_02",
  spine: "Spine_017",
  chest: "Chest_018",
  neck: "Neck_019",
  head: "Head_020",
  shoulderL: "Upper_Arm_L_069",
  elbowL: "Lower_Arm_L_070",
  wristL: "Wrist_L_071",
  shoulderR: "Upper_Arm_R_049",
  elbowR: "Lower_Arm_R_050",
  wristR: "Wrist_R_051",
  hipL: "Upper_Leg_L_03",
  kneeL: "Lower_Leg_L_04",
  ankleL: "Foot_L_05",
  hipR: "Upper_Leg_R_010",
  kneeR: "Lower_Leg_R_011",
  ankleR: "Foot_R_012",
  hatPivot: "Hat_01_021",
  skirtPivot: "Root_Coat_00",
};
export function retargetClips(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const source = createElainaAnimationClips();
  const bones = new Map<string, THREE.Object3D>();
  root.traverse((o) => bones.set(o.name, o));
  const idle = source.idle;
  const clips = Object.values(source).map((clip) => {
    const tracks: THREE.KeyframeTrack[] = [];
    for (const t of clip.tracks) {
      const [logical, property] = t.name.split(".");
      const bone = bones.get(JOINT_MAP[logical]);
      if (!bone)
        throw new Error(
          `Missing retarget bone: ${logical} / ${JOINT_MAP[logical]}`,
        );
      // Keep root translation planted. Source units and axes differ from this FBX-derived GLB.
      if (property !== "quaternion") continue;
      const baseline = idle.tracks.find((x) => x.name === t.name)!;
      const neutral = new THREE.Quaternion()
        .fromArray(baseline.values, 0)
        .invert();
      const world = bone.getWorldQuaternion(new THREE.Quaternion());
      const inverseWorld = world.clone().invert();
      const rest = bone.quaternion.clone();
      const values: number[] = [];
      // Imported pose is already posed, not a T-pose. Only source deltas from its
      // logical neutral are applied, expressed in the bone's actual rest frame.
      for (let i = 0; i < t.values.length; i += 4) {
        const delta = new THREE.Quaternion()
          .fromArray(t.values, i)
          .multiply(neutral);
        const gain = /hip|knee|ankle/.test(logical)
          ? 0.55
          : logical === "hips"
            ? 0.3
            : logical === "hatPivot"
              ? 0.25
              : 0.7;
        delta
          .identity()
          .slerp(
            new THREE.Quaternion().fromArray(t.values, i).multiply(neutral),
            gain,
          );
        const localDelta = inverseWorld.clone().multiply(delta).multiply(world);
        rest
          .clone()
          .multiply(localDelta)
          .normalize()
          .toArray(values, values.length);
      }
      tracks.push(
        new THREE.QuaternionKeyframeTrack(
          `${bone.name}.quaternion`,
          t.times,
          values,
        ),
      );
    }
    return new THREE.AnimationClip(clip.name, clip.duration, tracks);
  });
  return clips;
}
