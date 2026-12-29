// Shared frame and buttons of the two entry screens (claim, public profile).
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Stack } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { useGoBack } from '@/hooks/useGoBack';
import { fontFamily } from '@/constants/theme';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';

export function ListingScreen({ title, children }: { title: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  const goBack = useGoBack();
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={goBack} style={styles.side} hitSlop={8} accessibilityRole="button" accessibilityLabel="Zurück">
          <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]} numberOfLines={1}>{title}</Text>
        <View style={styles.side} />
      </View>
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" enableOnAndroid extraScrollHeight={80}>
        {children}
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}

type ActionProps = { label: string; onPress: () => void; busy?: boolean; disabled?: boolean };

export function PrimaryAction({ label, onPress, busy, disabled }: ActionProps) {
  const { colors } = useTheme();
  const off = busy || disabled;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: off ? 0.5 : pressed ? 0.85 : 1 }]}
    >
      {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={[styles.primaryLabel, { color: colors.onPrimary }]}>{label}</Text>}
    </Pressable>
  );
}

export function TextAction({ label, onPress, disabled, danger }: ActionProps & { danger?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [styles.textAction, (pressed || disabled) && { opacity: 0.5 }]}>
      <Text style={[styles.textLabel, { color: danger ? colors.error : colors.textPrimary }]}>{label}</Text>
    </Pressable>
  );
}

export function Body({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return <Text style={[styles.body, { color: colors.textSecondary }]}>{children}</Text>;
}

export function Heading({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  side: { width: 40, height: 40, justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontFamily: fontFamily.semiBold },
  content: { padding: 16, paddingBottom: 48, gap: 12 },
  primary: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, marginTop: 4 },
  primaryLabel: { fontSize: 15, fontFamily: fontFamily.semiBold },
  textAction: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  textLabel: { fontSize: 14, fontFamily: fontFamily.medium },
  body: { fontSize: 14, lineHeight: 20, fontFamily: fontFamily.regular },
  heading: { fontSize: 17, fontFamily: fontFamily.semiBold, marginTop: 8 },
});
