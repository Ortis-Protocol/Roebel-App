/**
 * "Dein Konto ist bereit.": the success moment after a NEW passkey account was created on the
 * welcome screen. Pushed once by UserContext (the deferred-wizard branch), over home; "Zur App"
 * and every back gesture just close it. The 12-word path has its own ready step in words-signup.
 */
import React, { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { BigButton, passkeyStyles } from '@/components/passkey/PasskeyUi';
import ReadyCard from '@/components/passkey/ReadyCard';
import { haptic } from '@/lib/haptics';

const NEXT: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: 'finger-print-outline', text: 'Du meldest dich mit Fingerabdruck oder Gesicht an, ohne Passwort.' },
  { icon: 'people-outline', text: 'Richte in den Einstellungen Vertrauenspersonen ein, damit du dein Konto auf einem neuen Handy zurückholen kannst.' },
];

export default function PasskeyReadyScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  useEffect(() => {
    haptic.success();
  }, []);

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/' as any);
  };

  return (
    <SafeAreaView style={[passkeyStyles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Dein Konto ist bereit.</Text>
        <ReadyCard name="Ortis Konto" badge="Mit Passkey gesichert" />
        <View style={styles.next}>
          {NEXT.map((n) => (
            <View key={n.icon} style={styles.row}>
              <Ionicons name={n.icon} size={22} color={colors.textPrimary} />
              <Text style={[styles.rowText, { color: colors.textSecondary }]}>{n.text}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <BigButton label="Zur App" onPress={close} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingTop: 76, paddingBottom: 32, gap: 16 },
  title: { fontFamily: fontFamily.heading, fontSize: 32, lineHeight: 36, textAlign: 'center' },
  next: { marginTop: 8, gap: 16 },
  row: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  rowText: { flex: 1, fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 21 },
  footer: { paddingHorizontal: 24, paddingTop: 8 },
});
