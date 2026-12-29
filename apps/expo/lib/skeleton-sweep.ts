/**
 * Geometry of the skeleton light (components/skeleton/Skeleton): one tilted band that crosses the
 * window from left to right. Pure, so the "all bones are lit by the same band" rule is testable.
 */

/** One cycle: the sweep plus a short rest. */
export const SWEEP_MS = 1500;
/** Share of the cycle the band is moving. */
const MOVING = 0.8;
/** Width of the band, px. */
export const SWEEP_BAND = 220;
export const SWEEP_TILT_DEG = 12;
const TILT = Math.tan((SWEEP_TILT_DEG * Math.PI) / 180);

/** Left edge of the band inside a bone at window `x` whose centre is at window `centerY`. */
export function sweepOffset(clock: number, x: number, centerY: number, windowWidth: number, windowHeight: number): number {
  'worklet';
  const t = Math.min(1, clock / MOVING);
  const eased = t * t * (3 - 2 * t);
  // Starts left of the window and ends once the lowest bone is passed too. The extra band width
  // on both sides covers the tilt inside tall bones.
  const from = -SWEEP_BAND * 2;
  const to = windowWidth + windowHeight * TILT + SWEEP_BAND;
  return from + eased * (to - from) - centerY * TILT - x;
}
