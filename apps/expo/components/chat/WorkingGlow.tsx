import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, type ImageSourcePropType } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';
import { useContentDimensions } from '@/lib/layout/useLayoutClass';

type Layers = { a: ImageSourcePropType; b: ImageSourcePropType; folds: ImageSourcePropType };

// Drawn by scripts/render-chat-glow.mjs.
const DARK: Layers = {
  a: require('@/assets/chat-glow/dark-a.webp'),
  b: require('@/assets/chat-glow/dark-b.webp'),
  folds: require('@/assets/chat-glow/dark-folds.webp'),
};
const LIGHT: Layers = {
  a: require('@/assets/chat-glow/light-a.webp'),
  b: require('@/assets/chat-glow/light-b.webp'),
  folds: require('@/assets/chat-glow/light-folds.webp'),
};

/** Overall strength of the light, 0 to 1. */
const STRENGTH = 0.68;
const CYCLE_MS = 9000;
const FADE_IN_MS = 500;
const FADE_OUT_MS = 700;
const TAU = Math.PI * 2;

/**
 * Coloured light along the bottom and lower sides of the screen while the assistant works on a
 * reply. Goes behind the composer, takes no touches, and is only mounted while it shows.
 */
export function WorkingGlow({ active }: { active: boolean }) {
  const [mounted, setMounted] = useState(active);
  if (active && !mounted) setMounted(true);
  useEffect(() => {
    if (active) return;
    const timer = setTimeout(() => setMounted(false), FADE_OUT_MS + 50);
    return () => clearTimeout(timer);
  }, [active]);
  // Mounted while already at work (Suche opens the thread mid-answer): no second fade-in.
  const [startsLit] = useState(active);
  return mounted ? <Glow active={active} startsLit={startsLit} /> : null;
}

function Glow({ active, startsLit }: { active: boolean; startsLit: boolean }) {
  const { isDark } = useTheme();
  const { width, height: windowHeight } = useContentDimensions();
  const reducedMotion = useReducedMotion();
  const height = Math.round(Math.min(440, windowHeight * 0.46));
  const layers = isDark ? DARK : LIGHT;

  const shown = useSharedValue(startsLit ? 1 : 0);
  useEffect(() => {
    shown.set(withTiming(active ? 1 : 0, { duration: active ? FADE_IN_MS : FADE_OUT_MS }));
  }, [active, shown]);

  // Starts from the wall clock, so the colours carry on when one page hands over to the next.
  const [start] = useState(() => (Date.now() % CYCLE_MS) / CYCLE_MS);
  const phase = useSharedValue(start);
  useEffect(() => {
    if (reducedMotion) return;
    phase.set(start);
    phase.set(withRepeat(withTiming(start + 1, { duration: CYCLE_MS, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(phase);
  }, [phase, reducedMotion, start]);

  // Whole multiples of the cycle only: anything else would jump when it repeats.
  const glowStyle = useAnimatedStyle(() => ({
    opacity: STRENGTH * shown.get(),
    transform: [{ scaleY: (0.7 + 0.3 * shown.get()) * (0.93 + 0.07 * Math.sin(TAU * 2 * phase.get())) }],
  }));
  const aStyle = useAnimatedStyle(() => ({ opacity: 0.6 + 0.4 * Math.sin(TAU * phase.get()) }));
  const bStyle = useAnimatedStyle(() => ({ opacity: 0.6 - 0.4 * Math.sin(TAU * phase.get()) }));
  const foldsStyle = useAnimatedStyle(() => ({
    opacity: 0.7 + 0.3 * Math.sin(TAU * 2 * phase.get() + 1),
    transform: [
      { translateX: width * 0.07 * Math.sin(TAU * phase.get()) },
      { scaleY: 1 + 0.12 * Math.sin(TAU * phase.get() + 2) },
    ],
  }));

  const size = { width, height };
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.glow, { height }, glowStyle]}
    >
      <Animated.View style={[styles.layer, aStyle]}>
        <Image source={layers.a} style={size} resizeMode="stretch" fadeDuration={0} />
      </Animated.View>
      <Animated.View style={[styles.layer, bStyle]}>
        <Image source={layers.b} style={size} resizeMode="stretch" fadeDuration={0} />
      </Animated.View>
      <Animated.View style={[styles.layer, foldsStyle]}>
        <Image source={layers.folds} style={size} resizeMode="stretch" fadeDuration={0} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  glow: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden', transformOrigin: 'bottom' },
  layer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, transformOrigin: 'bottom' },
});

export default WorkingGlow;
