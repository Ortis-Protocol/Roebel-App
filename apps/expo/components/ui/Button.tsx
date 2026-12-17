/**
 * Button — the shared tactile button.
 *
 *  - Press: scales to 0.96 (150 ms ease-out), springs back without bounce;
 *    never scales while disabled or busy. `static` opts out of the scale.
 *  - Status morph: idle → loading → success | error. The content cross-fades
 *    in place (label ↔ spinner ↔ check ↔ alert); success/error each fire
 *    their notification haptic once. Every state also changes icon + label,
 *    so motion is never the only cue.
 *  - Optical alignment: the side that carries an icon gets 2 px less padding.
 *  - Variants: primary (the ONE accent CTA per screen), secondary (bordered),
 *    ghost, destructive. No shadows — separation by fill and 1 px border.
 *  - Auto-width buttons glide to their new width when the label changes.
 */
import React, { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, { LinearTransition, useReducedMotion } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import PressableScale from "@/components/PressableScale";
import { Swap } from "@/components/ui/Swap";
import { useTheme } from "@/context/ThemeContext";
import { fontFamily } from "@/constants/theme";
import { MOTION_SCALE, MOTION_SPRING } from "@/constants/motion";
import { haptic } from "@/lib/haptics";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive";
export type ButtonStatus = "idle" | "loading" | "success" | "error";
export type ButtonSize = "md" | "lg";

export type ButtonProps = {
  title: string;
  onPress?: (e: GestureResponderEvent) => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  status?: ButtonStatus;
  /** Labels per status; default to `title` (loading shows only the spinner). */
  loadingTitle?: string;
  successTitle?: string;
  errorTitle?: string;
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  disabled?: boolean;
  /** Stretch to the parent width (default true). */
  fullWidth?: boolean;
  /** No press scale (e.g. inside an already moving surface). */
  static?: boolean;
  /** Press haptic. Defaults to `light`; `none` to silence. */
  haptic?: "light" | "medium" | "selection" | "none";
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  testID?: string;
};

const HEIGHT: Record<ButtonSize, number> = { md: 44, lg: 56 };
const PAD_X: Record<ButtonSize, number> = { md: 16, lg: 24 };
const FONT: Record<ButtonSize, number> = { md: 15, lg: 16 };
/** Optical nudge: the icon side needs less padding to look centred. */
const ICON_SIDE_NUDGE = 2;

const widthTransition = LinearTransition.springify()
  .duration(MOTION_SPRING.snappy.duration)
  .dampingRatio(1);

export function Button({
  title,
  onPress,
  variant = "primary",
  size = "lg",
  status = "idle",
  loadingTitle,
  successTitle,
  errorTitle,
  leadingIcon,
  trailingIcon,
  disabled = false,
  fullWidth = true,
  static: isStatic = false,
  haptic: pressHaptic = "light",
  style,
  accessibilityLabel,
  testID,
}: ButtonProps) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const busy = status === "loading";
  const inert = disabled || busy;

  // Outcome haptics fire once per transition into success / error.
  const lastStatus = useRef(status);
  useEffect(() => {
    if (lastStatus.current === status) return;
    lastStatus.current = status;
    if (status === "success") haptic.success();
    else if (status === "error") haptic.error();
  }, [status]);

  const palette = paletteFor(variant, colors);
  const fg = disabled ? colors.disabledText : palette.fg;
  const bg = disabled && variant !== "ghost" ? colors.disabled : palette.bg;

  const label =
    status === "loading"
      ? loadingTitle
      : status === "success"
        ? (successTitle ?? title)
        : status === "error"
          ? (errorTitle ?? title)
          : title;

  const icon =
    status === "loading" ? (
      <ActivityIndicator size="small" color={fg} />
    ) : status === "success" ? (
      <Ionicons name="checkmark" size={18} color={fg} />
    ) : status === "error" ? (
      <Ionicons name="alert-circle" size={18} color={fg} />
    ) : null;

  const lead = icon ?? leadingIcon ?? null;
  const trail = status === "idle" ? (trailingIcon ?? null) : null;
  const padX = PAD_X[size];

  return (
    <Animated.View
      layout={fullWidth || reducedMotion ? undefined : widthTransition}
      style={[fullWidth ? styles.full : styles.auto, style]}
    >
      <PressableScale
        onPress={onPress}
        disabled={inert}
        static={isStatic}
        scaleTo={MOTION_SCALE.press}
        haptic={pressHaptic}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
        accessibilityState={{ disabled: inert, busy }}
        testID={testID}
        style={[
          styles.base,
          {
            minHeight: HEIGHT[size],
            paddingLeft: lead ? padX - ICON_SIDE_NUDGE : padX,
            paddingRight: trail ? padX - ICON_SIDE_NUDGE : padX,
            backgroundColor: bg,
            borderColor: palette.border ?? "transparent",
            borderWidth: palette.border ? 1 : 0,
          },
        ]}
      >
        <Swap swapKey={status} kind="text">
          <View style={styles.row}>
            {lead}
            {label ? (
              <Text
                numberOfLines={1}
                style={[styles.label, { color: fg, fontSize: FONT[size] }]}
              >
                {label}
              </Text>
            ) : null}
            {trail}
          </View>
        </Swap>
      </PressableScale>
    </Animated.View>
  );
}

function paletteFor(
  variant: ButtonVariant,
  colors: ReturnType<typeof useTheme>["colors"]
): { bg: string; fg: string; border?: string } {
  switch (variant) {
    case "secondary":
      return { bg: colors.sheet, fg: colors.textPrimary, border: colors.borderSecondary };
    case "ghost":
      return { bg: "transparent", fg: colors.textPrimary };
    case "destructive":
      return { bg: colors.error, fg: colors.textInverted };
    default:
      return { bg: colors.primary, fg: colors.onPrimary };
  }
}

const styles = StyleSheet.create({
  full: { alignSelf: "stretch" },
  auto: { alignSelf: "flex-start" },
  base: {
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { fontFamily: fontFamily.heading, flexShrink: 1 },
});

export default Button;
