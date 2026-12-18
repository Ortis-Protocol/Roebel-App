/**
 * One selected tab for every bottom bar on screen.
 *
 * Each section draws its own BottomNavigation, so a switch hides one bar and reveals another.
 * Before, every bar kept its own "pressed" state and its own highlight position: the revealed bar
 * could show the tab it was last left for (then snap back), and a freshly mounted bar started at
 * the END of the slide the outgoing bar was still animating (the pill "jumped").
 *
 * Now the press is optimistic and shared: a tap records the pending tab here first (every bar
 * re-renders with it), the highlight slides on the UI thread from one shared value, and the screen
 * switch follows a frame later. When the section arrives the pending tab is cleared, so a bar
 * revealed later shows its own tab again — never a stale press. Whichever bar is visible shows the
 * same tab and the same point of the same slide.
 */
import { useSyncExternalStore } from 'react';
import { Easing, makeMutable, withTiming } from 'react-native-reanimated';
import type { MainTab } from './goToTab';

let pending: MainTab | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

/** If a switch never lands (a guard refused it), the bars fall back to their own tab. */
const PENDING_TIMEOUT_MS = 2000;

function emit(): void {
  listeners.forEach((l) => l());
}

/** A tab was pressed: every bar shows it as selected until its section is on screen. */
export function pressTab(tab: MainTab): void {
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => arriveTab(tab), PENDING_TIMEOUT_MS);
  if (pending === tab) return;
  pending = tab;
  emit();
}

/** The section for `tab` is on screen (its focused bar calls this): back to each bar's own tab. */
export function arriveTab(tab: MainTab): void {
  if (pending !== tab) return;
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = null;
  pending = null;
  emit();
}

export function pendingTab(): MainTab | null {
  return pending;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The tab pressed but not yet on screen, or null. */
export function usePendingTab(): MainTab | null {
  return useSyncExternalStore(subscribe, pendingTab, pendingTab);
}

/**
 * Highlight position as a (fractional, while sliding) tab index, shared by all glass bars.
 * -1 until the first bar places it.
 */
export const highlightIndex = makeMutable(-1);
let highlightTarget = -1;

/** Short and decisive so it lands with the colour change, no overshoot. */
const SLIDE = { duration: 220, easing: Easing.out(Easing.cubic) } as const;

/** Slide the shared highlight to `index` (no-op if it is already heading there). */
export function moveHighlight(index: number, animate: boolean): void {
  if (index === highlightTarget) return;
  const first = highlightTarget < 0;
  highlightTarget = index;
  highlightIndex.value = first || !animate ? index : withTiming(index, SLIDE);
}

/** Tests only. */
export function __resetTabSelection(): void {
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = null;
  pending = null;
  highlightTarget = -1;
  highlightIndex.value = -1;
}
