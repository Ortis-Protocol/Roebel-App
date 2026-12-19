import React, { useRef } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import type { useLiveDictation } from '@/hooks/useLiveDictation';
import { VoiceGlow } from './VoiceGlow';
import { useTheme } from '@/context/ThemeContext';
import { chatFont, useChatTokens } from './tokens';

export type VoiceScreenProps = {
  voice: ReturnType<typeof useLiveDictation>;
  /** Who is listening, shown bottom left. */
  agentName: string;
};

/**
 * Voice input over the whole screen, in the app's theme (libraries.dev/voice): only the spoken
 * words, the controls and the light that follows the voice.
 */
export function VoiceScreen({ voice, agentName }: VoiceScreenProps) {
  const t = useChatTokens();
  const { isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const glass = { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.6)', borderColor: t.optionBorder };
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const { phase, text, unreachable } = voice;
  const listening = phase === 'listening';

  return (
    <Modal
      visible={phase !== 'idle'}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={voice.cancel}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={[styles.page, { backgroundColor: t.background }]}>
        <VoiceGlow mode={listening ? 'listening' : 'thinking'} level={voice.level} dark={isDark} />

        <View style={[styles.words, { paddingTop: insets.top + 24 }]}>
          <ScrollView
            ref={scroll}
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
          >
            <Text accessibilityLiveRegion="polite" style={[styles.text, { color: text ? t.textPrimary : t.textSecondary }]}>
              {text ||
                (!listening
                  ? 'Einen Moment …'
                  : unreachable
                    ? 'Die Spracherkennung ist gerade nicht erreichbar.'
                    : 'Ich höre zu …')}
            </Text>
          </ScrollView>
        </View>

        <View style={[styles.controls, { paddingBottom: insets.bottom + 56 }]}>
          <View style={[styles.agent, glass]}>
            <Text numberOfLines={1} style={[styles.agentText, { color: t.textPrimary }]}>
              {agentName}
            </Text>
          </View>
          <View style={styles.buttons}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fertig und senden"
              disabled={!listening}
              hitSlop={6}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                void voice.finish();
              }}
              style={({ pressed }) => [
                styles.round,
                glass,
                listening && text ? { backgroundColor: t.primaryButton, borderColor: t.primaryButton } : null,
                { opacity: pressed || !listening ? 0.5 : 1 },
              ]}
            >
              {text ? (
                <Feather name="arrow-up" size={22} color={listening ? t.primaryButtonText : t.icon} />
              ) : (
                <Ionicons name="mic-outline" size={22} color={t.icon} />
              )}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Abbrechen"
              hitSlop={6}
              onPress={voice.cancel}
              style={({ pressed }) => [styles.round, glass, { opacity: pressed ? 0.5 : 1 }]}
            >
              <Feather name="x" size={22} color={t.icon} />
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  words: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 32 },
  scroll: { flexGrow: 0 },
  scrollContent: { paddingBottom: 56 },
  text: {
    fontFamily: chatFont.regular,
    fontSize: 22,
    lineHeight: 31,
    textAlign: 'center',
  },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 32 },
  agent: { borderWidth: 1, height: 46, borderRadius: 23, paddingHorizontal: 20, justifyContent: 'center', flexShrink: 1 },
  agentText: { fontFamily: chatFont.medium, fontSize: 15 },
  buttons: { flexDirection: 'row', gap: 18 },
  round: { borderWidth: 1, width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
});

export default VoiceScreen;
