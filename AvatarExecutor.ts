import {
  gestureClips,
  validateCommand,
  type AvatarCommand,
} from "../lib/avatarCommands";
import type { AnimationController } from "./AnimationController";
import type { Emotion } from "../config/elainaIdentity";
export type ExecutionResult = {
  action: string;
  target?: string;
  success: boolean;
  status: "completed" | "failed" | "cancelled";
  error?: string;
  state?: ReturnType<AnimationController["snapshot"]>;
};
const body = (c: AvatarCommand) =>
  ["performGesture", "playAnimation"].includes(c.action);
const timed = (c: AvatarCommand) =>
  body(c) || ["moveHead", "setEmotion"].includes(c.action);
const acceptsHead = (c: AvatarCommand) =>
  body(c) &&
  ![
    "nod",
    "shake",
    "thinking",
    "lookAround",
    "Nod_Yes",
    "Shake_No",
    "Thinking_Tilt",
    "Look_Around",
    "reference",
    "cast",
  ].includes(c.target);
const compatible = (a: AvatarCommand, b: AvatarCommand) =>
  (body(a) && b.action === "setEmotion") ||
  (body(b) && a.action === "setEmotion") ||
  (acceptsHead(a) && b.action === "moveHead") ||
  (acceptsHead(b) && a.action === "moveHead");
export class AvatarExecutor {
  private abort?: AbortController;
  constructor(
    private controller: AnimationController,
    private stopSpeech: () => void,
  ) {}
  cancel() {
    this.abort?.abort();
    this.abort = undefined;
    this.controller.resetInteraction();
  }
  async run(raw: unknown[]): Promise<ExecutionResult[]> {
    if (!Array.isArray(raw) || raw.length > 4)
      return [
        {
          action: "sequence",
          success: false,
          status: "failed",
          error: "At most four commands are allowed",
        },
      ];
    if (
      raw.length === 1 &&
      (raw[0] as AvatarCommand)?.action === "getAvatarState"
    ) {
      try {
        validateCommand(raw[0], this.controller.snapshot());
        return [
          {
            action: "getAvatarState",
            success: true,
            status: "completed",
            state: this.controller.snapshot(),
          },
        ];
      } catch {
        return [
          {
            action: "getAvatarState",
            success: false,
            status: "failed",
            error: "Invalid avatar command",
          },
        ];
      }
    }
    if (raw.some((c) => (c as AvatarCommand)?.action === "stopAnimation")) {
      this.abort?.abort();
      this.abort = undefined;
    } else {
      this.abort?.abort();
      this.abort = undefined;
      const state = this.controller.state;
      this.controller.resetInteraction();
      this.controller.setState(state);
    }
    const abort = new AbortController();
    this.abort = abort;
    const results: ExecutionResult[] = [],
      commands: AvatarCommand[] = [];
    for (const item of raw) {
      try {
        const command = validateCommand(item, this.controller.snapshot());
        if (
          commands.filter(
            (c) => c.action === command.action && c.target === command.target,
          ).length >= 2
        )
          throw Error("Repeat limit");
        commands.push(command);
      } catch {
        results.push({
          action: "unsupported",
          success: false,
          status: "failed",
          error: "Invalid or unsupported avatar command",
        });
      }
    }
    // Stop/reset overrides contradictory movements in the same plan.
    const override = commands.find((c) =>
      ["resetAvatar", "returnToIdle", "stopAnimation"].includes(c.action),
    );
    const queue = override
      ? commands.filter((c) => c === override || c.action === "stopSpeaking")
      : commands;
    if (override)
      for (const c of commands)
        if (!queue.includes(c))
          results.push({
            action: c.action,
            target: c.target,
            success: false,
            status: "cancelled",
            error: "Superseded by stop/reset",
          });
    this.controller.beginSequence();
    try {
      for (let i = 0; i < queue.length; i++) {
        if (abort.signal.aborted) break;
        const batch = [queue[i]];
        if (queue[i + 1] && compatible(queue[i], queue[i + 1]))
          batch.push(queue[++i]);
        try {
          for (const c of batch) this.apply(c);
          // Evaluated animation frames determine completion; a watchdog bounds hidden/frozen scenes.
          await Promise.all(
            batch
              .filter(timed)
              .map((c) =>
                this.controller.waitForMotion(c.duration, abort.signal),
              ),
          );
          if (abort.signal.aborted) throw new Error("Cancelled");
          for (const c of batch)
            results.push({
              action: c.action,
              target: c.target,
              success: true,
              status: "completed",
              state: this.controller.snapshot(),
            });
        } catch {
          for (const c of batch)
            results.push({
              action: c.action,
              target: c.target,
              success: false,
              status: abort.signal.aborted ? "cancelled" : "failed",
              error: abort.signal.aborted
                ? "Cancelled"
                : "Avatar frames did not complete the action",
            });
          break;
        }
      }
    } finally {
      if (this.abort === abort) {
        this.controller.endSequence();
        this.abort = undefined;
      }
    }
    return results;
  }
  private apply(c: AvatarCommand) {
    const a = this.controller;
    if (body(c)) {
      const clip =
        c.action === "performGesture"
          ? gestureClips[c.target as keyof typeof gestureClips]
          : c.target;
      a.playExplicit(clip, c.duration, c.intensity);
      if (a.current?.getClip().name !== clip)
        throw new Error("Animation did not start");
    } else if (c.action === "moveHead")
      a.moveHead(c.target, c.intensity, c.duration);
    else if (c.action === "setEmotion")
      a.applyEmotion(
        {
          emotion: c.target as Emotion,
          intensity: c.intensity,
          voice_style: "calm",
          animation: "idle",
        },
        c.duration,
      );
    else if (c.action === "stopAnimation") a.stopAnimation();
    else if (c.action === "stopSpeaking") this.stopSpeech();
    else if (c.action !== "getAvatarState") a.resetInteraction();
  }
}
