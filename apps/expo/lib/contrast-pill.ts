import { glassBarFootprint, GLASS_PILL_COMPACT_HEIGHT, GLASS_PILL_TOP_GAP, glassPillBottomGap, standardBarFootprint } from './glass-tab-geometry';
import type { NavBarStyle } from './nav-bar-style';

/** Height of the dark contrast pill ("Account wechseln", Erkunden Karte/Liste). */
export const CONTRAST_PILL_HEIGHT = 44;
/** Gap between the pill and the VISIBLE top edge of the glass bar (the footprint includes a transparent top gap). */
export const CONTRAST_PILL_GAP = 12;

/** Where the pill sits without a bottom bar under it (wide windows: the navigation is the rail). */
export function freePillBottom(insetBottom: number): number {
  return Math.max(insetBottom, 8) + CONTRAST_PILL_GAP;
}

/** Distance from the screen bottom to the pill's bottom edge. `rail`: no bottom bar on screen. */
export function contrastPillBottom(insetBottom: number, rail = false): number {
  if (rail) return freePillBottom(insetBottom);
  return glassBarFootprint(insetBottom) - GLASS_PILL_TOP_GAP + CONTRAST_PILL_GAP;
}

/** Same gap for the feed's compose button, above whichever bar is on screen. */
export function feedFabBottom(style: NavBarStyle, insetBottom: number, rail = false): number {
  if (rail) return freePillBottom(insetBottom);
  return style === 'glass' ? contrastPillBottom(insetBottom) : standardBarFootprint(insetBottom) + CONTRAST_PILL_GAP;
}

/**
 * How far a floating pill slides down to disappear. Behind the glass bar it ends centred on the
 * small bar, which covers it completely; without a bar that stays (standard bar, side rail) it
 * leaves the screen.
 */
export function pillTuckDistance(style: NavBarStyle, insetBottom: number, bottom: number, rail = false): number {
  if (rail || style !== 'glass') return bottom + CONTRAST_PILL_HEIGHT + CONTRAST_PILL_GAP;
  return bottom - glassPillBottomGap(insetBottom) - (GLASS_PILL_COMPACT_HEIGHT - CONTRAST_PILL_HEIGHT) / 2;
}
