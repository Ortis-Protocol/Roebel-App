/**
 * Swap — cross-fades content in place when `swapKey` changes.
 *
 *  - `text`: the old content leaves 4 px upward while the new one rises 4 px
 *    into place (Family "Analyzing → Safe" feel). 180 ms ease-out.
 *  - `icon`: the old icon shrinks to 0.25 and fades, the new one grows from
 *    0.25 (copy → check, eye → eye-off). Zero-bounce 300 ms spring.
 *
 * Deliberately NOT keyed `entering`/`exiting` layout animations: those
 * crashed Reanimated on Android when a key changed several times a second
 * (see components/onboarding/SwapFade.tsx). Here both layers are plain views
 * driven by one shared progress value; a rapid change simply restarts it.
 *
 * The first render never animates. Under reduced motion the layers only
 * cross-fade (no travel, no scale).
 */
import React, { useEffect, useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import {
  MOTION_DISTANCE,
  MOTION_DURATION,
  MOTION_SCALE,
  MOTION_SPRING,
  MOTION_TIMING,
} from "@/constants/motion";

type Layer = { key: string; node: React.ReactNode };
type SwapState = { key: string; node: React.ReactNode; prev: Layer | null };

export type SwapProps = {
  swapKey: string;
  kind?: "text" | "icon";
  /** Where the outgoing layer sits while it fades (it is laid out absolutely). */
  align?: "center" | "start" | "end";
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
};

export function Swap({
  swapKey,
  kind = "text",
  align = "center",
  style,
  children,
}: SwapProps) {
  const reducedMotion = useReducedMotion();
  const [state, setState] = useState<SwapState>({
    key: swapKey,
    node: children,
    prev: null,
  });

  // Derive layers during render (no effect round-trip, no flash of new content).
  let current = state;
  if (state.key !== swapKey) {
    current = {
      key: swapKey,
      node: children,
      prev: { key: state.key, node: state.node },
    };
    setState(current);
  } else if (state.node !== children) {
    current = { ...state, node: children };
    setState(current);
  }

  const progress = useSharedValue(1);
  const prevKey = current.prev?.key ?? null;

  useEffect(() => {
    if (prevKey === null) return undefined;
    progress.set(0);
    if (reducedMotion) {
      progress.set(
        withTiming(1, { ...MOTION_TIMING.reduced, reduceMotion: ReduceMotion.Never })
      );
    } else if (kind === "icon") {
      progress.set(withSpring(1, MOTION_SPRING.snappy));
    } else {
      progress.set(withTiming(1, MOTION_TIMING.swap));
    }
    const settle =
      (reducedMotion ? MOTION_DURATION.reduced : MOTION_SPRING.snappy.duration) + 80;
    const t = setTimeout(() => {
      setState((s) => (s.prev?.key === prevKey ? { ...s, prev: null } : s));
    }, settle);
    return () => clearTimeout(t);
  }, [swapKey, prevKey, kind, reducedMotion, progress]);

  const inStyle = useAnimatedStyle(() => {
    const p = progress.get();
    if (reducedMotion) return { opacity: p, transform: [] };
    if (kind === "icon") {
      const s = MOTION_SCALE.iconSwap + (1 - MOTION_SCALE.iconSwap) * p;
      return { opacity: p, transform: [{ scale: s }] };
    }
    return {
      opacity: p,
      transform: [{ translateY: (1 - p) * MOTION_DISTANCE.textSwap }],
    };
  });

  const outStyle = useAnimatedStyle(() => {
    const p = progress.get();
    // The outgoing layer is gone by the time the incoming one is half in.
    const o = Math.max(0, 1 - p * 2);
    if (reducedMotion) return { opacity: o, transform: [] };
    if (kind === "icon") {
      const s = 1 - (1 - MOTION_SCALE.iconSwap) * p;
      return { opacity: o, transform: [{ scale: s }] };
    }
    return {
      opacity: o,
      transform: [{ translateY: -p * MOTION_DISTANCE.textSwap }],
    };
  });

  const alignItems =
    align === "start" ? "flex-start" : align === "end" ? "flex-end" : "center";

  return (
    <View style={[styles.root, { alignItems }, style]}>
      <Animated.View style={inStyle}>{current.node}</Animated.View>
      {current.prev ? (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, styles.outLayer, { alignItems }, outStyle]}
        >
          {current.prev.node}
        </Animated.View>
      ) : null}
    </View>
  );
}

/** A text label that morphs in place when it changes. */
export function AnimatedLabel({
  children,
  style,
  numberOfLines = 1,
  align = "center",
  containerStyle,
}: {
  children: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  align?: SwapProps["align"];
  containerStyle?: StyleProp<ViewStyle>;
}) {
  return (
    <Swap swapKey={children} kind="text" align={align} style={containerStyle}>
      <Text style={style} numberOfLines={numberOfLines}>
        {children}
      </Text>
    </Swap>
  );
}

/**
 * Cross-fades between icons for a binary or multi-state toggle. Pass a
 * stable `state` string and the icon to show for it.
 */
export function AnimatedIconSwap({
  state,
  children,
  style,
}: {
  state: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Swap swapKey={state} kind="icon" style={style}>
      {children}
    </Swap>
  );
}

const styles = StyleSheet.create({
  root: { justifyContent: "center" },
  outLayer: { justifyContent: "center" },
});
