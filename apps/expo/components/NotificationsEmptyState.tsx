import React from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { BlackPillButton } from '@/components/chat/BlackPillButton';
import { useNotificationsContext } from '@/context/NotificationsContext';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';

const ILLUSTRATION = require('@/assets/illustration/onboarding/bell.png');

/**
 * Empty activity inbox: the golden bell in the textured flat style. One CTA,
 * only while push is off: turn notifications on (falls back to system settings).
 */
export function NotificationsEmptyState({ title, subtitle }: { title: string; subtitle: string }) {
  const { colors } = useTheme();
  const { permissionStatus, requestPermission } = useNotificationsContext();
  const pushOff = permissionStatus !== 'granted';

  const enablePush = async () => {
    const ok = await requestPermission();
    if (!ok) Linking.openSettings().catch(() => {});
  };

  return (
    <View style={styles.wrap}>
      <Image
        source={ILLUSTRATION}
        style={styles.illustration}
        contentFit="contain"
        accessibilityIgnoresInvertColors
        accessible={false}
      />
      <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
      <Text style={[styles.body, { color: colors.textSecondary }]}>
        {pushOff ? `${subtitle}. Mit Push-Mitteilungen verpasst du nichts.` : `${subtitle}.`}
      </Text>
      {pushOff ? (
        <BlackPillButton label="Push-Mitteilungen aktivieren" onPress={enablePush} style={styles.cta} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', paddingHorizontal: 32, paddingTop: 36, paddingBottom: 24 },
  illustration: { width: 180, height: 180, marginBottom: 20 },
  title: {
    fontSize: 22,
    fontFamily: fontFamily.bold,
    letterSpacing: -0.4,
    textAlign: 'center',
    marginBottom: 8,
  },
  body: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: fontFamily.regular,
    textAlign: 'center',
    maxWidth: 320,
  },
  cta: { marginTop: 28 },
});

export default NotificationsEmptyState;
