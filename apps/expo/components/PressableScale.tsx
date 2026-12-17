import React, { useCallback } from 'react';
import {
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { MOTION_SCALE, MOTION_SPRING, MOTION_TIMING } from '@/constants/motion';
import { haptic as fireHaptic } from '@/lib/haptics';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, 'style'> & {
  /** Scale while pressed (0.96 default; 0.98 for large tiles). */
  scaleTo?: number;
  haptic?: 'selection' | 'light' | 'medium' | 'none';
  /** Opt out of the press scale where motion would distract. */
  static?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * Pressable that scales its content down to `scaleTo` while pressed — the
 * shared press affordance for tiles, pills and buttons.
 *
 * Press-in eases out in 150 ms (it must feel instant); release springs back
 * with no bounce, so a quick tap or a cancelled press settles cleanly. A
 * disabled pressable never scales. Under reduced motion it dims slightly
 * instead of scaling.
 */
export default function PressableScale({
  scaleTo = MOTION_SCALE.press,
  haptic = 'none',
  static: isStatic = false,
  style,
  disabled,
  onPressIn,
  onPressOut,
  ...rest
}: Props) {
  const pressed = useSharedValue(0);
  const reducedMotion = useReducedMotion();
  const animatedStyle = useAnimatedStyle(() => {
    const p = pressed.get();
    if (reducedMotion) return { opacity: 1 - p * 0.15, transform: [{ scale: 1 }] };
    return { opacity: 1, transform: [{ scale: 1 - p * (1 - scaleTo) }] };
  });

  const inert = isStatic || !!disabled;

  const handlePressIn = useCallback(
    (e: GestureResponderEvent) => {
      if (!inert) pressed.set(withTiming(1, MOTION_TIMING.press));
      if (haptic !== 'none' && !disabled) fireHaptic[haptic]();
      onPressIn?.(e);
    },
    [disabled, haptic, inert, onPressIn, pressed],
  );

  const handlePressOut = useCallback(
    (e: GestureResponderEvent) => {
      pressed.set(withSpring(0, MOTION_SPRING.press));
      onPressOut?.(e);
    },
    [onPressOut, pressed],
  );

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[style, animatedStyle]}
    />
  );
}
