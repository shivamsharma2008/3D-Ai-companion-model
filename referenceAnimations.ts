import * as THREE from 'three';

export type AnimationId = 'reference' | 'idle' | 'walk' | 'wave' | 'cast' | 'bow';

export interface AnimationMeta {
  id: AnimationId;
  label: string;
  shortLabel: string;
  duration: number;
  loop: boolean;
  keyframeTimes: number[];
  description: string;
}

export interface SpringState {
  value: number;
  velocity: number;
}

/**
 * Frame-rate independent second-order damped spring physics helper.
 * Clamps large dt spikes so secondary motion (hair, hat pendant, skirt) never explodes.
 */
export function stepSpring(
  state: SpringState,
  target: number,
  stiffness: number,
  damping: number,
  dt: number
): number {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  const subSteps = 2;
  const h = clampedDt / subSteps;
  for (let i = 0; i < subSteps; i++) {
    const force = -stiffness * (state.value - target);
    const damp = -damping * state.velocity;
    state.velocity += (force + damp) * h;
    state.value += state.velocity * h;
  }
  return state.value;
}

/**
 * Clamp and wrap timeline scrubbing time cleanly within [0, duration].
 */
export function normalizeClipTime(time: number, duration: number, loop: boolean): number {
  if (duration <= 0) return 0;
  if (loop) {
    const wrapped = time % duration;
    return wrapped < 0 ? wrapped + duration : wrapped;
  }
  return Math.min(Math.max(time, 0), duration);
}

/**
 * Converts a sequence of Euler angles [rx, ry, rz] (radians) into a smooth
 * QuaternionKeyframeTrack using cubic-eased SLERP oversampling between keyframes
 * and shortest-path hemisphere continuity (dot >= 0).
 * Uses THREE.InterpolateLinear (native Three.js SLERP).
 */
export function buildQuaternionTrack(
  jointPath: string,
  times: number[],
  eulers: Array<[number, number, number]>,
  subdivisionsPerSegment = 4
): THREE.QuaternionKeyframeTrack {
  if (times.length !== eulers.length) {
    throw new Error(`Keyframe length mismatch on ${jointPath}: ${times.length} vs ${eulers.length}`);
  }

  const controlQuats: THREE.Quaternion[] = [];
  const euler = new THREE.Euler(0, 0, 0, 'XYZ');
  for (let i = 0; i < eulers.length; i++) {
    const [x, y, z] = eulers[i];
    euler.set(x, y, z, 'XYZ');
    const q = new THREE.Quaternion().setFromEuler(euler).normalize();
    if (i > 0 && controlQuats[i - 1].dot(q) < 0) {
      q.set(-q.x, -q.y, -q.z, -q.w);
    }
    controlQuats.push(q);
  }

  const outTimes: number[] = [];
  const outValues: number[] = [];
  const interp = new THREE.Quaternion();
  const prevOut = new THREE.Quaternion();
  const steps = Math.max(1, subdivisionsPerSegment);

  for (let i = 0; i < times.length - 1; i++) {
    const t0 = times[i];
    const t1 = times[i + 1];
    const q0 = controlQuats[i];
    const q1 = controlQuats[i + 1];

    const segSteps = i === times.length - 2 ? steps : steps - 1;
    for (let s = 0; s <= segSteps; s++) {
      const u = s / steps;
      const eased = u * u * u * (u * (u * 6 - 15) + 10);
      interp.copy(q0).slerp(q1, eased).normalize();
      if (outTimes.length > 0 && prevOut.dot(interp) < 0) {
        interp.set(-interp.x, -interp.y, -interp.z, -interp.w);
      }
      outTimes.push(THREE.MathUtils.lerp(t0, t1, u));
      outValues.push(interp.x, interp.y, interp.z, interp.w);
      prevOut.copy(interp);
    }
  }

  const track = new THREE.QuaternionKeyframeTrack(`${jointPath}.quaternion`, outTimes, outValues);
  track.setInterpolation(THREE.InterpolateLinear);
  return track;
}

export function buildVectorTrack(
  jointPath: string,
  times: number[],
  vectors: Array<[number, number, number]>,
  interpolation: THREE.InterpolationModes = THREE.InterpolateSmooth
): THREE.VectorKeyframeTrack {
  if (times.length !== vectors.length) {
    throw new Error(`Vector keyframe mismatch on ${jointPath}: ${times.length} vs ${vectors.length}`);
  }
  const values: number[] = [];
  for (const [x, y, z] of vectors) {
    values.push(x, y, z);
  }
  const track = new THREE.VectorKeyframeTrack(`${jointPath}.position`, times, values);
  track.setInterpolation(interpolation);
  return track;
}

type PoseMap = Record<string, [number, number, number]>;

const ZERO_EULER: [number, number, number] = [0, 0, 0];

const ANIMATED_JOINTS = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'hatPivot',
  'shoulderL',
  'elbowL',
  'wristL',
  'shoulderR',
  'elbowR',
  'wristR',
  'hipL',
  'kneeL',
  'ankleL',
  'hipR',
  'kneeR',
  'ankleR',
  'skirtPivot',
] as const;

interface ClipKeyframeSpec {
  time: number;
  hipsPos: [number, number, number];
  rotations: PoseMap;
}

const MIRROR_Z_JOINTS = new Set([
  'shoulderL',
  'elbowL',
  'wristL',
  'shoulderR',
  'elbowR',
  'wristR',
  'hipL',
  'hipR',
]);

function compileClip(
  name: AnimationId,
  keyframes: ClipKeyframeSpec[]
): THREE.AnimationClip {
  const times = keyframes.map((k) => k.time);
  const duration = times[times.length - 1];
  const tracks: THREE.KeyframeTrack[] = [];

  tracks.push(
    buildVectorTrack(
      'hips',
      times,
      keyframes.map((k) => k.hipsPos),
      THREE.InterpolateSmooth
    )
  );

  for (const joint of ANIMATED_JOINTS) {
    const flipZ = MIRROR_Z_JOINTS.has(joint) ? -1 : 1;
    const eulers = keyframes.map((k): [number, number, number] => {
      const [rx, ry, rz] = k.rotations[joint] ?? ZERO_EULER;
      return [rx, ry, rz * flipZ];
    });
    tracks.push(buildQuaternionTrack(joint, times, eulers));
  }

  return new THREE.AnimationClip(name, duration, tracks);
}

const BASE_HIPS_Y = 0.84;

export const ANIMATION_METAS: AnimationMeta[] = [
  {
    id: 'reference',
    label: 'Reference Pose',
    shortLabel: 'Reference',
    duration: 3.2,
    loop: true,
    keyframeTimes: [0, 0.8, 1.6, 2.4, 3.2],
    description: 'Signature poised stance from the preview video with gentle breathing and weight shift.',
  },
  {
    id: 'idle',
    label: 'Living Idle',
    shortLabel: 'Idle',
    duration: 4.0,
    loop: true,
    keyframeTimes: [0, 1.0, 2.0, 3.0, 4.0],
    description: 'Natural breathing cadence, relaxed hand poise, and soft curiosity glances.',
  },
  {
    id: 'walk',
    label: 'Stroll Cycle',
    shortLabel: 'Walk',
    duration: 1.4,
    loop: true,
    keyframeTimes: [0, 0.35, 0.7, 1.05, 1.4],
    description: 'Smooth four-beat walking gait with counter-rotating shoulders, knee flexion, and hat bob.',
  },
  {
    id: 'wave',
    label: 'Friendly Wave',
    shortLabel: 'Wave',
    duration: 2.8,
    loop: true,
    keyframeTimes: [0, 0.55, 1.0, 1.45, 1.9, 2.35, 2.8],
    description: 'Warm greeting shifting weight onto the left hip with an expressive right-hand wave.',
  },
  {
    id: 'cast',
    label: 'Arcane Cast',
    shortLabel: 'Cast',
    duration: 3.2,
    loop: true,
    keyframeTimes: [0, 0.65, 1.35, 2.05, 2.65, 3.2],
    description: 'Witch spell-weaving gesture drawing energy inward before sweeping an arcane arc.',
  },
  {
    id: 'bow',
    label: 'Witch Curtsey',
    shortLabel: 'Curtsey',
    duration: 3.0,
    loop: true,
    keyframeTimes: [0, 0.75, 1.5, 2.25, 3.0],
    description: 'Graceful asymmetric curtsey dipping both knees while flaring hands beside the pleated skirt.',
  },
];

export function createElainaAnimationClips(): Record<AnimationId, THREE.AnimationClip> {
  // 1. REFERENCE POSE
  const reference = compileClip('reference', [
    {
      time: 0,
      hipsPos: [0, BASE_HIPS_Y, 0],
      rotations: {
        hips: [0.02, 0.06, -0.02],
        spine: [-0.02, -0.03, 0.01],
        chest: [0.03, -0.04, 0.01],
        head: [0.04, 0.04, -0.03],
        hatPivot: [-0.08, 0.02, 0.04],
        shoulderR: [-0.46, 0.14, 0.36],
        elbowR: [-0.42, 0.06, -0.1],
        wristR: [0.16, -0.08, -0.14],
        shoulderL: [0.18, -0.1, -0.34],
        elbowL: [-0.22, 0, 0.08],
        wristL: [-0.08, 0.05, 0.12],
        hipL: [-0.04, 0.04, -0.03],
        kneeL: [0.06, 0, 0],
        ankleL: [-0.02, 0, 0.02],
        hipR: [0.05, -0.06, 0.03],
        kneeR: [0.04, 0, 0],
        ankleR: [-0.04, 0, -0.02],
        skirtPivot: [0.02, 0, -0.02],
      },
    },
    {
      time: 0.8,
      hipsPos: [0.008, BASE_HIPS_Y + 0.01, 0],
      rotations: {
        hips: [0.01, 0.09, -0.01],
        spine: [-0.04, -0.04, 0.02],
        chest: [-0.01, -0.05, 0.02],
        head: [0.01, 0.08, -0.01],
        hatPivot: [-0.06, 0.03, 0.05],
        shoulderR: [-0.52, 0.18, 0.42],
        elbowR: [-0.48, 0.08, -0.12],
        wristR: [0.22, -0.1, -0.1],
        shoulderL: [0.22, -0.12, -0.38],
        elbowL: [-0.26, 0, 0.1],
        wristL: [-0.1, 0.08, 0.15],
        hipL: [-0.03, 0.04, -0.02],
        kneeL: [0.04, 0, 0],
        ankleL: [-0.01, 0, 0.02],
        hipR: [0.04, -0.06, 0.02],
        kneeR: [0.03, 0, 0],
        ankleR: [-0.03, 0, -0.02],
        skirtPivot: [0.01, 0.02, -0.01],
      },
    },
    {
      time: 1.6,
      hipsPos: [0, BASE_HIPS_Y - 0.004, 0],
      rotations: {
        hips: [0.025, 0.04, -0.03],
        spine: [-0.01, -0.02, 0.01],
        chest: [0.04, -0.02, 0.0],
        head: [0.05, 0.01, -0.04],
        hatPivot: [-0.09, 0.01, 0.03],
        shoulderR: [-0.44, 0.11, 0.34],
        elbowR: [-0.38, 0.05, -0.08],
        wristR: [0.14, -0.05, -0.15],
        shoulderL: [0.16, -0.08, -0.32],
        elbowL: [-0.2, 0, 0.06],
        wristL: [-0.06, 0.04, 0.1],
        hipL: [-0.05, 0.04, -0.03],
        kneeL: [0.08, 0, 0],
        ankleL: [-0.03, 0, 0.02],
        hipR: [0.06, -0.06, 0.03],
        kneeR: [0.05, 0, 0],
        ankleR: [-0.05, 0, -0.02],
        skirtPivot: [0.03, -0.01, -0.02],
      },
    },
    {
      time: 2.4,
      hipsPos: [-0.006, BASE_HIPS_Y + 0.008, 0],
      rotations: {
        hips: [0.015, 0.07, -0.015],
        spine: [-0.03, -0.03, 0.015],
        chest: [0.01, -0.04, 0.015],
        head: [0.02, -0.03, -0.02],
        hatPivot: [-0.07, 0.02, 0.045],
        shoulderR: [-0.49, 0.15, 0.38],
        elbowR: [-0.45, 0.07, -0.11],
        wristR: [0.18, -0.09, -0.12],
        shoulderL: [0.2, -0.11, -0.36],
        elbowL: [-0.24, 0, 0.09],
        wristL: [-0.09, 0.06, 0.13],
        hipL: [-0.04, 0.04, -0.025],
        kneeL: [0.05, 0, 0],
        ankleL: [-0.02, 0, 0.02],
        hipR: [0.05, -0.06, 0.025],
        kneeR: [0.04, 0, 0],
        ankleR: [-0.04, 0, -0.02],
        skirtPivot: [0.015, 0.01, -0.015],
      },
    },
    {
      time: 3.2,
      hipsPos: [0, BASE_HIPS_Y, 0],
      rotations: {
        hips: [0.02, 0.06, -0.02],
        spine: [-0.02, -0.03, 0.01],
        chest: [0.03, -0.04, 0.01],
        head: [0.04, 0.04, -0.03],
        hatPivot: [-0.08, 0.02, 0.04],
        shoulderR: [-0.46, 0.14, 0.36],
        elbowR: [-0.42, 0.06, -0.1],
        wristR: [0.16, -0.08, -0.14],
        shoulderL: [0.18, -0.1, -0.34],
        elbowL: [-0.22, 0, 0.08],
        wristL: [-0.08, 0.05, 0.12],
        hipL: [-0.04, 0.04, -0.03],
        kneeL: [0.06, 0, 0],
        ankleL: [-0.02, 0, 0.02],
        hipR: [0.05, -0.06, 0.03],
        kneeR: [0.04, 0, 0],
        ankleR: [-0.04, 0, -0.02],
        skirtPivot: [0.02, 0, -0.02],
      },
    },
  ]);

  // 2. LIVING IDLE
  const idle = compileClip('idle', [
    {
      time: 0,
      hipsPos: [0, BASE_HIPS_Y, 0],
      rotations: {
        hips: [0, 0, 0.015],
        spine: [0, 0, -0.01],
        chest: [0.02, 0, -0.01],
        head: [0.02, 0.06, 0.02],
        hatPivot: [-0.07, 0, 0.03],
        shoulderL: [0.06, 0, -0.22],
        elbowL: [-0.18, 0, 0.06],
        shoulderR: [0.04, 0, 0.22],
        elbowR: [-0.2, 0, -0.06],
        hipL: [-0.02, 0.04, -0.025],
        kneeL: [0.04, 0, 0],
        hipR: [0.02, -0.04, 0.015],
        kneeR: [0.03, 0, 0],
        skirtPivot: [0, 0, 0.01],
      },
    },
    {
      time: 1.0,
      hipsPos: [0.014, BASE_HIPS_Y + 0.012, 0],
      rotations: {
        hips: [-0.01, 0.05, 0.03],
        spine: [-0.02, -0.02, -0.02],
        chest: [-0.02, -0.03, -0.02],
        head: [-0.02, 0.16, 0.05],
        hatPivot: [-0.05, 0.02, 0.05],
        shoulderL: [0.02, -0.04, -0.27],
        elbowL: [-0.24, 0, 0.08],
        shoulderR: [-0.04, 0.05, 0.26],
        elbowR: [-0.28, 0, -0.08],
        hipL: [-0.01, 0.04, -0.035],
        kneeL: [0.02, 0, 0],
        hipR: [0.01, -0.05, 0.01],
        kneeR: [0.02, 0, 0],
        skirtPivot: [-0.01, 0.02, 0.025],
      },
    },
    {
      time: 2.0,
      hipsPos: [0, BASE_HIPS_Y - 0.005, 0],
      rotations: {
        hips: [0.01, -0.02, -0.01],
        spine: [0.01, 0.01, 0.01],
        chest: [0.03, 0.02, 0.01],
        head: [0.03, -0.04, -0.02],
        hatPivot: [-0.09, -0.01, 0.02],
        shoulderL: [0.08, 0.02, -0.2],
        elbowL: [-0.15, 0, 0.04],
        shoulderR: [0.06, -0.02, 0.2],
        elbowR: [-0.18, 0, -0.05],
        hipL: [-0.03, 0.03, -0.015],
        kneeL: [0.06, 0, 0],
        hipR: [0.03, -0.03, 0.025],
        kneeR: [0.05, 0, 0],
        skirtPivot: [0.01, -0.01, -0.01],
      },
    },
    {
      time: 3.0,
      hipsPos: [-0.014, BASE_HIPS_Y + 0.01, 0],
      rotations: {
        hips: [-0.01, -0.05, -0.025],
        spine: [-0.02, 0.03, 0.02],
        chest: [-0.02, 0.04, 0.02],
        head: [-0.01, -0.15, -0.05],
        hatPivot: [-0.05, -0.02, 0.01],
        shoulderL: [-0.02, 0.04, -0.25],
        elbowL: [-0.25, 0, 0.07],
        shoulderR: [0.02, -0.03, 0.27],
        elbowR: [-0.24, 0, -0.07],
        hipL: [-0.01, 0.03, -0.01],
        kneeL: [0.02, 0, 0],
        hipR: [0.01, -0.04, 0.035],
        kneeR: [0.02, 0, 0],
        skirtPivot: [-0.01, -0.02, -0.02],
      },
    },
    {
      time: 4.0,
      hipsPos: [0, BASE_HIPS_Y, 0],
      rotations: {
        hips: [0, 0, 0.015],
        spine: [0, 0, -0.01],
        chest: [0.02, 0, -0.01],
        head: [0.02, 0.06, 0.02],
        hatPivot: [-0.07, 0, 0.03],
        shoulderL: [0.06, 0, -0.22],
        elbowL: [-0.18, 0, 0.06],
        shoulderR: [0.04, 0, 0.22],
        elbowR: [-0.2, 0, -0.06],
        hipL: [-0.02, 0.04, -0.025],
        kneeL: [0.04, 0, 0],
        hipR: [0.02, -0.04, 0.015],
        kneeR: [0.03, 0, 0],
        skirtPivot: [0, 0, 0.01],
      },
    },
  ]);

  // 3. STROLL / WALK CYCLE
  const walk = compileClip('walk', [
    {
      time: 0,
      hipsPos: [0.012, BASE_HIPS_Y - 0.024, 0],
      rotations: {
        hips: [0.04, -0.1, 0.03],
        spine: [0.02, 0.08, -0.02],
        chest: [0.02, 0.1, -0.02],
        head: [-0.03, -0.08, 0.01],
        hatPivot: [-0.05, -0.04, 0.03],
        hipL: [-0.42, 0, -0.02],
        kneeL: [0.16, 0, 0],
        ankleL: [0.18, 0, 0],
        hipR: [0.34, 0, 0.02],
        kneeR: [0.22, 0, 0],
        ankleR: [-0.28, 0, 0],
        shoulderL: [0.36, 0, -0.18],
        elbowL: [-0.24, 0, 0.05],
        shoulderR: [-0.38, 0, 0.18],
        elbowR: [-0.36, 0, -0.05],
        skirtPivot: [0.08, -0.06, 0.04],
      },
    },
    {
      time: 0.35,
      hipsPos: [0.018, BASE_HIPS_Y + 0.018, 0],
      rotations: {
        hips: [0.02, 0.0, 0.04],
        spine: [0.01, 0.0, -0.03],
        chest: [0.0, 0.0, -0.02],
        head: [0.01, 0.0, 0.02],
        hatPivot: [-0.09, 0, 0.04],
        hipL: [-0.04, 0, -0.03],
        kneeL: [0.06, 0, 0],
        ankleL: [-0.02, 0, 0],
        hipR: [-0.14, 0, 0.01],
        kneeR: [0.76, 0, 0],
        ankleR: [-0.16, 0, 0],
        shoulderL: [0.02, 0, -0.22],
        elbowL: [-0.26, 0, 0.06],
        shoulderR: [-0.04, 0, 0.22],
        elbowR: [-0.26, 0, -0.06],
        skirtPivot: [-0.03, 0.02, 0.02],
      },
    },
    {
      time: 0.7,
      hipsPos: [-0.012, BASE_HIPS_Y - 0.024, 0],
      rotations: {
        hips: [0.04, 0.1, -0.03],
        spine: [0.02, -0.08, 0.02],
        chest: [0.02, -0.1, 0.02],
        head: [-0.03, 0.08, -0.01],
        hatPivot: [-0.05, 0.04, 0.02],
        hipL: [0.34, 0, -0.02],
        kneeL: [0.22, 0, 0],
        ankleL: [-0.28, 0, 0],
        hipR: [-0.42, 0, 0.02],
        kneeR: [0.16, 0, 0],
        ankleR: [0.18, 0, 0],
        shoulderL: [-0.38, 0, -0.18],
        elbowL: [-0.36, 0, 0.05],
        shoulderR: [0.36, 0, 0.18],
        elbowR: [-0.24, 0, -0.05],
        skirtPivot: [0.08, 0.06, -0.04],
      },
    },
    {
      time: 1.05,
      hipsPos: [-0.018, BASE_HIPS_Y + 0.018, 0],
      rotations: {
        hips: [0.02, 0.0, -0.04],
        spine: [0.01, 0.0, 0.03],
        chest: [0.0, 0.0, 0.02],
        head: [0.01, 0.0, -0.02],
        hatPivot: [-0.09, 0, 0.02],
        hipL: [-0.14, 0, -0.01],
        kneeL: [0.76, 0, 0],
        ankleL: [-0.16, 0, 0],
        hipR: [-0.04, 0, 0.03],
        kneeR: [0.06, 0, 0],
        ankleR: [-0.02, 0, 0],
        shoulderL: [-0.04, 0, -0.22],
        elbowL: [-0.26, 0, 0.06],
        shoulderR: [0.02, 0, 0.22],
        elbowR: [-0.26, 0, -0.06],
        skirtPivot: [-0.03, -0.02, -0.02],
      },
    },
    {
      time: 1.4,
      hipsPos: [0.012, BASE_HIPS_Y - 0.024, 0],
      rotations: {
        hips: [0.04, -0.1, 0.03],
        spine: [0.02, 0.08, -0.02],
        chest: [0.02, 0.1, -0.02],
        head: [-0.03, -0.08, 0.01],
        hatPivot: [-0.05, -0.04, 0.03],
        hipL: [-0.42, 0, -0.02],
        kneeL: [0.16, 0, 0],
        ankleL: [0.18, 0, 0],
        hipR: [0.34, 0, 0.02],
        kneeR: [0.22, 0, 0],
        ankleR: [-0.28, 0, 0],
        shoulderL: [0.36, 0, -0.18],
        elbowL: [-0.24, 0, 0.05],
        shoulderR: [-0.38, 0, 0.18],
        elbowR: [-0.36, 0, -0.05],
        skirtPivot: [0.08, -0.06, 0.04],
      },
    },
  ]);

  // 4. FRIENDLY WAVE
  const wave = compileClip('wave', [
    {
      time: 0,
      hipsPos: [0, BASE_HIPS_Y, 0],
      rotations: {
        hips: [0, 0.04, 0.02],
        spine: [0, -0.02, -0.02],
        chest: [0.01, -0.02, -0.02],
        head: [0.02, 0.06, 0.04],
        hatPivot: [-0.07, 0, 0.04],
        shoulderL: [0.05, 0, -0.24],
        elbowL: [-0.22, 0, 0.08],
        shoulderR: [-0.25, 0.1, 0.3],
        elbowR: [-0.45, 0, -0.12],
        hipL: [-0.02, 0.03, -0.02],
        kneeL: [0.04, 0, 0],
        hipR: [0.02, -0.04, 0.02],
        kneeR: [0.04, 0, 0],
        skirtPivot: [0, 0, 0.02],
      },
    },
    {
      time: 0.55,
      hipsPos: [0.024, BASE_HIPS_Y + 0.014, 0],
      rotations: {
        hips: [-0.02, 0.1, 0.05],
        spine: [-0.03, -0.05, -0.05],
        chest: [-0.04, -0.06, -0.04],
        head: [-0.04, 0.1, 0.12],
        hatPivot: [-0.04, 0.03, 0.09],
        shoulderL: [0.1, -0.05, -0.34],
        elbowL: [-0.4, 0, 0.18],
        shoulderR: [-0.36, 0.25, 2.15],
        elbowR: [-0.65, 0.15, -0.4],
        wristR: [0, 0, -0.25],
        hipL: [-0.02, 0.05, -0.05],
        kneeL: [0.03, 0, 0],
        hipR: [0.04, -0.08, 0.01],
        kneeR: [0.09, 0, 0],
        skirtPivot: [-0.02, 0.04, 0.05],
      },
    },
    {
      time: 1.0,
      hipsPos: [0.028, BASE_HIPS_Y + 0.02, 0],
      rotations: {
        hips: [-0.02, 0.12, 0.06],
        spine: [-0.04, -0.06, -0.06],
        chest: [-0.04, -0.07, -0.05],
        head: [-0.05, 0.06, 0.15],
        hatPivot: [-0.03, 0.04, 0.11],
        shoulderL: [0.12, -0.06, -0.36],
        elbowL: [-0.42, 0, 0.2],
        shoulderR: [-0.32, 0.22, 2.38],
        elbowR: [-0.52, 0.12, 0.34],
        wristR: [0, 0, 0.32],
        hipL: [-0.02, 0.05, -0.055],
        kneeL: [0.02, 0, 0],
        hipR: [0.05, -0.09, 0.01],
        kneeR: [0.1, 0, 0],
        skirtPivot: [-0.02, 0.05, 0.06],
      },
    },
    {
      time: 1.45,
      hipsPos: [0.022, BASE_HIPS_Y + 0.01, 0],
      rotations: {
        hips: [-0.01, 0.09, 0.045],
        spine: [-0.03, -0.04, -0.045],
        chest: [-0.03, -0.05, -0.04],
        head: [-0.03, 0.12, 0.09],
        hatPivot: [-0.05, 0.02, 0.08],
        shoulderL: [0.1, -0.05, -0.33],
        elbowL: [-0.38, 0, 0.16],
        shoulderR: [-0.38, 0.26, 2.08],
        elbowR: [-0.72, 0.15, -0.42],
        wristR: [0, 0, -0.3],
        hipL: [-0.02, 0.05, -0.045],
        kneeL: [0.04, 0, 0],
        hipR: [0.04, -0.08, 0.015],
        kneeR: [0.08, 0, 0],
        skirtPivot: [-0.01, 0.03, 0.045],
      },
    },
    {
      time: 1.9,
      hipsPos: [0.028, BASE_HIPS_Y + 0.02, 0],
      rotations: {
        hips: [-0.02, 0.12, 0.06],
        spine: [-0.04, -0.06, -0.06],
        chest: [-0.04, -0.07, -0.05],
        head: [-0.05, 0.06, 0.15],
        hatPivot: [-0.03, 0.04, 0.11],
        shoulderL: [0.12, -0.06, -0.36],
        elbowL: [-0.42, 0, 0.2],
        shoulderR: [-0.32, 0.22, 2.38],
        elbowR: [-0.52, 0.12, 0.34],
        wristR: [0, 0, 0.32],
        hipL: [-0.02, 0.05, -0.055],
        kneeL: [0.02, 0, 0],
        hipR: [0.05, -0.09, 0.01],
        kneeR: [0.1, 0, 0],
        skirtPivot: [-0.02, 0.05, 0.06],
      },
    },
    {
      time: 2.35,
      hipsPos: [0.012, BASE_HIPS_Y + 0.006, 0],
      rotations: {
        hips: [-0.01, 0.07, 0.035],
        spine: [-0.02, -0.03, -0.03],
        chest: [-0.01, -0.04, -0.03],
        head: [0, 0.08, 0.07],
        hatPivot: [-0.06, 0.01, 0.06],
        shoulderL: [0.08, -0.02, -0.28],
        elbowL: [-0.28, 0, 0.12],
        shoulderR: [-0.3, 0.16, 1.15],
        elbowR: [-0.55, 0.08, -0.2],
        wristR: [0, 0, -0.1],
        hipL: [-0.02, 0.04, -0.03],
        kneeL: [0.04, 0, 0],
        hipR: [0.03, -0.06, 0.02],
        kneeR: [0.05, 0, 0],
        skirtPivot: [-0.01, 0.02, 0.03],
      },
    },
    {
      time: 2.8,
      hipsPos: [0, BASE_HIPS_Y, 0],
      rotations: {
        hips: [0, 0.04, 0.02],
        spine: [0, -0.02, -0.02],
        chest: [0.01, -0.02, -0.02],
        head: [0.02, 0.06, 0.04],
        hatPivot: [-0.07, 0, 0.04],
        shoulderL: [0.05, 0, -0.24],
        elbowL: [-0.22, 0, 0.08],
        shoulderR: [-0.25, 0.1, 0.3],
        elbowR: [-0.45, 0, -0.12],
        hipL: [-0.02, 0.03, -0.02],
        kneeL: [0.04, 0, 0],
        hipR: [0.02, -0.04, 0.02],
        kneeR: [0.04, 0, 0],
        skirtPivot: [0, 0, 0.02],
      },
    },
  ]);

  // 5. ARCANE CAST
  const cast = compileClip('cast', [
    {
      time: 0,
      hipsPos: [0, BASE_HIPS_Y, 0],
      rotations: {
        hips: [0.02, 0.05, 0],
        spine: [0, -0.04, 0],
        chest: [0.02, -0.04, 0],
        head: [0.02, 0.02, 0],
        hatPivot: [-0.08, 0, 0.03],
        shoulderL: [-0.12, 0.08, -0.25],
        elbowL: [-0.36, 0, 0.14],
        shoulderR: [-0.18, -0.08, 0.25],
        elbowR: [-0.38, 0, -0.14],
        hipL: [-0.04, 0.05, -0.04],
        kneeL: [0.08, 0, 0],
        hipR: [0.04, -0.05, 0.04],
        kneeR: [0.08, 0, 0],
        skirtPivot: [0, 0, 0],
      },
    },
    {
      time: 0.65,
      hipsPos: [0, BASE_HIPS_Y - 0.055, -0.03],
      rotations: {
        hips: [0.08, -0.18, 0.03],
        spine: [0.08, -0.1, -0.02],
        chest: [0.1, -0.12, -0.02],
        head: [0.08, 0.22, -0.04],
        hatPivot: [-0.14, 0.04, 0.02],
        shoulderL: [-0.72, 0.45, -0.18],
        elbowL: [-1.15, -0.2, 0.35],
        wristL: [0.2, 0.2, 0.1],
        shoulderR: [-0.78, -0.45, 0.22],
        elbowR: [-1.2, 0.2, -0.35],
        wristR: [0.2, -0.2, -0.1],
        hipL: [-0.26, 0.08, -0.06],
        kneeL: [0.46, 0, 0],
        ankleL: [-0.18, 0, 0],
        hipR: [-0.12, -0.08, 0.06],
        kneeR: [0.36, 0, 0],
        ankleR: [-0.2, 0, 0],
        skirtPivot: [0.1, -0.08, 0.02],
      },
    },
    {
      time: 1.35,
      hipsPos: [0.02, BASE_HIPS_Y + 0.032, 0.04],
      rotations: {
        hips: [-0.05, 0.24, -0.04],
        spine: [-0.08, 0.14, 0.03],
        chest: [-0.1, 0.18, 0.04],
        head: [-0.12, -0.24, 0.06],
        hatPivot: [-0.02, -0.06, 0.07],
        shoulderL: [0.32, -0.25, -0.78],
        elbowL: [-0.35, 0, 0.15],
        wristL: [-0.2, 0.1, 0.2],
        shoulderR: [-1.52, -0.18, 0.46],
        elbowR: [-0.24, 0.1, -0.14],
        wristR: [-0.3, -0.1, -0.15],
        hipL: [0.14, 0.06, -0.05],
        kneeL: [0.06, 0, 0],
        ankleL: [-0.16, 0, 0],
        hipR: [-0.22, -0.06, 0.04],
        kneeR: [0.12, 0, 0],
        ankleR: [0.06, 0, 0],
        skirtPivot: [-0.08, 0.14, -0.05],
      },
    },
    {
      time: 2.05,
      hipsPos: [0.015, BASE_HIPS_Y + 0.022, 0.03],
      rotations: {
        hips: [-0.03, 0.2, -0.03],
        spine: [-0.06, 0.12, 0.02],
        chest: [-0.08, 0.14, 0.03],
        head: [-0.08, -0.2, 0.05],
        hatPivot: [-0.04, -0.04, 0.06],
        shoulderL: [0.24, -0.18, -0.66],
        elbowL: [-0.42, 0, 0.16],
        wristL: [-0.12, 0.12, 0.14],
        shoulderR: [-1.36, 0.05, 0.62],
        elbowR: [-0.34, 0.15, -0.18],
        wristR: [-0.15, 0.2, -0.24],
        hipL: [0.1, 0.05, -0.045],
        kneeL: [0.08, 0, 0],
        ankleL: [-0.12, 0, 0],
        hipR: [-0.18, -0.06, 0.04],
        kneeR: [0.12, 0, 0],
        ankleR: [0.04, 0, 0],
        skirtPivot: [-0.06, 0.1, -0.04],
      },
    },
    {
      time: 2.65,
      hipsPos: [0.005, BASE_HIPS_Y - 0.008, 0.01],
      rotations: {
        hips: [0.01, 0.1, -0.01],
        spine: [-0.02, 0.02, 0.01],
        chest: [-0.01, 0.02, 0.01],
        head: [-0.01, -0.06, 0.02],
        hatPivot: [-0.07, -0.01, 0.04],
        shoulderL: [0.04, -0.02, -0.38],
        elbowL: [-0.36, 0, 0.14],
        shoulderR: [-0.62, 0.02, 0.36],
        elbowR: [-0.46, 0.05, -0.15],
        hipL: [0.02, 0.05, -0.04],
        kneeL: [0.09, 0, 0],
        ankleL: [-0.04, 0, 0],
        hipR: [-0.04, -0.05, 0.04],
        kneeR: [0.1, 0, 0],
        ankleR: [0, 0, 0],
        skirtPivot: [-0.02, 0.04, -0.01],
      },
    },
    {
      time: 3.2,
      hipsPos: [0, BASE_HIPS_Y, 0],
      rotations: {
        hips: [0.02, 0.05, 0],
        spine: [0, -0.04, 0],
        chest: [0.02, -0.04, 0],
        head: [0.02, 0.02, 0],
        hatPivot: [-0.08, 0, 0.03],
        shoulderL: [-0.12, 0.08, -0.25],
        elbowL: [-0.36, 0, 0.14],
        shoulderR: [-0.18, -0.08, 0.25],
        elbowR: [-0.38, 0, -0.14],
        hipL: [-0.04, 0.05, -0.04],
        kneeL: [0.08, 0, 0],
        hipR: [0.04, -0.05, 0.04],
        kneeR: [0.08, 0, 0],
        skirtPivot: [0, 0, 0],
      },
    },
  ]);

  // 6. WITCH CURTSEY / BOW
  const bow = compileClip('bow', [
    {
      time: 0,
      hipsPos: [0, BASE_HIPS_Y, 0],
      rotations: {
        hips: [0, 0, 0],
        spine: [0, 0, 0],
        chest: [0.02, 0, 0],
        head: [0.02, 0, 0],
        hatPivot: [-0.07, 0, 0.03],
        shoulderL: [0.05, 0, -0.24],
        elbowL: [-0.2, 0, 0.06],
        shoulderR: [0.05, 0, 0.24],
        elbowR: [-0.2, 0, -0.06],
        hipL: [-0.02, 0.04, -0.02],
        kneeL: [0.04, 0, 0],
        hipR: [0.02, -0.04, 0.02],
        kneeR: [0.04, 0, 0],
        skirtPivot: [0, 0, 0],
      },
    },
    {
      time: 0.75,
      hipsPos: [0, BASE_HIPS_Y - 0.09, -0.02],
      rotations: {
        hips: [0.12, 0.08, 0.02],
        spine: [0.14, -0.04, -0.01],
        chest: [0.16, -0.04, -0.01],
        head: [0.12, -0.04, 0.04],
        hatPivot: [-0.14, 0, 0.05],
        shoulderL: [0.04, 0.14, -0.58],
        elbowL: [-0.32, 0, 0.16],
        wristL: [0.1, 0, 0.25],
        shoulderR: [0.04, -0.14, 0.58],
        elbowR: [-0.32, 0, -0.16],
        wristR: [0.1, 0, -0.25],
        hipL: [-0.38, 0.12, -0.06],
        kneeL: [0.64, 0, 0],
        ankleL: [-0.22, 0, 0],
        hipR: [0.08, -0.12, 0.08],
        kneeR: [0.58, 0, 0],
        ankleR: [-0.45, 0, 0],
        skirtPivot: [0.14, 0.04, 0.02],
      },
    },
    {
      time: 1.5,
      hipsPos: [0, BASE_HIPS_Y - 0.115, -0.03],
      rotations: {
        hips: [0.15, 0.1, 0.03],
        spine: [0.18, -0.05, -0.02],
        chest: [0.2, -0.05, -0.01],
        head: [0.15, -0.05, 0.06],
        hatPivot: [-0.16, 0, 0.06],
        shoulderL: [0.02, 0.18, -0.68],
        elbowL: [-0.38, 0, 0.18],
        wristL: [0.14, 0, 0.3],
        shoulderR: [0.02, -0.18, 0.68],
        elbowR: [-0.38, 0, -0.18],
        wristR: [0.14, 0, -0.3],
        hipL: [-0.44, 0.14, -0.07],
        kneeL: [0.76, 0, 0],
        ankleL: [-0.28, 0, 0],
        hipR: [0.12, -0.14, 0.1],
        kneeR: [0.68, 0, 0],
        ankleR: [-0.52, 0, 0],
        skirtPivot: [0.18, 0.06, 0.03],
      },
    },
    {
      time: 2.25,
      hipsPos: [0, BASE_HIPS_Y - 0.04, -0.01],
      rotations: {
        hips: [0.05, 0.04, 0.01],
        spine: [0.06, -0.02, 0],
        chest: [0.07, -0.02, 0],
        head: [0.04, -0.02, 0.02],
        hatPivot: [-0.1, 0, 0.04],
        shoulderL: [0.04, 0.06, -0.38],
        elbowL: [-0.25, 0, 0.1],
        wristL: [0.06, 0, 0.12],
        shoulderR: [0.04, -0.06, 0.38],
        elbowR: [-0.25, 0, -0.1],
        wristR: [0.06, 0, -0.12],
        hipL: [-0.16, 0.07, -0.04],
        kneeL: [0.28, 0, 0],
        ankleL: [-0.1, 0, 0],
        hipR: [0.05, -0.07, 0.05],
        kneeR: [0.24, 0, 0],
        ankleR: [-0.18, 0, 0],
        skirtPivot: [0.06, 0.02, 0.01],
      },
    },
    {
      time: 3.0,
      hipsPos: [0, BASE_HIPS_Y, 0],
      rotations: {
        hips: [0, 0, 0],
        spine: [0, 0, 0],
        chest: [0.02, 0, 0],
        head: [0.02, 0, 0],
        hatPivot: [-0.07, 0, 0.03],
        shoulderL: [0.05, 0, -0.24],
        elbowL: [-0.2, 0, 0.06],
        shoulderR: [0.05, 0, 0.24],
        elbowR: [-0.2, 0, -0.06],
        hipL: [-0.02, 0.04, -0.02],
        kneeL: [0.04, 0, 0],
        hipR: [0.02, -0.04, 0.02],
        kneeR: [0.04, 0, 0],
        skirtPivot: [0, 0, 0],
      },
    },
  ]);

  return { reference, idle, walk, wave, cast, bow };
}