/**
 * AmountInput — Family-style amount entry with its own keypad (no system
 * keyboard, so no keyboard races inside trays).
 *
 *  - Every new digit / separator pops in (scale 0.8 → 1, 8 px rise, fade);
 *    existing characters keep their identity, so only the new one moves.
 *  - The amount scales down smoothly when it grows wider than its box, so it
 *    never wraps or clips.
 *  - A key above `max` is refused: horizontal shake, warning tint, warning
 *    haptic. Other refused keys (third decimal) get a light shake only.
 *  - Keypad keys tick with the selection haptic; long-press ⌫ clears.
 *
 * Editing rules live in lib/amount-input.ts (unit-tested).
 */
import React, { useCallback, useEffect, useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import PressableScale from "@/components/PressableScale";
import { useTheme } from "@/context/ThemeContext";
import { fontFamily } from "@/constants/theme";
import { MOTION_DISTANCE, MOTION_SPRING } from "@/constants/motion";
import { haptic } from "@/lib/haptics";
import {
  applyAmountKey,
  formatAmountDisplay,
  type AmountKey,
} from "@/lib/amount-input";

export type AmountInputProps = {
  /** Raw value: digits with at most one "," (e.g. "12,5"); "" = empty. */
  value: string;
  onChangeValue: (raw: string) => void;
  max?: number;
  decimals?: number;
  /** Shown after the number, e.g. "€" or "Münzen". */
  unit?: string;
  /** Small line under the amount, e.g. "Verfügbar: 120 Münzen". */
  caption?: string;
  /** Text for the caption while the last key went over `max`. */
  overMaxCaption?: string;
  /** Render the built-in keypad (default true). */
  keypad?: boolean;
  fontSize?: number;
  style?: StyleProp<ViewStyle>;
};

const KEYS: AmountKey[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "0", "back"];

export function AmountInput({
  value,
  onChangeValue,
  max,
  decimals = 2,
  unit,
  caption,
  overMaxCaption = "Mehr ist gerade nicht möglich",
  keypad = true,
  fontSize = 56,
  style,
}: AmountInputProps) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const shake = useSharedValue(0);
  const [overMax, setOverMax] = useState(false);

  useEffect(() => {
    if (!overMax) return undefined;
    const t = setTimeout(() => setOverMax(false), 1200);
    return () => clearTimeout(t);
  }, [overMax]);

  const runShake = useCallback(
    (amp: number) => {
      if (reducedMotion) return;
      const step = { duration: 45 };
      shake.set(
        withSequence(
          withTiming(-amp, step),
          withTiming(amp, step),
          withTiming(-amp * 0.6, step),
          withTiming(amp * 0.6, step),
          withTiming(0, step)
        )
      );
    },
    [reducedMotion, shake]
  );

  const press = useCallback(
    (key: AmountKey) => {
      const edit = applyAmountKey(value, key, { decimals, max });
      if (edit.kind === "ok") {
        haptic.selection();
        if (edit.value !== value) onChangeValue(edit.value);
        return;
      }
      if (edit.kind === "over-max") {
        haptic.warning();
        setOverMax(true);
        runShake(MOTION_DISTANCE.shake);
      } else {
        haptic.light();
        runShake(MOTION_DISTANCE.shake / 2);
      }
    },
    [value, decimals, max, onChangeValue, runShake]
  );

  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shake.get() }],
  }));

  const display = formatAmountDisplay(value);
  const amountColor = overMax
    ? colors.warning
    : value === ""
      ? colors.textTertiary
      : colors.textPrimary;

  return (
    <View style={[styles.root, style]}>
      <Animated.View style={shakeStyle}>
        <FitRow fontSize={fontSize}>
          <AmountChars
            display={display}
            color={amountColor}
            fontSize={fontSize}
            reducedMotion={reducedMotion}
          />
          {unit ? (
            <Text
              style={[
                styles.unit,
                { color: colors.textSecondary, fontSize: Math.round(fontSize * 0.45) },
              ]}
            >
              {" "}
              {unit}
            </Text>
          ) : null}
        </FitRow>
      </Animated.View>
      {caption || overMax ? (
        <Text
          style={[styles.caption, { color: overMax ? colors.warning : colors.textSecondary }]}
          accessibilityLiveRegion="polite"
        >
          {overMax ? overMaxCaption : caption}
        </Text>
      ) : null}
      {keypad ? <Keypad onKey={press} onClear={() => value && onChangeValue("")} /> : null}
    </View>
  );
}

/** Scales its single-line content down to fit the available width. */
function FitRow({ fontSize, children }: { fontSize: number; children: React.ReactNode }) {
  const [box, setBox] = useState(0);
  const [natural, setNatural] = useState(0);
  const scale = useSharedValue(1);

  useEffect(() => {
    const target = box > 0 && natural > box ? box / natural : 1;
    scale.set(withSpring(target, MOTION_SPRING.snappy));
  }, [box, natural, scale]);

  const scaled = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  return (
    <View
      style={[styles.fitBox, { height: Math.round(fontSize * 1.25) }]}
      onLayout={(e: LayoutChangeEvent) => setBox(e.nativeEvent.layout.width)}
    >
      <Animated.View
        style={[styles.fitRow, scaled]}
        onLayout={(e: LayoutChangeEvent) => setNatural(e.nativeEvent.layout.width)}
      >
        {children}
      </Animated.View>
    </View>
  );
}

/**
 * Digits keep their index among digits as identity, separators are keyed by
 * the digit they follow — so typing only mounts (and pops in) the new char.
 */
function AmountChars({
  display,
  color,
  fontSize,
  reducedMotion,
}: {
  display: string;
  color: string;
  fontSize: number;
  reducedMotion: boolean;
}) {
  const ready = useSharedValue(false);
  useEffect(() => {
    ready.set(true);
  }, [ready]);

  let digitIndex = 0;
  const parts = display.split("").map((ch) => {
    const isDigit = ch >= "0" && ch <= "9";
    const key = isDigit ? `d${digitIndex++}` : `s${digitIndex}${ch}`;
    return { ch, key };
  });

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={display}
      style={styles.chars}
    >
      {parts.map((p) => (
        <PopChar
          key={p.key}
          ch={p.ch}
          pop={ready}
          reducedMotion={reducedMotion}
          style={{ color, fontSize, lineHeight: Math.round(fontSize * 1.25) }}
        />
      ))}
    </View>
  );
}

function PopChar({
  ch,
  pop,
  reducedMotion,
  style,
}: {
  ch: string;
  /** True once the amount has rendered — later chars pop in. */
  pop: SharedValue<boolean>;
  reducedMotion: boolean;
  style: { color: string; fontSize: number; lineHeight: number };
}) {
  const p = useSharedValue(pop.get() && !reducedMotion ? 0 : 1);
  useEffect(() => {
    if (p.get() < 1) p.set(withSpring(1, MOTION_SPRING.snappy));
  }, [p]);
  const anim = useAnimatedStyle(() => {
    const v = p.get();
    return {
      opacity: Math.min(1, v * 1.5),
      transform: [{ translateY: (1 - v) * 8 }, { scale: 0.8 + 0.2 * v }],
    };
  });
  return (
    <Animated.Text
      importantForAccessibility="no"
      style={[styles.amount, style, anim]}
    >
      {ch}
    </Animated.Text>
  );
}

function Keypad({
  onKey,
  onClear,
}: {
  onKey: (k: AmountKey) => void;
  onClear: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.keypad}>
      {KEYS.map((k) => (
        <PressableScale
          key={k}
          style={styles.key}
          onPress={() => onKey(k)}
          onLongPress={k === "back" ? onClear : undefined}
          accessibilityRole="button"
          accessibilityLabel={k === "back" ? "Löschen" : k === "," ? "Komma" : k}
          accessibilityHint={k === "back" ? "Lange drücken löscht alles" : undefined}
        >
          {k === "back" ? (
            <Ionicons name="backspace-outline" size={26} color={colors.textPrimary} />
          ) : (
            <Text style={[styles.keyLabel, { color: colors.textPrimary }]}>{k}</Text>
          )}
        </PressableScale>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignSelf: "stretch", alignItems: "center" },
  fitBox: {
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  fitRow: { flexDirection: "row", alignItems: "baseline", flexShrink: 0 },
  chars: { flexDirection: "row", alignItems: "baseline" },
  amount: { fontFamily: fontFamily.heading, fontVariant: ["tabular-nums"] },
  unit: { fontFamily: fontFamily.semiBold },
  caption: {
    fontFamily: fontFamily.medium,
    fontSize: 14,
    marginTop: 6,
    textAlign: "center",
  },
  keypad: {
    alignSelf: "stretch",
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 24,
  },
  key: {
    width: "33.333%",
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
  },
  keyLabel: { fontFamily: fontFamily.semiBold, fontSize: 26 },
});

export default AmountInput;
