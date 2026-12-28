import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavRail } from '@/lib/layout/useLayoutClass';
import { BackHandler, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import BottomNavigation from '@/components/BottomNavigation';
import { GlassBackdrop, GlassProvider } from '@/components/GlassSurface';
import { AssistantHome, type AssistantPrompt } from '@/components/assistant/AssistantHome';
import { ThreadHistorySheet } from '@/components/assistant/ThreadHistorySheet';
import { GlassCircleButton, useChatTokens } from '@/components/chat';
import { ChatSheetsProvider } from '@/components/chat/ChatSheetsProvider';
import { ThreadView, type ThreadStarter } from '@/components/chat/ThreadView';
import type { FixedAnswer } from '@/lib/assistant/starters';
import { useRequireAuth } from '@/context/AuthGateContext';
import { ChatProvider, useChatAccount, useChatActions, useChatBootstrap } from '@/context/ChatContext';
import { useSnackbar } from '@/context/SnackbarContext';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { ChatApiError } from '@/lib/chat/api';
import { glassBarFootprint, glassCompactBarFootprint, standardBarFootprint } from '@/lib/glass-tab-geometry';
import { useNavBarStyle } from '@/lib/nav-bar-style';
import { useShellGuard } from '@/lib/navigation/useShellGuard';
import { peekPendingAsk, subscribePendingAsk, takePendingAsk } from '@/lib/assistant/pending-ask';

/**
 * "Suche" section: the AI assistant as a full page, like ChatGPT or Claude. Starts empty with
 * shortcuts; the first message opens a thread in place. Same threads, tools and approval cards as
 * /chat, so a chat started here continues there and the other way round.
 */
export default function SearchTab() {
  const t = useChatTokens();
  const allowed = useShellGuard('search');
  const navStyle = useNavBarStyle();
  const keyboardUp = useKeyboardHeight() > 0;
  /** The glass pill is small while a chat is open. */
  const navExpanded = useSharedValue(true);
  if (!allowed) return <View style={[styles.flex, { backgroundColor: t.background }]} />;
  return (
    <GlassProvider>
      <View style={[styles.flex, { backgroundColor: t.background }]}>
        {/* Blur target for the glass bar (Android samples it; iOS blurs natively). */}
        <GlassBackdrop style={styles.flex}>
          <ChatProvider>
            <ChatSheetsProvider>
              <Assistant navExpanded={navExpanded} />
            </ChatSheetsProvider>
          </ChatProvider>
        </GlassBackdrop>
        {/* The glass pill slides away from the keyboard by itself; the solid bar would cover the composer. */}
        {keyboardUp && navStyle !== 'glass' ? null : (
          <View style={styles.nav} pointerEvents="box-none">
            <BottomNavigation activeTab="search" glass scrim={false} expanded={navExpanded} />
          </View>
        )}
      </View>
    </GlassProvider>
  );
}

function Assistant({ navExpanded }: { navExpanded: SharedValue<boolean> }) {
  const t = useChatTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const requireAuth = useRequireAuth();
  const { showSnackbar } = useSnackbar();
  const boot = useChatBootstrap();
  const { createAssistantThread } = useChatActions();
  const wallet = useChatAccount()?.address.toLowerCase() ?? null;

  const [threadId, setThreadId] = useState<string | null>(null);
  const [starter, setStarter] = useState<ThreadStarter | null>(null);
  const [starting, setStarting] = useState<AssistantPrompt | null>(null);
  /** A standard question and its fixed answer, on screen before any thread exists. */
  const [intro, setIntro] = useState<FixedAnswer | null>(null);
  /** Asked while signed out; runs once the login is through. */
  const [queued, setQueued] = useState<AssistantPrompt | null>(null);
  const [draft, setDraft] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);

  // Another account must never see the previous person's open chat.
  const [shownWallet, setShownWallet] = useState(wallet);
  if (shownWallet !== wallet) {
    setShownWallet(wallet);
    setThreadId(null);
    setStarter(null);
    setStarting(null);
    // The answer to a shortcut stays through the login it leads to.
    if (shownWallet) setIntro(null);
    setHistoryOpen(false);
    if (!wallet) setDraft('');
  }
  const walletRef = useRef(wallet);
  walletRef.current = wallet;

  const begin = useCallback(
    async (prompt: AssistantPrompt) => {
      const startedAs = walletRef.current;
      setStarting(prompt);
      try {
        const thread = await createAssistantThread(intro?.id);
        if (walletRef.current !== startedAs) return;
        setIntro(null);
        setStarter({ text: prompt.text, images: prompt.images, autoSend: true });
        setThreadId(thread.id);
      } catch (err) {
        if (walletRef.current !== startedAs) return;
        setDraft(prompt.text);
        showSnackbar({
          message: err instanceof ChatApiError ? err.message : 'Der Assistent ist gerade nicht erreichbar.',
        });
      }
      setStarting(null);
    },
    [createAssistantThread, showSnackbar, intro]
  );

  useEffect(() => {
    if (!queued || !wallet) return;
    setQueued(null);
    setDraft('');
    void begin(queued);
  }, [queued, wallet, begin]);

  const onAsk = (prompt: AssistantPrompt): boolean => {
    if (starting) return false;
    if (!wallet) {
      requireAuth(() => setQueued(prompt));
      return false;
    }
    void begin(prompt);
    return true;
  };

  // A question from the search dialog ("Frag Ortis"): starts a fresh chat with it.
  const pendingAsk = useSyncExternalStore(subscribePendingAsk, peekPendingAsk, peekPendingAsk);
  const onAskRef = useRef(onAsk);
  onAskRef.current = onAsk;
  useEffect(() => {
    if (!pendingAsk || starting) return;
    const text = takePendingAsk();
    if (!text) return;
    setStarter(null);
    setIntro(null);
    setThreadId(null);
    onAskRef.current({ text, images: [] });
  }, [pendingAsk, starting]);

  const openThread = (id: string | null) => {
    setHistoryOpen(false);
    setStarter(null);
    setIntro(null);
    setThreadId(id);
  };

  // Android back: from an open chat to the empty page first.
  useFocusEffect(
    useCallback(() => {
      if (!threadId && !intro) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setStarter(null);
        setIntro(null);
        setThreadId(null);
        return true;
      });
      return () => sub.remove();
    }, [threadId, intro])
  );

  const chatting = threadId !== null || starting !== null || intro !== null;
  useEffect(() => {
    navExpanded.set(!chatting);
  }, [navExpanded, chatting]);

  const consumeStarter = useCallback(() => setStarter(null), []);
  const navStyle = useNavBarStyle();
  const rail = useNavRail();
  const glassFootprint = chatting ? glassCompactBarFootprint : glassBarFootprint;
  const bottomBar = rail
    ? Math.max(insets.bottom, 8)
    : navStyle === 'glass' ? glassFootprint(insets.bottom) : standardBarFootprint(insets.bottom);
  const hasUnread = boot.threads.some((th) => th.unread && th.id !== threadId);

  const history = boot.isConnected ? (
    <View>
      <GlassCircleButton
        accessibilityLabel={hasUnread ? 'Verlauf, neue Antwort' : 'Verlauf'}
        onPress={() => {
          if (boot.hasSession) setHistoryOpen(true);
          else boot.startSession().then((ok) => ok && setHistoryOpen(true));
        }}
      >
        <Feather name="clock" size={21} color={t.icon} />
      </GlassCircleButton>
      {hasUnread ? (
        <View pointerEvents="none" style={[styles.dot, { backgroundColor: t.recordingRed, borderColor: t.background }]} />
      ) : null}
    </View>
  ) : null;

  const newChat = (
    <GlassCircleButton accessibilityLabel="Neuer Chat" onPress={() => openThread(null)}>
      <Feather name="edit" size={20} color={t.icon} />
    </GlassCircleButton>
  );

  return (
    <>
      {threadId ? (
        <ThreadView
          key={threadId}
          threadId={threadId}
          starter={starter}
          onStarterConsumed={consumeStarter}
          bottomBar={bottomBar}
          surface="search"
          headerLeft={history}
          headerRight={newChat}
        />
      ) : (
        <AssistantHome
          headerLeft={history}
          headerRight={intro && !starting ? newChat : undefined}
          bottomBar={bottomBar}
          intro={intro}
          onIntro={setIntro}
          starting={starting}
          draft={draft}
          onChangeDraft={setDraft}
          voiceEnabled={boot.hasSession === true}
          onAsk={onAsk}
        />
      )}
      {historyOpen ? (
        <ThreadHistorySheet
          threads={boot.threads}
          onSelect={openThread}
          onOpenAgents={() => {
            setHistoryOpen(false);
            router.push('/chat' as Href);
          }}
          onClose={() => setHistoryOpen(false)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  nav: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  dot: { position: 'absolute', top: 0, right: 0, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
});
