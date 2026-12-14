import type { AvatarCommand } from "./avatarCommands";

export const previews: Record<string, string> = {
  idle: "Idle",
  wave: "Right-hand wave",
  wave_left: "Left-hand wave",
  wave_both: "Two-hand greeting",
  Nod_Yes: "Nod",
  Shake_No: "Shake head",
  walk: "Walk in place",
  bow: "Bow",
  point: "Point right",
  point_left: "Point left",
  thumbs_up: "Thumbs-up",
  open_hand: "Open hand",
  fist: "Gentle fist",
  stretch: "Stretch",
  laugh: "Laugh",
  Thinking_Tilt: "Think",
  Talking_Gesture: "Talk",
  Look_Around: "Look around",
  Eye_Tracking: "Eye tracking",
  Idle_Breathe: "Breathe",
  cast: "Cast",
  reference: "Reference",
};
const patterns: [RegExp, string][] = [
  [
    /^wave(?: your hand| your right hand| with your right hand| at me)?$/,
    "wave",
  ],
  [/^wave (?:with )?(?:your )?left hand$/, "wave_left"],
  [/^(?:wave (?:with )?both hands|greet me with both hands)$/, "wave_both"],
  [/^nod(?: your head)?$/, "Nod_Yes"],
  [/^shake (?:your )?head$/, "Shake_No"],
  [/^(?:give me a |show me a )?thumbs[ -]?up$/, "thumbs_up"],
  [/^(?:show me your thinking pose|think|thinking pose)$/, "Thinking_Tilt"],
  [/^point (?:to )?(?:the )?left$/, "point_left"],
  [/^point(?: (?:to )?(?:the )?right)?$/, "point"],
  [/^(?:make a |show me a )?(?:gentle )?fist$/, "fist"],
  [/^show (?:me )?(?:your |an )?open hand$/, "open_hand"],
  [/^walk(?: in place)?$/, "walk"],
  [/^stretch(?: your arms)?$/, "stretch"],
  [/^bow$/, "bow"],
  [/^laugh$/, "laugh"],
  [/^(?:talking gesture|talk gesture)$/, "Talking_Gesture"],
];
export function localMovement(text: string): AvatarCommand | null {
  const s = text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^elaina[ ,!]+/, "")
    .replace(/^(?:(?:can|could|would) you )?(?:please )?/, "")
    .replace(/[?!.]+$/, "")
    .replace(/,? please$/, "");
  const command = (action: string, target = "", duration = 1) => ({
    action,
    target,
    duration,
    intensity: 0.7,
  });
  if (/^stop (?:moving|the animation)$/.test(s))
    return command("stopAnimation");
  if (
    /^(?:return to your normal position|reset(?: your)? posture|return to idle|stand normally)$/.test(
      s,
    )
  )
    return command("resetAvatar");
  const head = /^look (left|right|up|down|at me)$/.exec(s);
  if (head || /^tilt your head$/.test(s))
    return command(
      "moveHead",
      head?.[1] === "at me" ? "center" : (head?.[1] ?? "tilt"),
      1.6,
    );
  const clip = patterns.find(([pattern]) => pattern.test(s))?.[1];
  return clip
    ? command(
        "playAnimation",
        clip,
        /wave|stretch|Gesture|bow|Thinking/.test(clip)
          ? 3
          : clip === "walk"
            ? 2.8
            : 2.2,
      )
    : null;
}
