import React, { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, type Href } from 'expo-router';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  Composer,
  MessageParts,
  TypingIndicator,
  chatFont,
  chatSize,
  useChatTokens,
  useComposerMedia,
  type ComposerImage,
} from '@/components/chat';
import { useChatActions } from '@/context/ChatContext';
import { useSnackbar } from '@/context/SnackbarContext';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { useVoiceRecorder } from '@/hooks/useVoiceRecorder';
import { usePlaceScope } from '@/lib/place-scope';
import { ROEBEL_AGS } from '@/lib/place-prefs';
import { MECKY_AVATAR_SPEC } from '@/lib/chat/avatar-picture';
import { TEMP_ID_PREFIX } from '@/lib/chat/reducer';
import type { ChatMessage, ChatPart } from '@/lib/chat/types';
import { ASSISTANT_SHORTCUTS, exampleQuestions, shortcutTarget, type AssistantShortcut } from '@/lib/assistant/starters';

export type AssistantPrompt = { text: string; images: ComposerImage[] };

/** Empty Suche page: greeting, shortcuts, example questions and the composer. */
export function AssistantHome({
  headerLeft,
  bottomBar,
  starting,
  draft,
  onChangeDraft,
  voiceEnabled,
  onAsk,
}: {
  headerLeft: React.ReactNode;
  /** Height of the bottom bar under the composer. */
  bottomBar: number;
  /** The first message while its thread is being opened. */
  starting: AssistantPrompt | null;
  draft: string;
  onChangeDraft: (text: string) => void;
  /** Dictation needs a signed-in chat session. */
  voiceEnabled: boolean;
  /** Returns false when the text must stay in the composer (login first). */
  onAsk: (prompt: AssistantPrompt) => boolean;
}) {
  const t = useChatTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const place = usePlaceScope();
  const { showSnackbar } = useSnackbar();
  const { transcribe } = useChatActions();
  const { images, setImages, pickImage, takePhoto, askOpenSettings } = useComposerMedia();
  const keyboardHeight = useKeyboardHeight();
  const [overlayHeight, setOverlayHeight] = useState(64);

  const ask = (prompt: AssistantPrompt): boolean => {
    const taken = onAsk(prompt);
    if (taken) setImages([]);
    return taken;
  };

  // The recorder callback outlives renders; it reads the latest composer state through refs.
  const latest = useRef({ draft, images, ask });
  latest.current = { draft, images, ask };
  const voice = useVoiceRecorder({
    transcribe,
    notify: (message) => showSnackbar({ message }),
    onPermissionDenied: () =>
      askOpenSettings(
        'Mikrofon-Zugriff erlauben',
        'Für Sprachnachrichten braucht Mecky Zugriff auf dein Mikrofon. Du kannst ihn in den Einstellungen erlauben.'
      ),
    onText: (spoken) => {
      const now = latest.current;
      const typed = now.draft.trim();
      const text = typed ? `${typed} ${spoken}` : spoken;
      if (now.ask({ text, images: now.images })) onChangeDraft('');
      else onChangeDraft(text);
    },
  });

  const publishesInRoebel = place.places[0]?.ags === ROEBEL_AGS;
  const onShortcut = (s: AssistantShortcut) => {
    Haptics.selectionAsync().catch(() => {});
    const target = shortcutTarget(s, { publishesInRoebel });
    if (target.kind === 'form') router.push(target.href as Href);
    else ask({ text: target.prompt, images: [] });
  };

  const bottomOffset = keyboardHeight > 0 ? keyboardHeight + 8 : bottomBar + 8;

  return (
    <View style={[styles.root, { backgroundColor: t.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>{headerLeft}</View>

      {starting ? (
        <View style={styles.starting}>
          <MessageParts message={startingMessage(starting)} />
          <TypingIndicator spec={MECKY_AVATAR_SPEC} name="Mecky" style={styles.typing} />
        </View>
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingBottom: bottomOffset + overlayHeight + 20 }]}
        >
          <Text accessibilityRole="header" style={[styles.title, { color: t.textPrimary }]}>
            Was möchtest du über {place.label} wissen?
          </Text>

          <View style={styles.grid}>
            {ASSISTANT_SHORTCUTS.map((s) => (
              <Pressable
                key={s.id}
                accessibilityRole="button"
                onPress={() => onShortcut(s)}
                style={({ pressed }) => [
                  styles.shortcut,
                  { backgroundColor: t.chipBackground, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Ionicons name={s.icon} size={22} color={t.textPrimary} />
                <Text numberOfLines={2} style={[styles.shortcutText, { color: t.textPrimary }]}>
                  {s.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.questions}>
            {exampleQuestions(place.label).map((q) => (
              <Pressable
                key={q}
                accessibilityRole="button"
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  ask({ text: q, images: [] });
                }}
                style={({ pressed }) => [styles.question, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Feather name="corner-down-right" size={18} color={t.textSecondary} />
                <Text style={[styles.questionText, { color: t.textPrimary }]}>{q}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={[styles.note, { color: t.textSecondary }]}>
            Mecky ist eine KI und kann Fehler machen. Prüfe wichtige Angaben.
          </Text>
        </ScrollView>
      )}

      <View
        style={[styles.bottom, { bottom: bottomOffset }]}
        onLayout={(e) => setOverlayHeight(Math.round(e.nativeEvent.layout.height))}
      >
        {voice.transcribing ? (
          <Text style={[styles.transcribing, { color: t.textSecondary }]}>Wird transkribiert …</Text>
        ) : null}
        <Composer
          botName="Mecky"
          placeholder="Frag etwas"
          value={draft}
          onChangeText={onChangeDraft}
          onSend={ask}
          images={images}
          onRemoveImage={(i) => setImages((prev) => prev.filter((_, idx) => idx !== i))}
          onPickImage={pickImage}
          onTakePhoto={takePhoto}
          onPickFile={() => showSnackbar({ message: 'Bald verfügbar' })}
          recording={voice.recording}
          recordingSeconds={voice.recordingSeconds}
          onStartRecording={voiceEnabled && !starting ? voice.start : undefined}
          onStopRecording={voice.stop}
          onCancelRecording={voice.cancel}
          voiceRecorder={voice.recorder}
          working={!!starting}
          sendDisabled={!!starting || voice.transcribing}
        />
      </View>
    </View>
  );
}

/** The first message as the chat will show it, so opening the thread changes nothing on screen. */
function startingMessage(prompt: AssistantPrompt): ChatMessage {
  const parts: ChatPart[] = prompt.images.map((i) => ({ type: 'image', url: i.uri }));
  if (prompt.text) parts.push({ type: 'text', text: prompt.text });
  return {
    id: `${TEMP_ID_PREFIX}starting`,
    threadId: '',
    role: 'user',
    botId: null,
    parts,
    replyTo: null,
    reactions: {},
    createdAt: '',
  };
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', paddingHorizontal: chatSize.controlInset, paddingBottom: 8, zIndex: 2 },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingTop: 12 },
  title: { fontFamily: chatFont.semiBold, fontSize: 28, lineHeight: 34, letterSpacing: -0.5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 24 },
  shortcut: {
    flexBasis: '47%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 56,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  shortcutText: { flex: 1, fontFamily: chatFont.medium, fontSize: 15, lineHeight: 19 },
  questions: { marginTop: 20 },
  question: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, paddingVertical: 8 },
  questionText: { flex: 1, fontFamily: chatFont.regular, fontSize: 16, lineHeight: 21 },
  note: { fontFamily: chatFont.regular, fontSize: 13, lineHeight: 18, marginTop: 16 },
  starting: { flex: 1, paddingHorizontal: chatSize.screenPadH, paddingTop: 16 },
  typing: { marginTop: 8 },
  bottom: { position: 'absolute', left: 0, right: 0 },
  transcribing: { fontFamily: chatFont.regular, fontSize: 14, textAlign: 'center', marginBottom: 8 },
});
