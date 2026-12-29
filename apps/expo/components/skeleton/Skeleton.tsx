/**
 * Skeleton primitives. ONE soft light sweeps left to right across the whole screen, slightly
 * tilted, through every bone at once (Uber / Facebook look, Max 2026-12-29; before it ran top to
 * bottom).
 *
 *   <SkeletonScope>            groups bones (layout only)
 *     <Bone style={…} />       a block; the light is offset by the bone's own window position,
 *     <Bone width="60%" height={14} />   so all bones are lit by the same sweep
 *   </SkeletonScope>
 *
 * The clock is module-wide: a skeleton that replaces another one (section shell → screen) goes on
 * at the same point of the same sweep. It runs on the UI thread, so it stays smooth while JS
 * builds the page, and only while bones are mounted. Reduced motion: still blocks.
 */
import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { StyleSheet, Text, View, useWindowDimensions, type DimensionValue, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import type { ViewInstance } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  cancelAnimation,
  makeMutable,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';
import { SWEEP_BAND, SWEEP_MS, SWEEP_TILT_DEG, sweepOffset } from '@/lib/skeleton-sweep';

const AnimatedGradient = Animated.createAnimatedComponent(LinearGradient);

const clock = makeMutable(0);
let mounted = 0;

function runClock(): () => void {
  mounted += 1;
  if (mounted === 1) {
    clock.value = 0;
    clock.value = withRepeat(withTiming(1, { duration: SWEEP_MS, easing: Easing.linear }), -1, false);
  }
  return () => {
    mounted -= 1;
    if (mounted > 0) return;
    // Another skeleton may mount in the same commit: only stop when none did.
    setTimeout(() => {
      if (mounted === 0) cancelAnimation(clock);
    }, 0);
  };
}

/** Groups bones. The light needs no provider; this is a plain View. */
export function SkeletonScope({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={style}>{children}</View>;
}

type BoneProps = {
  width?: DimensionValue;
  height?: DimensionValue;
  radius?: number;
  style?: StyleProp<ViewStyle>;
  /** Block and light colours, for surfaces outside the app theme (chat tokens). */
  color?: string;
  highlight?: string;
  /** Sizing content (e.g. invisible text so a bone takes a real line height). */
  children?: React.ReactNode;
};

/** A skeleton block lit by the screen-wide sweep. */
export function Bone({ width, height, radius = 8, style, color, highlight, children }: BoneProps) {
  const { colors, isDark } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const x = useSharedValue(0);
  // Window y of the bone's centre: lower bones are lit a little later (the tilt).
  const centerY = useSharedValue(0);
  const ref = useRef<ViewInstance>(null);

  useEffect(runClock, []);

  const measure = () => {
    ref.current?.measureInWindow?.((wx, wy, _w, h) => {
      x.value = wx;
      centerY.value = wy + h / 2;
    });
  };
  // Before the first paint, so the light never starts at the wrong place.
  useLayoutEffect(measure, []); // eslint-disable-line react-hooks/exhaustive-deps

  const bandStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [
        { translateX: sweepOffset(clock.value, x.value, centerY.value, windowWidth, windowHeight) },
        { rotate: `${SWEEP_TILT_DEG}deg` },
      ],
    };
  }, [windowWidth, windowHeight]);

  const light = highlight ?? (isDark ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.75)');

  return (
    <View
      ref={ref}
      onLayout={measure}
      style={[styles.bone, { borderRadius: radius, backgroundColor: color ?? colors.skeleton }, width !== undefined && { width }, height !== undefined && { height }, style]}
    >
      {children}
      <AnimatedGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0)', light, 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={[styles.band, bandStyle]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bone: { overflow: 'hidden' },
  // Taller than the bone: the tilt must not show the band's ends.
  band: { position: 'absolute', left: 0, top: -40, bottom: -40, width: SWEEP_BAND },
  // opacity, not color: 'transparent' (Android still painted the text black — Max 2026-11-21).
  ghostText: { opacity: 0 },
});

/**
 * A bone exactly as tall as the real text it stands in for: it holds an invisible copy of that
 * text style, so line height and font metrics match by construction (no jump when content lands).
 */
export function TextBone({
  textStyle,
  width,
  lines = 1,
  radius = 6,
  style,
}: {
  textStyle: StyleProp<TextStyle>;
  width: DimensionValue;
  lines?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Bone width={width} radius={radius} style={style}>
      <Text style={[textStyle, styles.ghostText]} numberOfLines={lines} accessible={false}>
        {Array.from({ length: lines }, () => 'Ag').join('\n')}
      </Text>
    </Bone>
  );
}
