import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  makeMutable,
  useAnimatedStyle,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

const SWEEP_DURATION_MS = 1300;
const SWEEP_WIDTH = 90;
/** Nested windows, each narrower: where they overlap the light is stronger, so its sides are soft. */
const WINDOW_INSETS = [0, 9, 18, 27, 36];

// One clock for all labels, so they shimmer in step. Runs only while a label is mounted.
const progress = makeMutable(0);
let subscribers = 0;

function subscribe() {
  subscribers += 1;
  if (subscribers === 1) {
    progress.value = 0;
    progress.value = withRepeat(
      withTiming(1, { duration: SWEEP_DURATION_MS, easing: Easing.inOut(Easing.ease) }),
      -1,
      false,
    );
  }
  return () => {
    subscribers = Math.max(0, subscribers - 1);
    if (subscribers === 0) cancelAnimation(progress);
  };
}

function sweepOffset(p: number, width: number): number {
  'worklet';
  return -SWEEP_WIDTH + p * (width + SWEEP_WIDTH);
}

export type ShimmerTextProps = {
  label: string;
  /** Resting colour, shown dimmed. */
  color: string;
  /** Colour of the letters while the light is on them. */
  highlight: string;
  /** Strength of the resting text. */
  restOpacity?: number;
  textStyle?: StyleProp<TextStyle>;
};

/**
 * One line of text with light running through its letters, and only the letters: a brighter copy of
 * the text is seen through a moving window, and moves against the window so it stays on the label.
 * No text mask, because the installed builds have no native module for one.
 */
export function ShimmerText({ label, color, highlight, restOpacity = 0.7, textStyle }: ShimmerTextProps) {
  const [width, setWidth] = useState(0);
  return (
    <View>
      <Text
        numberOfLines={1}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={[textStyle, { color, opacity: restOpacity }]}
      >
        {label}
      </Text>
      {width > 0 ? <Light label={label} width={width} color={highlight} textStyle={textStyle} /> : null}
    </View>
  );
}

function Light({ label, width, color, textStyle }: { label: string; width: number; color: string; textStyle?: StyleProp<TextStyle> }) {
  useEffect(() => subscribe(), []);
  const windowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: sweepOffset(progress.value, width) }],
  }));
  const holdStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -sweepOffset(progress.value, width) }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[styles.light, windowStyle]}>
      {WINDOW_INSETS.map((inset) => (
        <View key={inset} style={[styles.window, { left: inset, right: inset }]}>
          {/* One point wider than measured, so rounding never cuts the last letter to "…". */}
          <Animated.View style={[styles.hold, { left: -inset, width: width + 1 }, holdStyle]}>
            <Text numberOfLines={1} style={[textStyle, styles.copy, { color }]}>
              {label}
            </Text>
          </Animated.View>
        </View>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  light: { position: 'absolute', top: 0, bottom: 0, left: 0, width: SWEEP_WIDTH },
  window: { position: 'absolute', top: 0, bottom: 0, overflow: 'hidden' },
  hold: { position: 'absolute', top: 0 },
  copy: { opacity: 0.3 },
});
