import React, { useEffect, useState } from 'react';
import { Animated, Appearance, Easing, StyleSheet } from 'react-native';

import { OrtisMark } from '@/components/brand/OrtisMark';

// Native splash: 200 dp image in which the mark takes 60 % (scripts/build-ortis-icons.cjs).
const MARK_SIZE = 200 * 0.6;

/**
 * AnimatedSplash — the Ortis signpost fades onto the app, on top of the native expo-splash-screen.
 *
 * The first frame equals the native splash (black signpost on white; white on black when the
 * system is dark, see expo-splash-screen in app.config.ts), so the hand-off is invisible. Then
 * the mark grows slightly while the whole cover fades out.
 *
 * The app underneath is already mounted, so nothing waits on this; ~400 ms in total. `onFinish`
 * fires when the cover is gone so the parent can unmount the overlay.
 */
export default function AnimatedSplash({ onFinish }: { onFinish: () => void }) {
  // The native splash follows the system, not the theme chosen in the app.
  const [dark] = useState(() => Appearance.getColorScheme() === 'dark');
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: 320,
      delay: 80,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) onFinish();
    });
  }, [progress, onFinish]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.overlay,
        { backgroundColor: dark ? '#000000' : '#FFFFFF', opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) },
      ]}
    >
      <Animated.View
        style={{ transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }] }}
      >
        <OrtisMark size={MARK_SIZE} color={dark ? '#FFFFFF' : '#000000'} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
