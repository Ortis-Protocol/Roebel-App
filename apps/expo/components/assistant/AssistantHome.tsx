import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, type Href } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  Composer,
  ComposerFade,
  MessageParts,
  TypingIndicator,
  VoiceScreen,
  WorkingGlow,
  chatFont,
  chatSize,
  useChatTokens,
  useComposerMedia,
  type ComposerImage,
} from '@/components/chat';
import { useChatActions } from '@/context/ChatContext';
import { useSnackbar } from '@/context/SnackbarContext';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { useLiveDictation } from '@/hooks/useLiveDictation';
import { usePlaceScope } from '@/lib/place-scope';
import { ROEBEL_AGS } from '@/lib/place-prefs';
import { MECKY_AVATAR_SPEC } from '@/lib/chat/avatar-picture';
import { TEMP_ID_PREFIX } from '@/lib/chat/reducer';
import type { ChatMessage, ChatPart } from '@/lib/chat/types';
import {
  ASSISTANT_SHORTCUTS,
  exampleQuestions,
  fixedAnswerFor,
  shortcutTarget,
  typedPieces,
  type AssistantShortcut,
  type FixedAnswer,
} from '@/lib/assistant/starters';

const SHORTCUT_ART: Record<AssistantShortcut['id'], ImageSourcePropType> = {
  event: require('../../assets/illustration/profile/04.png'),
  sell: require('../../assets/illustration/profile/05.png'),
  service: require('../../assets/illustration/profile/06.png'),
  org: require('../../assets/illustration/profile/03.png'),
  post: require('../../assets/illustration/small/fill-out.png'),
  poll: require('../../assets/illustration/profile/dashboard.png'),
};

const MECKY = { name: 'Mecky', avatar: MECKY_AVATAR_SPEC };

export type AssistantPrompt = { text: string; images: ComposerImage[] };

/** Empty Suche page: greeting, shortcuts, example questions and the composer. */
export function AssistantHome({
  headerLeft,
  headerRight,
  bottomBar,
  intro,
  onIntro,
  starting,
  draft,
  onChangeDraft,
  voiceEnabled,
  onAsk,
}: {
  headerLeft: React.ReactNode;
  headerRight?: React.ReactNode;
  /** Height of the bottom bar under the composer. */
  bottomBar: number;
  /** A standard question with its fixed answer. No thread exists until the person writes back. */
  intro: FixedAnswer | null;
  onIntro: (answer: FixedAnswer) => void;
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
  const [composerFocused, setComposerFocused] = useState(false);
  const chatScroll = useRef<ScrollView>(null);

  const publishesInRoebel = place.places[0]?.ags === ROEBEL_AGS;

  const ask = (prompt: AssistantPrompt): boolean => {
    const fixed = intro || starting || prompt.images.length ? null : fixedAnswerFor(prompt.text, { roebel: publishesInRoebel });
    if (fixed) {
      onIntro(fixed);
      return true;
    }
    const taken = onAsk(prompt);
    if (taken) setImages([]);
    return taken;
  };

  // The recorder callback outlives renders; it reads the latest composer state through refs.
  const latest = useRef({ draft, images, ask });
  latest.current = { draft, images, ask };
  const voice = useLiveDictation({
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

  const onShortcut = (s: AssistantShortcut) => {
    Haptics.selectionAsync().catch(() => {});
    const target = shortcutTarget(s, { publishesInRoebel });
    if (target.kind === 'form') router.push(target.href as Href);
    else ask({ text: target.prompt, images: [] });
  };

  const bottomOffset = keyboardHeight > 0 ? keyboardHeight + 8 : bottomBar + 8;

  return (
    <View style={[styles.root, { backgroundColor: t.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        {headerLeft}
        <View style={styles.headerGap} />
        {headerRight}
      </View>

      {intro || starting ? (
        <ScrollView
          ref={chatScroll}
          onContentSizeChange={() => chatScroll.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
          style={styles.chat}
          contentContainerStyle={[styles.starting, { paddingBottom: bottomOffset + overlayHeight + 10 }]}
        >
          {intro ? (
            <>
              <MessageParts message={localMessage('user', [{ type: 'text', text: intro.prompt }])} />
              <FixedReply key={intro.id} reply={intro.reply} complete={!!starting} />
            </>
          ) : null}
          {starting ? (
            <>
              <MessageParts message={localMessage('user', promptParts(starting))} />
              <TypingIndicator bot={MECKY} style={styles.typing} />
            </>
          ) : null}
        </ScrollView>
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingBottom: bottomOffset + overlayHeight + 10 }]}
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
                <Image source={SHORTCUT_ART[s.id]} style={styles.shortcutArt} resizeMode="contain" />
                <Text numberOfLines={2} style={[styles.shortcutText, { color: t.textPrimary }]}>
                  {s.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.questions}>
            {exampleQuestions(place.label, { roebel: publishesInRoebel }).map((q) => (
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

      {/* The page scrolls behind the composer. */}
      <ComposerFade
        height={bottomOffset + overlayHeight + 16}
        focused={composerFocused && keyboardHeight > 0}
        reach={intro || starting ? undefined : 'page'}
      />
      <WorkingGlow active={!!starting} />

      <View
        style={[styles.bottom, { bottom: bottomOffset }]}
        onLayout={(e) => setOverlayHeight(Math.round(e.nativeEvent.layout.height))}
      >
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
          onStartRecording={voiceEnabled && !starting ? voice.start : undefined}
          onFocusChange={setComposerFocused}
        />
      </View>
      <VoiceScreen voice={voice} agentName="Mecky" />
    </View>
  );
}

const THINK_MS = 900;
const PIECE_MS = 28;

/** A fixed answer arrives like any other: the agent thinks for a moment, then writes. */
function FixedReply({ reply, complete }: { reply: ChatPart[]; complete: boolean }) {
  const pieces = reply[0]?.type === 'text' ? typedPieces(reply[0].text) : [];
  const total = pieces.length;
  /** Words on screen; -1 while thinking. */
  const [shown, setShown] = useState(-1);
  const done = complete || shown >= total;
  useEffect(() => {
    if (done) return;
    const timer = setTimeout(() => setShown((n) => n + 1), shown < 0 ? THINK_MS : PIECE_MS);
    return () => clearTimeout(timer);
  }, [done, shown]);

  if (done) return <MessageParts message={localMessage('bot', reply)} />;
  if (shown < 1) return <TypingIndicator bot={MECKY} style={styles.typing} />;
  return <MessageParts message={localMessage('bot', [{ type: 'text', text: pieces.slice(0, shown).join('') }])} />;
}

/** The first message as the chat will show it, so opening the thread changes nothing on screen. */
function promptParts(prompt: AssistantPrompt): ChatPart[] {
  const parts: ChatPart[] = prompt.images.map((i) => ({ type: 'image', url: i.uri }));
  if (prompt.text) parts.push({ type: 'text', text: prompt.text });
  return parts;
}

function localMessage(role: ChatMessage['role'], parts: ChatPart[]): ChatMessage {
  return {
    id: `${TEMP_ID_PREFIX}starting`,
    threadId: '',
    role,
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
  content: { flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: 20, paddingTop: 12 },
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
  shortcutArt: { width: 36, height: 36 },
  shortcutText: { flex: 1, fontFamily: chatFont.medium, fontSize: 15, lineHeight: 19 },
  questions: { marginTop: 20 },
  question: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, paddingVertical: 8 },
  questionText: { flex: 1, fontFamily: chatFont.regular, fontSize: 16, lineHeight: 21 },
  note: { fontFamily: chatFont.regular, fontSize: 13, lineHeight: 18, marginTop: 8 },
  headerGap: { flex: 1 },
  chat: { flex: 1 },
  // From the bottom up, like the thread that takes over: top-aligned messages would jump down then.
  starting: { flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: chatSize.screenPadH, paddingTop: 16, gap: 8 },
  typing: { marginTop: 8, marginBottom: 6 },
  bottom: { position: 'absolute', left: 0, right: 0 },
});
