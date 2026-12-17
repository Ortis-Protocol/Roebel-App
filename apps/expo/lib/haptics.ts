/**
 * Haptic grammar — one vocabulary for the whole app.
 *
 *  - selection: tab switch, segmented control, picker tick, keypad digit
 *  - light:     button press, chip toggle, tray step advance
 *  - medium:    primary confirm, drag threshold snap, long-press trigger
 *  - success / warning / error: outcome of a transaction, vote or form
 *
 * No-op on web; never throws (haptics are decoration, not logic).
 */
import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

const enabled = Platform.OS !== "web";
const ignore = () => {};

export const haptic = {
  selection() {
    if (enabled) Haptics.selectionAsync().catch(ignore);
  },
  light() {
    if (enabled)
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(ignore);
  },
  medium() {
    if (enabled)
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(ignore);
  },
  success() {
    if (enabled)
      Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(ignore);
  },
  warning() {
    if (enabled)
      Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning
      ).catch(ignore);
  },
  error() {
    if (enabled)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        ignore
      );
  },
} as const;

export type HapticKind = keyof typeof haptic;
