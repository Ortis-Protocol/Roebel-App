/**
 * Holds a pill that floats just above the bottom nav ("Account wechseln", Erkunden's Karte).
 * Scrolling down slides it BEHIND the bar, in step with the bar getting small; scrolling up brings
 * it back out (Max 2026-12-29). Render it before the bar and after <NavScrim />.
 *
 * It ends where the bar is, so while it is hidden it must not take touches. That is a real prop
 * from React state here, not `pointerEvents` inside the animated style: there it competed with the
 * view's own prop and the invisible pill kept its taps. State changes only when the scroll
 * direction flips, and only this wrapper re-renders.
 */
import React, { useState } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { pillTuckDistance } from '@/lib/contrast-pill';
import { useNavRail } from '@/lib/layout/useLayoutClass';
import { useNavBarStyle } from '@/lib/nav-bar-style';
import { NAV_SLIDE } from '@/lib/navigation/nav-compact';

type Props = {
  visible: SharedValue<boolean>;
  /** Distance from the screen bottom (lib/contrast-pill). */
  bottom: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
};

export default function ScrollFadePill({ visible, bottom, style, children }: Props) {
  const insets = useSafeAreaInsets();
  const distance = pillTuckDistance(useNavBarStyle(), insets.bottom, bottom, useNavRail());
  const [touchable, setTouchable] = useState(true);
  useAnimatedReaction(
    () => visible.value,
    (next, previous) => {
      if (next !== previous) runOnJS(setTouchable)(next);
    },
    [visible],
  );
  const tucked = useDerivedValue(() => withTiming(visible.value ? 0 : 1, NAV_SLIDE), [visible]);
  const slideStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [{ translateY: tucked.value * distance }],
      // Solid until the bar covers it; gone at the end, so nothing shines through the glass.
      opacity: interpolate(tucked.value, [0.8, 1], [1, 0], Extrapolation.CLAMP),
    };
  }, [distance]);

  return (
    <Animated.View
      style={[styles.pill, { bottom }, style, slideStyle]}
      pointerEvents={touchable ? 'box-none' : 'none'}
      accessibilityElementsHidden={!touchable}
      importantForAccessibility={touchable ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // No zIndex: the order in the page decides, and the bar comes after.
  pill: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
});
