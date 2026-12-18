/**
 * Bottom chrome (nav + floating buttons) that steps back while the user
 * scrolls DOWN (standard bar: slides away; glass pill: shrinks, see
 * GlassTabBar) and returns on any scroll UP or at the top — the Austausch
 * behaviour, for the other main screens. Runs entirely on the UI thread:
 * no JS re-render per scroll frame.
 */
import {
  Easing,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useCallback, useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BOTTOM_NAV_HEIGHT } from '@/components/BottomNavigation';
import { GLASS_PILL_COMPACT_HEIGHT, GLASS_PILL_HEIGHT, navHideDistance } from '@/lib/glass-tab-geometry';
import { useNavBarStyle } from '@/lib/nav-bar-style';
import { NAV_SLIDE } from '@/lib/navigation/nav-compact';

/** Dead zone (px per event) so frame jitter can't flap the latch. */
const JITTER = 6;
/** Direction latch + scroll handler. `visible` is true while the chrome shows. */
export function useScrollChrome(): {
  visible: SharedValue<boolean>;
  /** Current scroll offset (UI thread), for scroll-linked styles. */
  y: SharedValue<number>;
  onScroll: ReturnType<typeof useAnimatedScrollHandler>;
} {
  const visible = useSharedValue(true);
  const lastY = useSharedValue(0);
  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      const offset = e.contentOffset.y;
      y.value = offset;
      const dy = offset - lastY.value;
      lastY.value = offset;
      if (offset <= 0) visible.value = true;
      else if (dy > JITTER) visible.value = false;
      else if (dy < -JITTER) visible.value = true;
    },
  });
  return { visible, y, onScroll };
}

/**
 * Same latch for lists that cannot take a Reanimated scroll handler (FlashList, lists inside shared
 * screens): a plain onScroll that only writes the shared value when the direction flips.
 */
export function useScrollChromeJs(): {
  visible: SharedValue<boolean>;
  onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
} {
  const visible = useSharedValue(true);
  const lastY = useRef(0);
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offset = e.nativeEvent.contentOffset.y;
      const dy = offset - lastY.current;
      lastY.current = offset;
      const next = offset <= 0 ? true : dy > JITTER ? false : dy < -JITTER ? true : visible.value;
      if (next !== visible.value) visible.value = next;
    },
    [visible],
  );
  return { visible, onScroll };
}

/** Slide style for the bottom nav overlay. The glass pill stays on screen and shrinks itself. */
export function useNavHideStyle(visible: { readonly value: boolean }) {
  const insets = useSafeAreaInsets();
  const distance = useNavBarStyle() === 'glass' ? 0 : navHideDistance(insets.bottom);
  return useAnimatedStyle(() => ({
    transform: [{ translateY: withTiming(visible.value ? 0 : distance, NAV_SLIDE) }],
  }));
}

/**
 * Slide for things that float just above the nav (mini player): they follow the top
 * edge of the glass pill, and when the standard bar slides away they glide down into its place instead of hanging in the air
 * (or disappearing), and rise again with it.
 */
export function useNavCompanionStyle(visible: SharedValue<boolean>) {
  const drop =
    useNavBarStyle() === 'glass' ? GLASS_PILL_HEIGHT - GLASS_PILL_COMPACT_HEIGHT : BOTTOM_NAV_HEIGHT;
  return useAnimatedStyle(() => ({
    transform: [{ translateY: withTiming(visible.value ? 0 : drop, NAV_SLIDE) }],
  }));
}

/**
 * Fade + drop for pills floating above the nav ("Account wechseln", Erkunden's Karte pill):
 * scrolling down fades them out, scrolling up brings them back. Same timing as MapFAB.
 */
export function usePillFadeStyle(visible: SharedValue<boolean>) {
  return useAnimatedStyle(() => ({
    opacity: withTiming(visible.value ? 1 : 0, { duration: 350, easing: visible.value ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic) }),
    transform: [{ translateY: withTiming(visible.value ? 0 : 80, { duration: 400, easing: visible.value ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic) }) }],
    pointerEvents: visible.value ? 'auto' : 'none',
  }));
}
