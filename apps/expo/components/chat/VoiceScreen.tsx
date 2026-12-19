import React, { useRef } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import type { useLiveDictation } from '@/hooks/useLiveDictation';
import { VoiceGlow } from './VoiceGlow';
import { chatFont } from './tokens';

export type VoiceScreenProps = {
  voice: ReturnType<typeof useLiveDictation>;
  /** Who is listening, shown bottom left. */
  agentName: string;
};

/**
 * Voice input over the whole screen, dark in every theme (libraries.dev/voice): only the spoken
 * words, the controls and the light that follows the voice.
 */
export function VoiceScreen({ voice, agentName }: VoiceScreenProps) {
  const insets = useSafeAreaInsets();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const { phase, text } = voice;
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
      <StatusBar style="light" />
      <View style={styles.page}>
        <VoiceGlow mode={listening ? 'listening' : 'thinking'} level={voice.level} dark />

        <View style={[styles.words, { paddingTop: insets.top + 24 }]}>
          <ScrollView
            ref={scroll}
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
          >
            <Text accessibilityLiveRegion="polite" style={[styles.text, text ? null : styles.hint]}>
              {text || (listening ? 'Ich höre zu …' : 'Einen Moment …')}
            </Text>
          </ScrollView>
        </View>

        <View style={[styles.controls, { paddingBottom: insets.bottom + 56 }]}>
          <View style={styles.agent}>
            <Text numberOfLines={1} style={styles.agentText}>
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
                listening && text ? styles.send : null,
                { opacity: pressed || !listening ? 0.5 : 1 },
              ]}
            >
              {text ? (
                <Feather name="arrow-up" size={22} color={listening ? '#1A1A1A' : '#FFFFFF'} />
              ) : (
                <Ionicons name="mic-outline" size={22} color="#FFFFFF" />
              )}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Abbrechen"
              hitSlop={6}
              onPress={voice.cancel}
              style={({ pressed }) => [styles.round, { opacity: pressed ? 0.5 : 1 }]}
            >
              <Feather name="x" size={22} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const GLASS = { backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' };

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#212121' },
  words: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 32 },
  scroll: { flexGrow: 0 },
  scrollContent: { paddingBottom: 56 },
  text: {
    fontFamily: chatFont.regular,
    fontSize: 22,
    lineHeight: 31,
    textAlign: 'center',
    color: 'rgba(255,255,255,0.86)',
  },
  hint: { color: 'rgba(255,255,255,0.45)' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 32 },
  agent: { ...GLASS, height: 46, borderRadius: 23, paddingHorizontal: 20, justifyContent: 'center', flexShrink: 1 },
  agentText: { fontFamily: chatFont.medium, fontSize: 15, color: 'rgba(255,255,255,0.8)' },
  buttons: { flexDirection: 'row', gap: 18 },
  round: { ...GLASS, width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  send: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
});

export default VoiceScreen;
