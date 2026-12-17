/**
 * Input — the shared text field.
 *
 *  - Focus: the border eases to the text colour in 150 ms (keeps ≥ 3:1
 *    contrast against the field in every theme).
 *  - Clear button: cross-fades and scales in from 0.85 once there is text.
 *  - Error: the message slides in under the field; each NEW error shakes the
 *    field once (6 px) and fires the error haptic. Reduced motion: no shake.
 *  - Hit targets ≥ 44 pt; the label is a real label (accessibilityLabel).
 */
import React, { useEffect, useRef, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { fontFamily } from "@/constants/theme";
import { MOTION_DISTANCE, MOTION_TIMING } from "@/constants/motion";
import { haptic } from "@/lib/haptics";

export type InputProps = TextInputProps & {
  label?: string;
  /** Error message; a new non-empty value shakes the field once. */
  error?: string | null;
  hint?: string;
  /** Show a clear (×) button while there is text. Default true. */
  clearable?: boolean;
  leading?: React.ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  ref?: React.Ref<React.ComponentRef<typeof TextInput>>;
};

export function Input({
    ref,
    label,
    error,
    hint,
    clearable = true,
    leading,
    containerStyle,
    value,
    onChangeText,
    onFocus,
    onBlur,
    editable = true,
    style,
    ...rest
}: InputProps) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const focus = useSharedValue(0);
  const shake = useSharedValue(0);
  const showClear = useSharedValue(0);
  const [focused, setFocused] = useState(false);
  const hasError = !!error;

  const hasText = !!value && value.length > 0;
  useEffect(() => {
    showClear.set(withTiming(hasText && focused ? 1 : 0, MOTION_TIMING.press));
  }, [hasText, focused, showClear]);

  const lastError = useRef(error);
  useEffect(() => {
    const prev = lastError.current;
    lastError.current = error;
    if (!error || error === prev) return;
    haptic.error();
    if (reducedMotion) return;
    const step = { duration: 45 };
    const a = MOTION_DISTANCE.shake;
    shake.set(
      withSequence(
        withTiming(-a, step),
        withTiming(a, step),
        withTiming(-a * 0.6, step),
        withTiming(a * 0.6, step),
        withTiming(0, step)
      )
    );
  }, [error, reducedMotion, shake]);

  const idleBorder = colors.border;
  const focusBorder = hasError ? colors.error : colors.textPrimary;
  const fieldStyle = useAnimatedStyle(() => ({
    borderColor: hasError
      ? focusBorder
      : interpolateColor(focus.get(), [0, 1], [idleBorder, focusBorder]),
    transform: [{ translateX: shake.get() }],
  }));
  const clearStyle = useAnimatedStyle(() => {
    const v = showClear.get();
    return {
      opacity: v,
      transform: [{ scale: reducedMotion ? 1 : 0.85 + 0.15 * v }],
    };
  });

  return (
    <View style={containerStyle}>
      {label ? (
        <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>
      ) : null}
      <Animated.View
        style={[
          styles.field,
          { backgroundColor: editable ? colors.surface : colors.disabled },
          fieldStyle,
        ]}
      >
        {leading}
        <TextInput
          ref={ref}
          value={value}
          onChangeText={onChangeText}
          editable={editable}
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel={rest.accessibilityLabel ?? label}
          accessibilityHint={error ?? hint}
          onFocus={(e) => {
            setFocused(true);
            focus.set(withTiming(1, MOTION_TIMING.press));
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            focus.set(withTiming(0, MOTION_TIMING.press));
            onBlur?.(e);
          }}
          style={[styles.input, { color: colors.textPrimary }, style]}
          {...rest}
        />
        {clearable ? (
          <Animated.View style={clearStyle} pointerEvents={hasText && focused ? "auto" : "none"}>
            <Pressable
              onPress={() => onChangeText?.("")}
              hitSlop={10}
              style={styles.clear}
              accessibilityRole="button"
              accessibilityLabel="Eingabe löschen"
            >
              <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
            </Pressable>
          </Animated.View>
        ) : null}
      </Animated.View>
      {error || hint ? (
        <Text
          accessibilityLiveRegion={error ? "polite" : "none"}
          style={[styles.message, { color: error ? colors.error : colors.textSecondary }]}
        >
          {error || hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: fontFamily.medium, fontSize: 13, marginBottom: 6 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingLeft: 14,
    paddingRight: 6,
    gap: 8,
  },
  input: {
    flex: 1,
    fontFamily: fontFamily.regular,
    fontSize: 16,
    paddingVertical: 12,
  },
  clear: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  message: { fontFamily: fontFamily.regular, fontSize: 13, marginTop: 6 },
});

export default Input;
