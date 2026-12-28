/**
 * Geometry of the glass pill bottom navigation (components/navigation/GlassTabBar).
 * Pure so the highlight math and the footprint budget are unit-tested.
 */

/** Height of the floating pill itself (icons only, no labels). */
export const GLASS_PILL_HEIGHT = 60;
/** Rim width; the rim sits inside the pill box. */
export const GLASS_PILL_BORDER = 1;
/** Gap between the rim and the active-tab highlight (inside the border). */
export const GLASS_PILL_INSET = 4;
/** Distance between the pill and the left/right screen edges. */
export const GLASS_PILL_SIDE_MARGIN = 20;
/** Widest the pill gets: on a wide window it stays a centred pill instead of stretching. */
export const GLASS_PILL_MAX_WIDTH = 420;
/** Space above the pill inside the host's bottom overlay. */
export const GLASS_PILL_TOP_GAP = 4;
/** Smallest gap under the pill on devices without a home indicator. */
export const GLASS_PILL_MIN_BOTTOM_GAP = 12;
/** Clearance above the system gesture bar / home indicator. */
export const GLASS_PILL_SAFE_GAP = 6;

/** Pill height while the user scrolls down: "a little bit" lower, still a 48 px touch target. */
export const GLASS_PILL_COMPACT_HEIGHT = 52;
/** Slot per tab in the compact pill. */
export const GLASS_COMPACT_SLOT = 52;

export const GLASS_HIGHLIGHT_HEIGHT = GLASS_PILL_HEIGHT - GLASS_PILL_BORDER * 2 - GLASS_PILL_INSET * 2;

/**
 * Gap under the pill. The pill sits fully ABOVE the safe area (gesture bar /
 * home indicator) with a little clearance — tucking it into the inset made
 * it crowd the system bar (Max 2026-11-20: "move it up more").
 */
export function glassPillBottomGap(insetBottom: number): number {
  return Math.max(insetBottom + GLASS_PILL_SAFE_GAP, GLASS_PILL_MIN_BOTTOM_GAP);
}

/** Total height the glass bar takes from the bottom of the screen. */
export function glassBarFootprint(insetBottom: number): number {
  return GLASS_PILL_TOP_GAP + GLASS_PILL_HEIGHT + glassPillBottomGap(insetBottom);
}

/** Same while the pill is compact. */
export function glassCompactBarFootprint(insetBottom: number): number {
  return GLASS_PILL_TOP_GAP + GLASS_PILL_COMPACT_HEIGHT + glassPillBottomGap(insetBottom);
}

/** Real height of the standard full-width bar: 60 content + its bottom padding (BottomNavigation). */
export function standardBarFootprint(insetBottom: number): number {
  return 60 + Math.max(insetBottom, 8);
}

/** How far the fade behind the pill reaches above the bar. */
export const GLASS_SCRIM_REACH = 56;

/** How far the standard bar slides to leave the screen (the glass pill shrinks instead). */
export function navHideDistance(insetBottom: number): number {
  return glassBarFootprint(insetBottom) + GLASS_SCRIM_REACH;
}

/** Width of one tab slot; `pillWidth` is the content width inside the rim. */
export function glassTabWidth(pillWidth: number, tabCount: number): number {
  if (tabCount <= 0 || pillWidth <= 0) return 0;
  return Math.max(0, (pillWidth - GLASS_PILL_INSET * 2) / tabCount);
}

/** Left offset (inside the rim) of the highlight for the tab at `index`, clamped. */
export function glassHighlightX(pillWidth: number, tabCount: number, index: number): number {
  if (tabCount <= 0) return GLASS_PILL_INSET;
  const clamped = Math.min(Math.max(index, 0), tabCount - 1);
  return GLASS_PILL_INSET + clamped * glassTabWidth(pillWidth, tabCount);
}

/** Content width inside the rim, derived from the window (no layout pass needed). */
export function glassPillInnerWidth(windowWidth: number): number {
  return Math.max(0, glassPillWidth(windowWidth) - GLASS_PILL_BORDER * 2);
}

/** Outer width of the pill at full size: the window minus the side margins, capped. */
export function glassPillWidth(windowWidth: number): number {
  return Math.min(GLASS_PILL_MAX_WIDTH, Math.max(0, windowWidth - GLASS_PILL_SIDE_MARGIN * 2));
}

/** Outer width of the pill while the user scrolls down; never wider than the full pill. */
export function glassPillCompactWidth(windowWidth: number, tabCount: number): number {
  const compact = tabCount * GLASS_COMPACT_SLOT + (GLASS_PILL_INSET + GLASS_PILL_BORDER) * 2;
  return Math.min(glassPillWidth(windowWidth), compact);
}
