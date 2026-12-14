import { bodyClips } from "./BodyClips";
import { safeSnapshot } from "../lib/avatarCommands";
import { avatarCapabilities } from "./AvatarCapabilities";
import * as THREE from "three";
import { retargetClips } from "./BoneRetargeting";
import { IdleBehavior } from "./IdleBehavior";
import { EmotionController, type CharacterState } from "./EmotionController";
import { LipSyncController } from "./LipSyncController";
import { stepSpring } from "./referenceAnimations";
import { neutralReaction, type Reaction } from "../config/elainaIdentity";
export class AnimationController {
  capabilities: ReturnType<typeof avatarCapabilities>;
  mixer: THREE.AnimationMixer;
  clips: THREE.AnimationClip[];
  state: CharacterState = "idle";
  current?: THREE.AnimationAction;
  elapsed = 0;
  private oneShot = false;
  private motionPaused = false;
  private sequence = false;
  private disposed = false;
  private frameWaiters = new Set<(disposed?: boolean) => void>();
  private headFrame = new THREE.Quaternion();
  private headFrameInverse = new THREE.Quaternion();
  private offset = new THREE.Quaternion();
  private angles = new THREE.Euler();
  private speed = 1;
  private strength = 1;
  private fade = 0;
  private fadeLength = 0.28;
  private breath = 0;
  private settle = 0;
  private settleGoal = 0;
  private settleAt = 0;
  private joints: {
    bone: THREE.Object3D;
    rest: THREE.Quaternion;
    base: THREE.Quaternion;
    from: THREE.Quaternion;
  }[] = [];
  private layers = new Map<
    string,
    { bone: THREE.Object3D; frame: THREE.Quaternion; inverse: THREE.Quaternion }
  >();
  private reserved = new Set<string>();
  private speechBlend = 0;
  configure(speed: number, strength: number) {
    this.speed = Number.isFinite(speed)
      ? THREE.MathUtils.clamp(speed, 0.7, 1.3)
      : 1;
    this.strength = Number.isFinite(strength)
      ? THREE.MathUtils.clamp(strength, 0.65, 1)
      : 1;
  }
  private layer(name: string, x: number, y = 0, z = 0) {
    const l = this.layers.get(name);
    if (!l) return;
    this.offset
      .setFromEuler(this.angles.set(x, y, z))
      .premultiply(l.inverse)
      .multiply(l.frame);
    l.bone.quaternion.multiply(this.offset).normalize();
  }
  beginSequence() {
    this.sequence = true;
  }
  endSequence() {
    if (this.disposed) return;
    this.sequence = false;
    this.headTarget.set(0, 0, 0);
    this.headUntil = 0;
    this.explicitUntil = 0;
    if (!this.motionPaused) {
      this.play(this.baseClip());
    }
  }
  waitForMotion(duration: number, signal: AbortSignal, watchdogMs = 8000) {
    const start = this.elapsed;
    return new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.frameWaiters.delete(check);
        signal.removeEventListener("abort", cancel);
      };
      const cancel = () => {
        cleanup();
        reject(new Error("Cancelled"));
      };
      const check = (disposed = false) => {
        if (disposed) {
          cancel();
          return;
        }
        if (this.elapsed - start + 1e-6 >= duration) {
          cleanup();
          resolve();
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("Animation frame timeout"));
      }, watchdogMs);
      this.frameWaiters.add(check);
      signal.addEventListener("abort", cancel, { once: true });
      if (signal.aborted || this.disposed) cancel();
    });
  }
  private baseClip() {
    return this.state === "thinking"
      ? "Thinking_Tilt"
      : this.state === "speaking"
        ? "Talking_Gesture"
        : "idle";
  }
  stopAnimation() {
    this.motionPaused = true;
    this.lips.reset();
  }
  private headPose = new THREE.Vector3();
  private headTarget = new THREE.Vector3();
  private headUntil = 0;
  snapshot() {
    return safeSnapshot({
      clips: this.clips.map((c) => c.name),
      head: !!this.emotion.head,
      state: this.sequence ? "performing_action" : this.state,
      emotion: this.emotion.reaction.emotion,
      currentAnimation: this.current?.getClip().name,
      isSpeaking: this.state === "speaking",
      isListening: this.state === "listening",
    });
  }
  applyEmotion(emotion: Reaction, duration = 6) {
    this.emotion.react(emotion, duration);
  }
  moveHead(direction: string, intensity: number, duration: number) {
    if (!this.emotion.head) throw new Error("Head control unavailable");
    this.motionPaused = false;
    this.headTarget.set(0, 0, 0);
    const angle = 0.22 * intensity * this.strength;
    if (direction === "left") this.headTarget.y = angle;
    if (direction === "right") this.headTarget.y = -angle;
    if (direction === "center") this.headTarget.x = -angle * 0.21;
    if (direction === "up") this.headTarget.x = -angle;
    if (direction === "down") this.headTarget.x = angle;
    if (direction === "tilt") this.headTarget.z = angle;
    this.headUntil = this.elapsed + duration;
  }

  private explicitUntil = 0;
  playExplicit(name: string, duration?: number, intensity = 0.7) {
    const clip = this.clips.find((c) => c.name === name);
    if (!clip) return;
    const seconds =
      duration === undefined
        ? clip.duration
        : THREE.MathUtils.clamp(duration, 0.25, 6);
    this.motionPaused = false;
    this.explicitUntil = this.elapsed + seconds;
    this.play(name, true);
    this.current?.setEffectiveTimeScale(clip.duration / seconds);
    this.fadeLength = Math.min(0.28, seconds * 0.32);
    // Preserve authored timing/pose; a bounded weight controls gesture strength.
    const weight = Math.max(0.35, Math.min(1, intensity / 0.7)) * this.strength;
    // Preserve sufficient elbow flexion for a recognisable wave and wand clearance.
    this.current?.setEffectiveWeight(
      /wave|stretch/i.test(name) ? 0.8 + 0.2 * weight : weight,
    );
  }
  resetInteraction() {
    if (this.disposed) return;
    this.motionPaused = false;
    this.sequence = false;
    for (const check of [...this.frameWaiters]) check(true);

    this.headPose.set(0, 0, 0);
    this.headTarget.set(0, 0, 0);
    this.headUntil = 0;
    for (const s of this.secondary) {
      s.value = 0;
      s.velocity = 0;
    }
    this.explicitUntil = 0;
    this.reaction = undefined;
    this.emotion.reset();
    this.lips.reset();
    this.speechBlend = 0;
    this.state = "idle";
    this.play("idle");
  }
  private idle: IdleBehavior;
  private emotion: EmotionController;
  private reaction?: Reaction;

  react(reaction: Reaction) {
    this.reaction = reaction.emotion === "neutral" ? undefined : reaction;
    this.emotion.react(reaction);
    if (this.state === "speaking") this.playReaction();
  }
  private playReaction() {
    if (this.motionPaused || this.sequence || this.elapsed < this.explicitUntil)
      return;
    if (this.reaction && this.reaction.emotion !== "neutral") {
      this.emotion.react(this.reaction);
      if (this.reaction.animation !== "idle" && !this.oneShot)
        this.playExplicit(
          this.reaction.emotion === "laughing"
            ? "laugh"
            : this.reaction.animation,
        );
      this.reaction = undefined;
    }
  }
  lips: LipSyncController;
  private secondary: {
    bone: THREE.Object3D;
    rest: THREE.Quaternion;
    value: number;
    velocity: number;
  }[] = [];

  constructor(
    public root: THREE.Object3D,
    embedded: THREE.AnimationClip[],
  ) {
    this.clips = bodyClips(root, [...retargetClips(root), ...embedded]);
    this.capabilities = avatarCapabilities(root, this.clips);
    this.idle = new IdleBehavior(this.clips.map((c) => c.name));
    root.traverse((o) => {
      if (
        (o as THREE.Bone).isBone &&
        /^(HairBack_0[23]|HairSide_(Left|Right)_01|Coat_[LR]_Side_02)/.test(
          o.name,
        )
      )
        this.secondary.push({
          bone: o,
          rest: o.quaternion.clone(),
          value: 0,
          velocity: 0,
        });
    });
    const names = new Set(
      this.clips.flatMap((c) => c.tracks.map((t) => t.name.split(".")[0])),
    );
    for (const name of [...names, ...this.secondary.map((s) => s.bone.name)]) {
      const bone = root.getObjectByName(name);
      if (!bone || this.layers.has(name)) continue;
      const frame = bone.getWorldQuaternion(new THREE.Quaternion());
      this.layers.set(name, { bone, frame, inverse: frame.clone().invert() });
      this.joints.push({
        bone,
        rest: bone.quaternion.clone(),
        from: bone.quaternion.clone(),
        base: bone.quaternion.clone(),
      });
    }
    this.mixer = new THREE.AnimationMixer(root);
    this.emotion = new EmotionController(root);
    this.emotion.head?.getWorldQuaternion(this.headFrame);
    this.headFrameInverse.copy(this.headFrame).invert();
    this.lips = new LipSyncController(root);
    this.play("idle");
  }
  play(name: string, once = false) {
    const clip = this.clips.find((c) => c.name === name);
    if (!clip) return;
    // Snapshot the displayed pose, including a partially faded gesture. Only
    // one mixer action owns the base pose. Never capture offsets as bind pose.
    for (const j of this.joints) j.from.copy(j.bone.quaternion);
    this.current?.stop();
    for (const j of this.joints) {
      j.bone.quaternion.copy(j.rest);
      j.base.copy(j.rest);
    }
    this.reserved = new Set(clip.tracks.map((t) => t.name.split(".")[0]));
    const next = this.mixer
      .clipAction(clip)
      .reset()
      .setEffectiveWeight(1)
      .setEffectiveTimeScale(1);
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;
    next.play();
    this.mixer.update(0);
    for (const j of this.joints) {
      j.base.copy(j.bone.quaternion);
      j.bone.quaternion.copy(j.from);
    }
    this.fade = 0;
    this.fadeLength = 0.28;
    this.oneShot = once;
    this.current = next;
  }
  setState(state: CharacterState) {
    if (this.state === state) return;
    const wasSpeaking = this.state === "speaking";
    this.state = state;
    if (wasSpeaking && state !== "speaking") this.lips.reset();
    if (wasSpeaking) this.reaction = undefined;
    if (this.motionPaused || this.sequence || this.elapsed < this.explicitUntil)
      return;
    this.play(this.baseClip());
    if (state === "speaking") this.playReaction();
    // A text-only emotional reaction may continue briefly; speech completion fades it out.
    if (wasSpeaking && state !== "speaking") {
      this.reaction = undefined;
      this.emotion.react(neutralReaction);
    }
  }
  update(dt: number, amplitude: number) {
    if (this.disposed) return;
    dt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.05)) : 0;
    if (this.motionPaused) {
      this.lips.update(this.state === "speaking" ? amplitude : 0, dt);
      return;
    }
    const audioDt = dt;
    dt *= this.speed;
    this.elapsed += dt;
    for (const j of this.joints) j.bone.quaternion.copy(j.base);
    this.mixer.update(dt);
    for (const j of this.joints) j.base.copy(j.bone.quaternion);
    this.breath += dt * (1.54 + 0.15 * Math.sin(this.elapsed * 0.41));
    const breath = Math.sin(this.breath);
    this.layer("Chest_018", 0.011 * breath);
    if (this.elapsed >= this.settleAt) {
      this.settleAt = this.elapsed + 3 + Math.random() * 5;
      this.settleGoal = (Math.random() - 0.5) * 0.04;
    }
    this.settle = THREE.MathUtils.damp(
      this.settle,
      this.state === "idle" && !this.sequence && !this.oneShot
        ? this.settleGoal
        : 0,
      2,
      dt,
    );
    this.layer("Spine_017", 0, 0, this.settle);
    this.layer("Chest_018", 0, 0, -this.settle * 0.66);
    this.layer("Shoulder_L_068", 0, 0, 0.009 * breath);
    this.layer("Shoulder_R_048", 0, 0, -0.009 * breath);
    this.speechBlend = THREE.MathUtils.damp(
      this.speechBlend,
      this.state === "speaking" ? 1 : 0,
      7,
      dt,
    );
    if (!this.reserved.has("Lower_Arm_L_070"))
      this.layer(
        "Lower_Arm_L_070",
        -(0.14 + 0.11 * Math.sin(this.elapsed * 3.1)) * this.speechBlend,
      );
    if (!this.reserved.has("Head_020") && this.elapsed >= this.headUntil)
      this.layer(
        "Neck_019",
        0.024 * Math.sin(this.elapsed * 3.3) * this.speechBlend,
      );
    this.emotion.apply(
      this.state,
      this.elapsed,
      dt,
      this.elapsed >= this.headUntil && !this.reserved.has("Head_020"),
    );
    if (this.elapsed >= this.headUntil) this.headTarget.set(0, 0, 0);
    this.headPose.lerp(this.headTarget, 1 - Math.exp(-dt * 7));
    this.layer(
      "Neck_019",
      this.headPose.x * 0.32,
      this.headPose.y * 0.32,
      this.headPose.z * 0.32,
    );
    this.offset.setFromEuler(
      this.angles.set(
        this.headPose.x * 0.68,
        this.headPose.y * 0.68,
        this.headPose.z * 0.68,
      ),
    );
    this.offset.premultiply(this.headFrameInverse).multiply(this.headFrame);
    this.emotion.head?.quaternion.multiply(this.offset).normalize();

    for (const s of this.secondary) {
      const v = stepSpring(s, Math.sin(this.elapsed * 1.15) * 0.012, 35, 9, dt);
      s.bone.quaternion.multiply(
        this.offset.setFromEuler(this.angles.set(v, 0, v * 0.3)),
      );
    }
    this.fade = Math.min(1, this.fade + dt / this.fadeLength);
    if (this.fade < 1) {
      const blend = THREE.MathUtils.smootherstep(this.fade, 0, 1);
      for (const j of this.joints) j.bone.quaternion.slerp(j.from, 1 - blend);
    }
    this.lips.update(this.state === "speaking" ? amplitude : 0, audioDt);
    if (this.oneShot && this.current?.paused) {
      this.explicitUntil = 0;
      this.oneShot = false;
      this.play(this.baseClip());
    }
    const gesture = this.idle.update(
      dt,
      this.state === "idle" &&
        !this.oneShot &&
        !this.sequence &&
        this.elapsed >= this.headUntil,
    );
    if (gesture) this.play(gesture, true);
    for (const check of this.frameWaiters) check();
  }
  restPose() {
    this.resetInteraction();
    for (const j of this.joints) {
      j.bone.quaternion.copy(j.rest);
      j.from.copy(j.rest);
      j.base.copy(j.rest);
    }
  }
  dispose() {
    if (this.disposed) return;
    this.resetInteraction();
    this.disposed = true;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}
