/**
 * How each part of a main-navigation icon moves when its section is tapped. Plain data plus one
 * pure function, so the motion can be tested and tuned without a device.
 *
 * Rule: a part starts AND ends in its resting pose (a pulse goes out and back; a turn covers a
 * symmetry of the shape). The outline → filled swap therefore never jumps, and an icon that is not
 * playing is exactly the static artwork. One movement each, no wobble.
 */
export type IconPartMotion = {
  /** Part of the timeline this movement uses, 0..1. Staggers the parts. */
  from: number;
  to: number;
  /** Fixed point of scale and rotation, in viewBox units. */
  origin: [number, number];
  /** Peak travel in viewBox units, out and back. */
  x?: number;
  y?: number;
  /** Peak scale, out and back. */
  scaleX?: number;
  scaleY?: number;
  /** Peak angle in degrees, out and back. */
  tilt?: number;
  /** Degrees turned into rest. Must be a symmetry of the shape. */
  turn?: number;
};

export type IconPartPose = { x: number; y: number; scaleX: number; scaleY: number; rotate: number };

/** Where in a pulse the peak sits: quick out, calmer back. */
const PEAK = 0.4;

export function iconPartPose(m: IconPartMotion, progress: number): IconPartPose {
  'worklet';
  const t = Math.min(1, Math.max(0, (progress - m.from) / (m.to - m.from)));
  let pulse: number;
  if (t < PEAK) {
    pulse = 1 - Math.pow(1 - t / PEAK, 3);
  } else {
    const back = (t - PEAK) / (1 - PEAK);
    pulse = 1 - back * back * (3 - 2 * back);
  }
  const left = Math.pow(1 - t, 3);
  return {
    x: (m.x ?? 0) * pulse,
    y: (m.y ?? 0) * pulse,
    scaleX: 1 + ((m.scaleX ?? 1) - 1) * pulse,
    scaleY: 1 + ((m.scaleY ?? 1) - 1) * pulse,
    rotate: (m.tilt ?? 0) * pulse - (m.turn ?? 0) * left,
  };
}
