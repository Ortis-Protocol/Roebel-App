/**
 * Window size classes (Material 3 breakpoints) and what the app shell does with them.
 *
 *   compact   < 600 dp   phones, a folded Fold, a Flip (also its cover screen)
 *   medium    600–839    an unfolded Fold, small tablets in portrait
 *   expanded  ≥ 840      tablets, an unfolded Fold in landscape
 *
 * From medium up the main navigation is a rail on the left (components/navigation/NavRail)
 * and no screen draws a bottom bar. Pure, so the thresholds are unit-tested.
 */
export type LayoutClass = 'compact' | 'medium' | 'expanded';

export const MEDIUM_MIN_WIDTH = 600;
export const EXPANDED_MIN_WIDTH = 840;

/** Width of the navigation rail (without the left safe-area inset). */
export const NAV_RAIL_WIDTH = 80;

export function layoutClassFor(windowWidth: number): LayoutClass {
  if (windowWidth >= EXPANDED_MIN_WIDTH) return 'expanded';
  if (windowWidth >= MEDIUM_MIN_WIDTH) return 'medium';
  return 'compact';
}

/** Whether the main navigation is the left rail (instead of a bottom bar) at this window width. */
export function usesNavRail(windowWidth: number): boolean {
  return layoutClassFor(windowWidth) !== 'compact';
}

/** Width the rail takes from the window, or 0 where there is none. */
export function navRailFootprint(windowWidth: number, insetLeft: number): number {
  return usesNavRail(windowWidth) ? NAV_RAIL_WIDTH + Math.max(0, insetLeft) : 0;
}

/**
 * Short windows: a Flip's cover screen (about 360 × 380 dp), a phone app in split-screen. No
 * phone in portrait is this short, so rules behind this never change a normal phone.
 */
export const SHORT_WINDOW_MAX_HEIGHT = 520;

export function isShortWindow(windowHeight: number): boolean {
  return windowHeight > 0 && windowHeight < SHORT_WINDOW_MAX_HEIGHT;
}

/**
 * Height of a tall fixed block (a hero image, a card stack) in the given window: unchanged on a
 * normal window, at most `share` of a short one, so the block never pushes everything else
 * off the screen. Never below `floor`.
 */
export function fitHeight(preferred: number, windowHeight: number, share = 0.6, floor = 160): number {
  if (!isShortWindow(windowHeight)) return preferred;
  return Math.min(preferred, Math.max(floor, Math.round(windowHeight * share)));
}
