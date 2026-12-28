/**
 * The one clock behind the tapped navigation icon. Shared like the highlight in tab-selection:
 * every section draws its own bar, so the bar a switch reveals must continue the same movement
 * instead of starting over or standing still.
 */
import { makeMutable, withTiming } from 'react-native-reanimated';
import { MOTION_DURATION, MOTION_EASING } from '@/constants/motion';
import type { MainTab } from './goToTab';

/** The section whose icon is moving; all others rest. */
export const movingTab = makeMutable<MainTab | null>(null);
/** 0 → 1, linear: each part eases inside its own window (tab-icon-pose). */
export const tabIconProgress = makeMutable(1);

/** Play the icon of a tapped section. Jumps straight to rest under the system's reduced motion. */
export function playTabIcon(tab: MainTab): void {
  movingTab.value = tab;
  tabIconProgress.value = 0;
  tabIconProgress.value = withTiming(1, {
    duration: MOTION_DURATION.tabIcon,
    easing: MOTION_EASING.linear,
  });
}
