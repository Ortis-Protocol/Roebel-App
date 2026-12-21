/** Space between the screen edge and the first / last card; lines up with the chat bubbles. */
export const SLIDER_EDGE = 16;
export const SLIDER_GAP = 12;
/** Room above and below the cards inside the scroller, so the drop shadow is never cut off. */
export const SLIDER_SHADOW_TOP = 10;
export const SLIDER_SHADOW_BOTTOM = 30;
const CARD_SHARE = 0.66;
const MAX_CARD_WIDTH = 300;
const MIN_CARD_WIDTH = 220;

/** Width of one data card: about two thirds of the screen, so the next card shows beside it. */
export function chatCardWidth(screenWidth: number): number {
  return Math.max(MIN_CARD_WIDTH, Math.min(Math.round(screenWidth * CARD_SHARE), MAX_CARD_WIDTH));
}

/** Left inset of a lone card, so it sits in the middle of the screen. */
export function centeredInset(screenWidth: number, cardWidth: number): number {
  return Math.max(SLIDER_EDGE, Math.round((screenWidth - cardWidth) / 2));
}

/** Event cards are the wider Explore hero card: most of the screen, the next one still peeks in. */
export function eventCardWidth(screenWidth: number): number {
  return Math.min(Math.round(screenWidth * 0.82), 340);
}
