/**
 * Keeps the native window colour equal to the app theme's page colour.
 *
 * Android blurs (expo-blur) clear every frame with the window background before drawing the
 * sampled content. That colour follows the SYSTEM light/dark setting, not the app theme, so the
 * blur shown when returning from a detail page went dark in a light app (and light in a dark one).
 */
import { processColor } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

type SystemUIModule = { setBackgroundColorAsync(color: unknown): Promise<void> };

export function syncWindowBackground(color: string): void {
  // Optional lookup: an OTA can land in a binary built without expo-system-ui.
  const systemUI = requireOptionalNativeModule<SystemUIModule>('ExpoSystemUI');
  systemUI?.setBackgroundColorAsync(processColor(color)).catch(() => {});
}
