import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/**
 * Shown on restaurant and business pages whose row was collected by an Ortis town agent
 * (status 'seeded'): the entry is not run by the owner, and where the facts come from.
 */
export default function SeededVenueNote({ sourceUrl }: { sourceUrl?: string | null }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.box, { backgroundColor: colors.surfaceSecondary }]}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>Automatisch erstellt</Text>
      <Text style={[styles.body, { color: colors.textSecondary }]}>
        Dieser Eintrag stammt aus öffentlichen Angaben und wird nicht vom Betrieb gepflegt. Angaben können veraltet sein.
      </Text>
      {sourceUrl ? (
        <Pressable
          onPress={() => Linking.openURL(sourceUrl)}
          hitSlop={8}
          accessibilityRole="link"
          accessibilityLabel={`Quelle öffnen: ${hostOf(sourceUrl)}`}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <Text style={[styles.source, { color: colors.textPrimary }]}>Quelle: {hostOf(sourceUrl)}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 12, padding: 12, gap: 4 },
  title: { fontSize: 14, fontFamily: fontFamily.semiBold },
  body: { fontSize: 13, lineHeight: 18, fontFamily: fontFamily.regular },
  source: { fontSize: 13, fontFamily: fontFamily.medium, textDecorationLine: 'underline', marginTop: 2 },
  pressed: { opacity: 0.6 },
});
