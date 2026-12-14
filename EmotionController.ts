import * as THREE from "three";
import { neutralReaction, type Reaction } from "../config/elainaIdentity";
export type CharacterState = "idle" | "listening" | "thinking" | "speaking";
// This model has eye bones but no smile, surprise or eyelid morphs. Convey those
// states through restrained head/gaze poses; never fabricate blendshape support.
export class EmotionController {
  head?: THREE.Object3D;
  eyes: THREE.Object3D[] = [];
  chest?: THREE.Object3D;
  reaction: Reaction = neutralReaction;
  private time = 0;
  private headFrame=new THREE.Quaternion();private chestFrame=new THREE.Quaternion();
  private headInverse=new THREE.Quaternion();private chestInverse=new THREE.Quaternion();
  private offset=new THREE.Quaternion();private angles=new THREE.Euler();
  private target=new THREE.Vector3();
  private pose = new THREE.Vector3();
  private chestPitch = 0;
  reset(){this.reaction=neutralReaction;this.time=0;this.pose.set(0,0,0);this.chestPitch=0;}
  react(reaction: Reaction,duration=6) {
    this.reaction = reaction;
    this.time = duration;
  }
  constructor(root: THREE.Object3D) {
    root.traverse((o) => {
      if (o.name === "Head_020") this.head = o;
      if (o.name === "Chest_018") this.chest = o;
      if (/^(Left|Right)Eye_0/.test(o.name)) this.eyes.push(o);
    });
    root.updateMatrixWorld(true);
    this.head?.getWorldQuaternion(this.headFrame);this.headInverse.copy(this.headFrame).invert();
    this.chest?.getWorldQuaternion(this.chestFrame);this.chestInverse.copy(this.chestFrame).invert();
  }
  apply(state: CharacterState, t: number, dt = 1 / 60, headAvailable=true) {
    this.time = Math.max(0, this.time - dt);
    const intensity =
      Math.min(0.8, Math.max(0, this.reaction.intensity)) *
      Math.min(1, this.time);
    const e = this.reaction.emotion;
    const target = this.target.set(0,0,0);
    if (e === "happy") target.x = Math.sin(t * 3) * 0.035;
    if (e === "laughing") target.x = -0.02 + Math.sin(t * 9) * 0.022;
    if (e === "confused" || e === "thinking") target.z = 0.07;
    if (e === "curious") {
      target.z = 0.035;
      target.y = Math.sin(t) * 0.025;
    }
    if (e === "appreciative") target.x = 0.025;
    if (e === "surprised") target.x = -0.09;
    if (e === "empathetic") {
      target.x = 0.035;
      target.z = -0.025;
    }
    target.multiplyScalar(intensity);
    this.pose.lerp(target, 1 - Math.exp(-dt * 5));
    this.chestPitch +=
      ((e === "laughing"
        ? Math.sin(t * 9) * 0.038 * intensity
        : e === "surprised" ? -.04*intensity : e === "empathetic"
          ? 0.012 * intensity
          : 0) -
        this.chestPitch) *
      (1 - Math.exp(-dt * 6));
    const pitch =
      state === "listening"
        ? -0.025
        : state === "speaking"
          ? Math.sin(t * 2.3) * 0.012
          : 0;
    const roll = state === "thinking" ? 0.035 : 0;
    if(headAvailable){
      this.offset.setFromEuler(this.angles.set(pitch+this.pose.x,this.pose.y,roll+this.pose.z));
      this.offset.premultiply(this.headInverse).multiply(this.headFrame);
      this.head?.quaternion.multiply(this.offset).normalize();
    }
    this.offset.setFromEuler(this.angles.set(this.chestPitch,0,0));
    this.offset.premultiply(this.chestInverse).multiply(this.chestFrame);
    this.chest?.quaternion.multiply(this.offset).normalize();
  }
}
