/**
 * Holds a pill that floats just above the bottom nav ("Account wechseln", Erkunden's Karte):
 * scrolling down fades it out and drops it, scrolling up brings it back.
 *
 * The drop ends ON the nav bar, and the pill is drawn above it. So while it is hidden it must not
 * take touches, or a tap on a section opens the pill's action instead. That is a real prop from
 * React state here, not `pointerEvents` inside the animated style: there it competed with the
 * view's own prop and the invisible pill kept its taps. State changes only when the scroll
 * direction flips, and only this wrapper re-renders.
 */
import React, { useState } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

/** How far the pill drops while it fades. */
const DROP = 80;

type Props = {
  visible: SharedValue<boolean>;
  /** Distance from the screen bottom (lib/contrast-pill). */
  bottom: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
};

export default function ScrollFadePill({ visible, bottom, style, children }: Props) {
  const [touchable, setTouchable] = useState(true);
  useAnimatedReaction(
    () => visible.value,
    (next, previous) => {
      if (next !== previous) runOnJS(setTouchable)(next);
    },
    [visible],
  );
  const fadeStyle = useAnimatedStyle(() => {
    'worklet';
    const easing = visible.value ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic);
    return {
      opacity: withTiming(visible.value ? 1 : 0, { duration: 350, easing }),
      transform: [{ translateY: withTiming(visible.value ? 0 : DROP, { duration: 400, easing }) }],
    };
  }, [visible]);

  return (
    <Animated.View
      style={[styles.pill, { bottom }, style, fadeStyle]}
      pointerEvents={touchable ? 'box-none' : 'none'}
      accessibilityElementsHidden={!touchable}
      importantForAccessibility={touchable ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pill: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 10 },
});
