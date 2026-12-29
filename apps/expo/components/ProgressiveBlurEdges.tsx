/**
 * Blurs its children progressively toward the top and bottom edge, so a list
 * that scrolls under a floating header or composer goes soft before it
 * disappears instead of only fading.
 *
 * Android 13+ only, through the `blur(BlurRadiusSpec)` modifier of
 * `@expo/ui` (SDK 59): the children are hosted in a Compose `Box` whose own
 * content is blurred with a radius that changes along the vertical axis.
 * Everywhere else (iOS, web, Android 12 and older, a build without the
 * ExpoUI native module) the children render unchanged.
 *
 * The blur covers what this component wraps, not what lies behind it. A
 * SurfaceView inside (video, map) is not blurred.
 *
 * Not for content that needs pinch: the map lost its zoom inside this wrapper
 * (Pixel, 2026-12-29), even drawn into a texture view.
 */
import React, { useState } from 'react';
import { Platform, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { runOnJS, useAnimatedReaction, type SharedValue } from 'react-native-reanimated';

import { EDGE_BLUR_RADIUS, edgeBlurStops } from '@/lib/progressive-blur';

/**
 * `@expo/ui` resolves its native module at import time and throws when the
 * binary lacks it, so an OTA onto an older build must never reach the import.
 */
export const PROGRESSIVE_BLUR_SUPPORTED =
  Platform.OS === 'android' &&
  Number(Platform.Version) >= 33 &&
  requireOptionalNativeModule('ExpoUI') != null;

/**
 * The blur spec is a plain prop, so a fade runs as radius steps through React.
 * Only this component re-renders for a step: `children` stays the same element.
 */
const FADE_STEPS = 10;

export type ProgressiveBlurEdgesProps = {
  /** Height in dp of the blurred band at the top. 0 leaves the top sharp. */
  top?: number;
  /** Height in dp of the blurred band at the bottom. 0 leaves the bottom sharp. */
  bottom?: number;
  /** Radius in dp at the edge itself. */
  radius?: number;
  /** Fades the blur: 0 = full, 1 = none (then nothing is drawn offscreen either). */
  fadeOut?: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
  children: React.ReactElement;
};

export function ProgressiveBlurEdges({ top = 0, bottom = 0, radius = EDGE_BLUR_RADIUS, fadeOut, style, children }: ProgressiveBlurEdgesProps) {
  const [height, setHeight] = useState(0);
  const [step, setStep] = useState(FADE_STEPS);
  const fades = PROGRESSIVE_BLUR_SUPPORTED && (top > 0 || bottom > 0);
  useAnimatedReaction(
    () => (fades && fadeOut ? Math.round((1 - fadeOut.value) * FADE_STEPS) : FADE_STEPS),
    (next, previous) => {
      if (next !== previous) runOnJS(setStep)(next);
    },
    [fades, fadeOut],
  );

  if (!PROGRESSIVE_BLUR_SUPPORTED) return <View style={style}>{children}</View>;

  // Loaded here, not at the top of the file: see PROGRESSIVE_BLUR_SUPPORTED.
  const { Host, Box, RNHostView } = require('@expo/ui/jetpack-compose') as typeof import('@expo/ui/jetpack-compose');
  const { blur, fillMaxSize, BlurRadiusSpec } =
    require('@expo/ui/jetpack-compose/modifiers') as typeof import('@expo/ui/jetpack-compose/modifiers');

  const stops = edgeBlurStops(height, top, bottom, (radius * step) / FADE_STEPS);
  const onLayout = (e: LayoutChangeEvent) => setHeight(Math.round(e.nativeEvent.layout.height));

  return (
    <View style={style} onLayout={onLayout}>
      {/* The tree keeps one shape whether or not a blur is set, so the children never remount. */}
      <Host style={styles.fill} ignoreSafeAreaKeyboardInsets>
        <Box modifiers={stops ? [fillMaxSize(), blur(BlurRadiusSpec.verticalGradient(stops))] : [fillMaxSize()]}>
          {/* Takes the size Compose gives it and reports that size back to Yoga. */}
          <RNHostView>
            <View style={styles.fill}>{children}</View>
          </RNHostView>
        </Box>
      </Host>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});

export default ProgressiveBlurEdges;
