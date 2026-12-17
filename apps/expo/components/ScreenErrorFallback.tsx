import React, { useEffect } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter, type ErrorBoundaryProps } from 'expo-router';
import * as Sentry from '@sentry/react-native';
import { useTheme } from '@/context/ThemeContext';

/**
 * Shown in place of ONE crashed screen (root stack `unstable_screenErrorBoundary`, app/_layout.tsx).
 * The navigator, the session and every other screen stay alive, so "Zurück" leaves the broken
 * screen. Errors above the navigator still reach components/ErrorBoundary.tsx.
 */
export default function ScreenErrorFallback({ error, retry }: ErrorBoundaryProps) {
  const { colors } = useTheme();
  const router = useRouter();

  useEffect(() => {
    // Sentry only sends after the crash consent (lib/sentry-init.ts); the console always reaches adb logcat.
    Sentry.captureException(error);
    console.error('Screen crashed:', error?.message ?? error, error?.stack ?? '');
  }, [error]);

  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Image source={require('@/assets/illustration/mecky/not_found.png')} style={styles.image} resizeMode="contain" />
      <Text style={[styles.title, { color: colors.textPrimary }]}>Diese Seite konnte nicht geladen werden</Text>
      <Text style={[styles.message, { color: colors.textSecondary }]}>Der Rest der App funktioniert weiter.</Text>
      {__DEV__ && <Text style={[styles.message, { color: colors.error }]}>{error.message}</Text>}
      <Pressable
        style={[styles.button, { backgroundColor: colors.primary }]}
        onPress={() => void retry()}
        accessibilityRole="button"
      >
        <Text style={[styles.buttonText, { color: colors.textInverted }]}>Erneut versuchen</Text>
      </Pressable>
      <Pressable style={styles.button} onPress={leave} accessibilityRole="button">
        <Text style={[styles.buttonText, { color: colors.textPrimary }]}>Zurück</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  image: { width: 160, height: 160, marginBottom: 16 },
  title: { fontSize: 20, fontFamily: 'MonaSansSemiCondensed-Bold', textAlign: 'center', marginBottom: 8 },
  message: { fontSize: 15, fontFamily: 'MonaSans-Regular', textAlign: 'center', marginBottom: 20 },
  button: { alignSelf: 'stretch', paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  buttonText: { fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
});
