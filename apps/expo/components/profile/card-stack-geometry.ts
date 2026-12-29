/** Geometry of the peeking credential cards, without Skia, so the entry skeleton can use it. */

/** Visible height of the front card above the content sheet. */
export const CARD_PEEK_FRONT = 64;
/** Vertical offset between stacked cards. */
export const CARD_PEEK_STEP = 44;
/** Gap between the header and the first card. */
export const STACK_TOP = 12;
/** Cards behind the front one are drawn narrower (centred) for depth. */
export const BACK_CARD_SCALE = 0.93;

export function stackHeight(count: number): number {
  return CARD_PEEK_STEP * Math.max(0, count - 1) + CARD_PEEK_FRONT;
}
