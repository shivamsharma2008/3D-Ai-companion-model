import * as THREE from "three";
export function avatarCapabilities(root:THREE.Object3D,clips:THREE.AnimationClip[]) {
 const bones:string[]=[];const morphs:string[]=[];
 root.traverse(o=>{if((o as THREE.Bone).isBone)bones.push(o.name);if(o instanceof THREE.Mesh)morphs.push(...Object.keys(o.morphTargetDictionary||{}));});
 const groups={head:bones.filter(n=>/^(Head|Neck)_/.test(n)),eyes:bones.filter(n=>/^(Left|Right)Eye_0/.test(n)),spine:bones.filter(n=>/^(Hips|Spine|Chest)_/.test(n)),arms:bones.filter(n=>/^(Shoulder|Upper_Arm|Lower_Arm|Wrist)_/.test(n))};
 return {boneCount:bones.length,boneGroups:groups,morphTargets:[...new Set(morphs)],postures:clips.filter(c=>["idle","bow","Thinking_Tilt"].includes(c.name)).map(c=>c.name),eyeControl:clips.some(c=>c.name==="Eye_Tracking")?"authored clip":"unavailable",canBlink:morphs.some(n=>/blink/i.test(n)),canMoveEyes:clips.some(c=>c.name==="Eye_Tracking"),canMoveHead:bones.includes("Head_020"),canMoveArms:bones.some(n=>/arm/i.test(n)),hasJawBone:bones.some(n=>/jaw/i.test(n)),hasMouthMorphTargets:morphs.some(n=>/^(mouthOpen|jawOpen|viseme_aa)$/i.test(n)),hasFacialMorphTargets:morphs.length>0,availableAnimationClips:clips.map(c=>c.name)};
}
