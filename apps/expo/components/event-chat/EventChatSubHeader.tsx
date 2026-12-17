import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassCircleButton } from '@/components/chat/GlassCircleButton';
import { chatFont, chatSize, useChatTokens } from '@/components/chat/tokens';
import { useGoBack } from '@/hooks/useGoBack';

/** Header of the chat's photo and people lists. */
export default function EventChatSubHeader({ title }: { title: string }) {
  const t = useChatTokens();
  const insets = useSafeAreaInsets();
  const goBack = useGoBack();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
      <GlassCircleButton accessibilityLabel="Zurück" onPress={goBack}>
        <Feather name="chevron-left" size={26} color={t.icon} />
      </GlassCircleButton>
      <Text style={[styles.title, { color: t.textPrimary }]} accessibilityRole="header">{title}</Text>
      <View style={styles.spacer} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: chatSize.controlInset, paddingBottom: 12 },
  title: { flex: 1, textAlign: 'center', fontFamily: chatFont.semiBold, fontSize: 18 },
  spacer: { width: chatSize.control },
});
