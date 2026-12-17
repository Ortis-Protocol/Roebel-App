/**
 * AnimatedNumber — a rolling-digit counter for balances, Münzen counts and
 * tallies (NumberFlow-style odometer).
 *
 * Each digit is a column of 0–9 that springs (no bounce) to its value, so a
 * change rolls only the digits that changed. Slots are keyed from the RIGHT,
 * so 999 → 1.000 keeps the units column steady and a new column fades in on
 * the left. Separators and affixes are static text.
 *
 * No `entering`/`exiting` layout animations (Android crash risk on rapid
 * changes) and no per-frame React renders: one shared value per column.
 * Columns hold all ten digits, so the width stays stable even without
 * tabular figures. The first render never rolls. Under reduced motion the
 * digits jump to their value.
 *
 * Screen readers get the whole formatted string as one label.
 */
import React, { useEffect, useMemo } from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { MOTION_SPRING, MOTION_TIMING } from "@/constants/motion";

export type AnimatedNumberProps = {
  value: number;
  /** Intl options, e.g. { minimumFractionDigits: 2, maximumFractionDigits: 2 }. */
  format?: Intl.NumberFormatOptions;
  locale?: string;
  prefix?: string;
  suffix?: string;
  /** Text style; `fontSize` drives the column height. */
  style?: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function AnimatedNumber({
  value,
  format,
  locale = "de-DE",
  prefix = "",
  suffix = "",
  style,
  containerStyle,
  accessibilityLabel,
}: AnimatedNumberProps) {
  const formatted = useMemo(() => {
    try {
      return new Intl.NumberFormat(locale, format).format(value);
    } catch {
      return String(value);
    }
  }, [value, locale, format]);

  // Margins / padding belong to the whole number, not to every digit: inside a
  // column they would shift each stacked digit and break the roll maths.
  const {
    margin, marginTop, marginBottom, marginLeft, marginRight,
    marginHorizontal, marginVertical, padding, paddingTop, paddingBottom,
    paddingLeft, paddingRight, paddingHorizontal, paddingVertical,
    ...glyph
  } = StyleSheet.flatten(style) ?? {};
  const box: ViewStyle = {
    margin, marginTop, marginBottom, marginLeft, marginRight,
    marginHorizontal, marginVertical, padding, paddingTop, paddingBottom,
    paddingLeft, paddingRight, paddingHorizontal, paddingVertical,
  } as ViewStyle;
  const fontSize = typeof glyph.fontSize === "number" ? glyph.fontSize : 16;
  const lineHeight =
    typeof glyph.lineHeight === "number" ? glyph.lineHeight : Math.round(fontSize * 1.25);
  const textStyle: StyleProp<TextStyle> = [
    glyph,
    { lineHeight, fontVariant: ["tabular-nums"] },
  ];

  // Columns that mount after the first render (the number grew) fade in.
  const settled = useSharedValue(false);
  useEffect(() => {
    settled.set(true);
  }, [settled]);

  const chars = formatted.split("");
  const n = chars.length;

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel ?? `${prefix}${formatted}${suffix}`}
      style={[styles.row, box, containerStyle]}
    >
      {prefix ? <Text style={textStyle}>{prefix}</Text> : null}
      {chars.map((ch, i) => {
        const fromRight = n - i;
        return DIGITS.includes(ch) ? (
          <DigitColumn
            key={`d${fromRight}`}
            digit={Number(ch)}
            appear={settled}
            lineHeight={lineHeight}
            textStyle={textStyle}
          />
        ) : (
          <Text key={`s${fromRight}`} style={textStyle}>
            {ch}
          </Text>
        );
      })}
      {suffix ? <Text style={textStyle}>{suffix}</Text> : null}
    </View>
  );
}

function DigitColumn({
  digit,
  appear,
  lineHeight,
  textStyle,
}: {
  digit: number;
  appear: SharedValue<boolean>;
  lineHeight: number;
  textStyle: StyleProp<TextStyle>;
}) {
  const reducedMotion = useReducedMotion();
  const position = useSharedValue(digit);
  const opacity = useSharedValue(appear.get() ? 0 : 1);

  useEffect(() => {
    if (reducedMotion) position.set(digit);
    else position.set(withSpring(digit, MOTION_SPRING.snappy));
  }, [digit, reducedMotion, position]);

  useEffect(() => {
    if (opacity.get() < 1) opacity.set(withTiming(1, MOTION_TIMING.swap));
  }, [opacity]);

  const wheel = useAnimatedStyle(() => ({
    transform: [{ translateY: -position.get() * lineHeight }],
  }));
  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  return (
    <Animated.View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[{ height: lineHeight, overflow: "hidden" }, fade]}
    >
      <Animated.View style={wheel}>
        {DIGITS.map((d) => (
          <Text key={d} style={[textStyle, styles.digit]}>
            {d}
          </Text>
        ))}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start" },
  digit: { textAlign: "center" },
});

export default AnimatedNumber;
