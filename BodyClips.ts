import * as T from "three";

// Bake sparse, model-space offsets once. Nothing here mutates the bind pose.
const V = T.Vector3,
  Q = T.Quaternion;
const turn = (x = 0, y = 0, z = 0) =>
  new Q().setFromEuler(new T.Euler(x, y, z));
const ease = (x: number) => T.MathUtils.smootherstep(x, 0, 1);
const cycle = Math.PI * 2;
export function bodyClips(root: T.Object3D, original: T.AnimationClip[]) {
  root.updateMatrixWorld(true);
  const bones = new Map<string, T.Object3D>();
  root.traverse((o) => {
    if ((o as T.Bone).isBone) bones.set(o.name.replace(/_0\d+$/, ""), o);
  });
  const get = (key: string) => bones.get(key)!;
  const frames = new Map(
    [...bones].map(([key, bone]) => [key, bone.getWorldQuaternion(new Q())]),
  );
  const point = (key: string) => get(key).getWorldPosition(new V());
  const dir = (a: string, b: string) => point(b).sub(point(a)).normalize();
  const tracks = new Map<string, number[]>();
  function offset(key: string, q: T.Quaternion) {
    const b = get(key),
      frame = frames.get(key)!;
    const values = tracks.get(key) ?? [];
    b.quaternion
      .clone()
      .multiply(frame.clone().invert())
      .multiply(q)
      .multiply(frame)
      .normalize()
      .toArray(values, values.length);
    tracks.set(key, values);
  }
  function bake(name: string, duration: number, pose: (phase: number) => void) {
    tracks.clear();
    const count = Math.ceil(duration * 24),
      times: number[] = [];
    for (let i = 0; i <= count; i++) {
      times.push((duration * i) / count);
      pose(i / count);
    }
    return new T.AnimationClip(
      name,
      duration,
      [...tracks].map(
        ([key, data]) =>
          new T.QuaternionKeyframeTrack(
            get(key).name + ".quaternion",
            times,
            data,
          ),
      ),
    );
  }
  const made: T.AnimationClip[] = [];
  // Keep the original cast and reference upper body, but remove root/leg drift.
  const stable = original.map((clip) =>
    ["reference", "cast"].includes(clip.name)
      ? new T.AnimationClip(
          clip.name,
          clip.duration,
          clip.tracks.filter(
            (t) => !/^(Hips|Upper_Leg|Lower_Leg|Foot)_/.test(t.name),
          ),
        )
      : clip,
  );
  // The index-to-little knuckle line is the hinge across each palm. The right
  // hand is already wrapped around the wand. Preserve the grip and thumb.
  for (const side of ["R", "L"]) {
    const sign = side === "R" ? -1 : 1;
    const upper = "Upper_Arm_" + side,
      lower = "Lower_Arm_" + side,
      wrist = "Wrist_" + side;
    const across = dir(
      "Little_" + side + "_1",
      "Index_" + side + "_1",
    ).multiplyScalar(-sign);
    const arm = dir(upper, lower),
      forearm = dir(lower, wrist);
    function hand(p: number, kind: string) {
      for (const digit of ["Little", "Ring", "Middle", "Index", "Thumb"]) {
        const thumb = digit === "Thumb",
          extended = kind === "point" && digit === "Index";
        const closed =
          kind === "fist" || kind === "thumbs_up" || kind === "point";
        const angles =
          side === "R"
            ? extended
              ? [-0.42, -0.32, -0.21]
              : [0, -0.04, -0.04]
            : thumb
              ? kind === "thumbs_up"
                ? [-0.44, -0.15, 0]
                : [0.16, 0.13, 0.12]
              : closed && !extended
                ? [1.06, 1.32, 0.82]
                : extended
                  ? [0.08, -0.05, -0.04]
                  : [0.12, 0.13, 0.07];
        for (let j = 0; j < 3; j++) {
          const key = digit + "_" + side + "_" + (j + 1);
          const axis = thumb
            ? dir(wrist, "Middle_" + side + "_1")
                .cross(across)
                .normalize()
            : across;
          offset(key, new Q().setFromAxisAngle(axis, angles[j] * p));
        }
      }
    }
    function pose(u: number, kind: string) {
      const p = ease(u / 0.32) * ease((1 - u) / 0.32),
        swing =
          Math.sin((u - 0.26) * cycle * 4) *
          ease((u - 0.2) / 0.15) *
          ease((0.82 - u) / 0.16);
      const wave = kind.startsWith("wave"),
        pointing = kind === "point",
        stretch = kind === "stretch";
      const shoulder = turn(-0.03 * p, 0, sign * (stretch ? -0.45 : 0.085) * p);
      offset("Shoulder_" + side, shoulder);
      const top = new V(
        sign * (pointing ? 1 : 0.91),
        stretch ? -0.45 : pointing ? -0.15 : wave ? -0.89 : -0.68,
        wave || stretch ? 0.76 : 0.38,
      ).normalize();
      const end = new V(
        sign *
          (pointing ? 1 : stretch ? 0.64 : wave ? 0.49 + 0.19 * swing : -0.23),
        pointing
          ? 0.12
          : stretch
            ? 0.86
            : wave
              ? 0.68
              : kind === "thumbs_up"
                ? 0.32
                : 0.65,
        pointing ? 0.41 : wave ? 0.63 : 0.8,
      ).normalize();
      const aim = new Q().setFromUnitVectors(arm, top);
      const bend = new Q()
        .setFromUnitVectors(forearm.clone().applyQuaternion(aim), end)
        .multiply(aim);
      // Distribute roll into the forearm, keeping wrist deviation small.
      const twist =
        side === "L"
          ? kind === "thumbs_up"
            ? -1.25
            : pointing
              ? -0.4
              : -0.6
          : pointing
            ? -0.94
            : 1.21;
      bend.premultiply(new Q().setFromAxisAngle(end, twist));
      offset(
        upper,
        new Q().slerp(aim, p).premultiply(shoulder.clone().invert()),
      );
      offset(lower, new Q().slerp(aim.clone().invert().multiply(bend), p));
      // Lead the lift with the wand tip so it travels outside the face.
      const lead = side === "R" && wave ? Math.sin(Math.PI * p) : 0;
      offset(
        wrist,
        turn(
          (wave ? -0.34 : -0.12) * p,
          -0.43 * lead,
          sign * (wave ? 0.18 * swing : 0.06 * p),
        ),
      );
      hand(p, kind);
    }
    made.push(
      bake(side === "R" ? "wave" : "wave_left", 3, (u) => {
        pose(u, "wave");
        offset(
          "Neck",
          turn(
            0.025 * Math.sin(cycle * u),
            0,
            -sign * 0.07 * Math.sin(Math.PI * u) ** 2,
          ),
        );
      }),
    );
    made.push(
      bake(side === "R" ? "point_left" : "point", 2.25, (u) =>
        pose(u, "point"),
      ),
    );
    if (side === "L")
      for (const name of ["fist", "thumbs_up", "open_hand"])
        made.push(bake(name, 2.3, (u) => pose(u, name)));
    for (const name of ["wave_both", "stretch"]) {
      const part = bake(name, 3, (u) => pose(u, name)),
        other = made.find((x) => x.name === name);
      if (other) other.tracks.push(...part.tracks);
      else made.push(part);
    }
  }
  // In-place steps. Only the swing leg flexes. The support chain stays fixed.
  made.push(
    bake("walk", 2.8, (u) => {
      const t = 2 * u * cycle,
        shift = Math.sin(t);
      offset("Hips", turn(0, 0.018 * shift));
      for (const side of ["R", "L"]) {
        const sign = side === "R" ? -1 : 1,
          s = shift * sign,
          lift = Math.max(0, s) ** 2;
        const thigh = -0.39 * lift,
          shin = 0.72 * lift;
        offset(
          "Upper_Leg_" + side,
          turn(0, -0.018 * shift).multiply(turn(thigh)),
        );
        offset("Lower_Leg_" + side, turn(shin));
        offset(
          "Foot_" + side,
          turn(-thigh - shin + 0.09 * lift * Math.cos(t) * sign),
        );
        offset("Upper_Arm_" + side, turn(0.19 * s));
        offset("Lower_Arm_" + side, turn(-0.09 * s * s));
      }
      offset(
        "Spine",
        turn(0.025 * shift * shift, 0.054 * shift, 0.055 * shift),
      );
      offset("Chest", turn(0, -0.022 * shift, -0.04 * shift));
      offset("Root_Coat", turn(0.03 * shift * shift, 0, 0.045 * shift));
    }),
  );
  made.push(
    bake("bow", 2.8, (u) => {
      const p = ease(u / 0.43) * ease((1 - u) / 0.43);
      offset("Spine", turn(0.23 * p));
      offset("Chest", turn(0.12 * p));
      offset("Neck", turn(0.085 * p));
      for (const s of ["L", "R"])
        offset(
          "Upper_Arm_" + s,
          turn(-0.28 * p, 0, (s === "R" ? 1 : -1) * 0.1 * p),
        );
    }),
  );
  made.push(
    bake("laugh", 2.4, (u) => {
      const p = Math.sin(Math.PI * u) ** 2,
        b = p * Math.sin(cycle * u * 4);
      offset("Chest", turn(0.055 * b));
      offset("Neck", turn(-0.12 * p + 0.04 * b));
      for (const s of ["L", "R"])
        offset(
          "Shoulder_" + s,
          turn(0, 0, (s === "R" ? -1 : 1) * (0.05 * p + 0.06 * b)),
        );
    }),
  );
  made.push(
    bake("Talking_Gesture", 3.6, (u) => {
      const t = cycle * u,
        p = Math.sin(t / 2) ** 2;
      offset("Chest", turn(0.018 * p, 0.034 * Math.sin(t), 0));
      offset("Upper_Arm_L", turn(-0.21 * p, 0, 0.12 * p));
      offset(
        "Lower_Arm_L",
        turn(-0.51 * p + 0.07 * Math.sin(2 * t), 0, 0.08 * p),
      );
      offset("Wrist_L", turn(0.1 * Math.sin(t), -0.13 * p, 0));
      offset("Shoulder_R", turn(0, 0, -0.044 * p));
    }),
  );
  made.push(
    bake("idle", 6, (u) => {
      const t = cycle * u;
      offset("Spine", turn(0, 0.016 * Math.sin(t), 0.019 * Math.sin(t)));
      offset("Chest", turn(0, 0, -0.014 * Math.sin(t)));
      offset("Wrist_L", turn(0.026 * Math.sin(t), 0, 0.019 * Math.sin(2 * t)));
      offset("Shoulder_L", turn(0.02 * Math.sin(t), 0, 0.016 * Math.sin(t)));
    }),
  );
  for (const [name, target] of [
    ["Wave_RightHand", "wave"],
    ["talk_gesture", "Talking_Gesture"],
  ]) {
    const source = made.find((c) => c.name === target)!;
    made.push(new T.AnimationClip(name, source.duration, source.tracks));
  }
  return [
    ...stable.filter((c) => !made.some((m) => m.name === c.name)),
    ...made,
  ];
}
