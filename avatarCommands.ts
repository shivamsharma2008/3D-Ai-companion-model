import { emotions } from "../config/elainaIdentity.ts";
export const gestureClips = {
  wave: "Wave_RightHand",
  wave_right: "wave",
  wave_left: "wave_left",
  wave_both: "wave_both",
  point: "point",
  point_left: "point_left",
  thumbs_up: "thumbs_up",
  open_hand: "open_hand",
  fist: "fist",
  stretch: "stretch",
  laugh: "laugh",
  talk_gesture: "talk_gesture",
  nod: "Nod_Yes",
  shake: "Shake_No",
  eyes: "Eye_Tracking",
  thinking: "Thinking_Tilt",
  lookAround: "Look_Around",
  talk: "Talking_Gesture",
  breathe: "Idle_Breathe",
} as const;
export type AvatarSnapshot = {
  clips: string[];
  head: boolean;
  state: string;
  emotion: string;
  currentAnimation: string;
  isSpeaking: boolean;
  isListening: boolean;
  controls: {
    eyes: string;
    face: string;
    mouth: string;
    body: string;
    head: string;
  };
};
export type AvatarCommand = {
  action: string;
  target: string;
  intensity: number;
  duration: number;
};
export const baseActions = [
  "setEmotion",
  "performGesture",
  "playAnimation",
  "stopAnimation",
  "returnToIdle",
  "resetAvatar",
  "getAvatarState",
  "stopSpeaking",
];
export function safeSnapshot(value: any): AvatarSnapshot {
  const allowed = [
    "idle",
    "wave",
    "bow",
    "cast",
    "walk",
    ...Object.values(gestureClips),
  ];
  return {
    clips: Array.isArray(value?.clips)
      ? value.clips
          .filter((x: unknown) => typeof x === "string" && allowed.includes(x))
          .slice(0, 32)
      : [],
    head: value?.head === true,
    state: [
      "idle",
      "thinking",
      "speaking",
      "listening",
      "performing_action",
    ].includes(value?.state)
      ? value.state
      : "idle",
    emotion: emotions.includes(value?.emotion) ? value.emotion : "neutral",
    currentAnimation: allowed.includes(value?.currentAnimation)
      ? value.currentAnimation
      : "idle",
    isSpeaking: value?.isSpeaking === true,
    isListening: value?.isListening === true,
    controls: {
      eyes:
        Array.isArray(value?.clips) && value.clips.includes("Eye_Tracking")
          ? "authored Eye_Tracking clip only"
          : "unavailable",
      face: "No registered smile or eyelid controls",
      mouth: "No registered mouth/jaw controls",
      body: "Discovered clips only; no arbitrary bone transforms or world translation",
      head:
        value?.head === true
          ? "Calibrated bounded head offsets"
          : "unavailable",
    },
  };
}
export function avatarTool(snapshot: AvatarSnapshot) {
  const gestures = Object.entries(gestureClips)
    .filter(([, c]) => snapshot.clips.includes(c))
    .map(([name]) => name);
  const actions = [
    ...baseActions.filter(
      (a) =>
        (a !== "performGesture" || gestures.length > 0) &&
        (a !== "playAnimation" || snapshot.clips.length > 0),
    ),
    ...(snapshot.head ? ["moveHead"] : []),
  ];
  return {
    name: "controlAvatar",
    description:
      "Plan at most four supported local avatar commands. Execution occurs later; never claim completion yet. No blink/smile/jaw controls. Reply is spoken by the existing pipeline. Targets: emotion name for setEmotion; " +
      gestures.join(",") +
      " for performGesture; a discovered clip for playAnimation; left/right/up/down/tilt/center for moveHead; empty for other actions. Use 3 seconds for waves, walks and stretching, 2 seconds for pointing, thinking, laughs and nods. For repetitions repeat the command up to twice. Pair a head turn with an arm gesture when helpful. Never loop indefinitely. Consecutive body and emotion commands may blend; conflicting commands run sequentially. Stop/reset overrides the entire movement plan.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        reply: { type: "string" },
        emotion: { type: "string", enum: [...emotions] },
        voice_style: {
          type: "string",
          enum: ["calm", "cheerful", "gentle", "thoughtful", "amused"],
        },
        intensity: { type: "number" },
        action: { type: "string", enum: ["idle"] },
        commands: {
          type: "array",
          maxItems: 4,
          items: {
            anyOf: actions.map((action) => ({
              type: "object",
              additionalProperties: false,
              properties: {
                action: { type: "string", enum: [action] },
                target: {
                  type: "string",
                  enum:
                    action === "setEmotion"
                      ? [...emotions]
                      : action === "performGesture"
                        ? gestures
                        : action === "playAnimation"
                          ? snapshot.clips
                          : action === "moveHead"
                            ? ["left", "right", "up", "down", "tilt", "center"]
                            : [""],
                },
                intensity: { type: "number" },
                duration: { type: "number" },
              },
              required: ["action", "target", "intensity", "duration"],
            })),
          },
        },
      },
      required: [
        "reply",
        "emotion",
        "voice_style",
        "intensity",
        "action",
        "commands",
      ],
    },
  };
}
export function validateCommand(
  raw: any,
  snapshot: AvatarSnapshot,
): AvatarCommand {
  if (
    !raw ||
    typeof raw !== "object" ||
    Object.keys(raw).some(
      (k) => !["action", "target", "intensity", "duration"].includes(k),
    )
  )
    throw new Error("Invalid avatar command");
  if (
    ![...baseActions, ...(snapshot.head ? ["moveHead"] : [])].includes(
      raw.action,
    )
  )
    throw new Error("Unsupported avatar function");
  if (
    typeof raw.target !== "string" ||
    !Number.isFinite(raw.intensity) ||
    !Number.isFinite(raw.duration)
  )
    throw new Error("Invalid avatar parameters");
  if (raw.action === "setEmotion" && !emotions.includes(raw.target))
    throw new Error("Unsupported emotion");
  if (
    raw.action === "performGesture" &&
    (!Object.hasOwn(gestureClips, raw.target) ||
      !snapshot.clips.includes(
        gestureClips[raw.target as keyof typeof gestureClips],
      ))
  )
    throw new Error("Unsupported gesture");
  if (raw.action === "playAnimation" && !snapshot.clips.includes(raw.target))
    throw new Error("Unsupported animation");
  if (
    raw.action === "moveHead" &&
    !["left", "right", "up", "down", "tilt", "center"].includes(raw.target)
  )
    throw new Error("Unsupported head direction");
  if (
    !["setEmotion", "performGesture", "playAnimation", "moveHead"].includes(
      raw.action,
    ) &&
    raw.target !== ""
  )
    throw new Error("Unexpected target");
  return {
    action: raw.action,
    target: raw.target,
    intensity: Math.max(0, Math.min(0.7, raw.intensity)),
    duration: Math.max(0.25, Math.min(3, raw.duration)),
  };
}

// Groq strict JSON rejects nested unions with both action and target discriminants.
// Use bounded enums for the wire schema, then validate each action/target pair locally.
export function avatarResponseSchema(snapshot: AvatarSnapshot) {
  const schema = avatarTool(snapshot).parameters;
  const variants = schema.properties.commands.items.anyOf;
  return {
    ...schema,
    properties: {
      ...schema.properties,
      commands: {
        type: "array",
        maxItems: 4,
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            action: {
              type: "string",
              enum: variants.flatMap((v) => v.properties.action.enum),
            },
            target: {
              type: "string",
              enum: [
                ...new Set(variants.flatMap((v) => v.properties.target.enum)),
              ],
            },
            intensity: { type: "number" },
            duration: { type: "number" },
          },
          required: ["action", "target", "intensity", "duration"],
        },
      },
    },
  };
}
