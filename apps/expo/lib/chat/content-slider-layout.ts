/** Space between the screen edge and the first / last card; lines up with the chat bubbles. */
export const SLIDER_EDGE = 16;
export const SLIDER_GAP = 10;
/** How much of the next card shows, so it is clear that there is more. */
const NEXT_CARD_VISIBLE = 24;
const MAX_CARD_WIDTH = 380;

/** Width of an event card: all of the row for a single one, else the next card shows at the edge. */
export function eventCardWidth(screenWidth: number, count: number): number {
  const row = Math.floor(screenWidth) - 2 * SLIDER_EDGE;
  const width = count > 1 ? Math.floor(screenWidth) - SLIDER_EDGE - SLIDER_GAP - NEXT_CARD_VISIBLE : row;
  return Math.min(width, MAX_CARD_WIDTH);
}
