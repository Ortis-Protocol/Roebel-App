import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { ArrowLeftIcon } from '@/components/Icons';
import GlassIconButton from '@/components/GlassIconButton';
import InlineErrorBoundary from '@/components/InlineErrorBoundary';
import MenuItemDetailBody from '@/components/menu/MenuItemDetailBody';

/**
 * Full-screen dish page for deep links and pushes from outside the restaurant page. On the
 * restaurant page itself dishes open in MenuItemSheet (same body) over the shrunken page.
 */
export default function MenuItemDetailScreen() {
  const router = useRouter();
  const { id: accountId, itemId } = useLocalSearchParams<{ id: string; itemId: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 48 }} showsVerticalScrollIndicator={false}>
        <InlineErrorBoundary label="menu-item-detail">
          <MenuItemDetailBody
            key={itemId}
            itemId={itemId}
            photoTopInset={insets.top}
            onOpenItem={(rel) => router.replace(`/account/${accountId}/menu/${rel.id}` as any)}
          />
        </InlineErrorBoundary>
      </ScrollView>
      <View style={[styles.back, { top: insets.top + 8 }]}>
        <GlassIconButton onPress={() => router.back()} accessibilityLabel="Zurück">
          <ArrowLeftIcon size={22} color={colors.textPrimary} />
        </GlassIconButton>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  back: { position: 'absolute', left: 16 },
});
