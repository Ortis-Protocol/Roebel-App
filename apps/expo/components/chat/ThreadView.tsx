import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { useLiveDictation } from '@/hooks/useLiveDictation';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { useSnackbar } from '@/context/SnackbarContext';
import { useChatActions, useChatBootstrap, useTaskPolling, useThread } from '@/context/ChatContext';
import { ChatApiError } from '@/lib/chat/api';
import { isTempId } from '@/lib/chat/reducer';
import { threadTitle } from '@/lib/chat/format';
import { approvalToReview } from '@/lib/chat/review';
import { mergeQueued } from '@/lib/chat/queue';
import { firstNewMessageId } from '@/lib/chat/unread';
import { planMuenzenTransfer, transferErrorMessage } from '@/lib/chat/transfer';
import { useRoebelTaler } from '@/hooks/useRoebelTaler';
import { parseTalerAmount } from '@/lib/roebel-taler';
import type { ChatBot, ChatMessage, ChatPart } from '@/lib/chat/types';
import {
  BotSheet,
  Composer,
  ComposerFade,
  DayStamp,
  FileSheet,
  GlassCircleButton,
  GlassPillHeader,
  MessageActionSheet,
  MessageParts,
  NewDivider,
  ReviewScreen,
  ScrollToBottomButton,
  ShimmerLine,
  ThreadSkeleton,
  TypingIndicator,
  VoiceScreen,
  WorkingGlow,
  chatFont,
  chatSize,
  formatDayStamp,
  useChatSheets,
  haloShadow,
  messagePreview,
  useChatTokens,
  type ComposerImage,
  type MentionCandidate,
} from '@/components/chat';
import { useComposerMedia } from '@/components/chat/useComposerMedia';
import ImageZoomModal from '@/components/ImageZoomModal';
import { ProgressiveBlurEdges } from '@/components/ProgressiveBlurEdges';

type FilePart = Extract<ChatPart, { type: 'file' }>;
type ApprovalPart = Extract<ChatPart, { type: 'approval' }>;

type Item =
  | { kind: 'day'; key: string; iso: string }
  | { kind: 'new'; key: string }
  | { kind: 'msg'; key: string; message: ChatMessage; botName: string | null }
  | { kind: 'typing'; key: string; name?: string; activity?: string; bot: ChatBot | null }
  | { kind: 'failed'; key: string };

function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function copyText(message: ChatMessage): string {
  return message.parts
    .map((p) => (p.type === 'text' ? p.text : p.type === 'options' ? p.question : p.type === 'file' ? p.name : ''))
    .filter(Boolean)
    .join('\n\n');
}

/** First message handed to a thread when it opens. */
export type ThreadStarter = {
  text: string;
  images?: ComposerImage[];
  /** true = send right away, false = leave it in the composer. */
  autoSend: boolean;
};

export type ThreadViewProps = {
  threadId: string;
  starter?: ThreadStarter | null;
  /** The starter was taken over; the host must not pass it again. */
  onStarterConsumed?: () => void;
  /** Replaces the back button (Suche: history). */
  headerLeft?: React.ReactNode;
  /** Replaces the "Computer" button (Suche: new chat). */
  headerRight?: React.ReactNode;
  /** Height of the bottom bar under the composer (Suche). Without it the composer sits at the screen edge. */
  bottomBar?: number;
  /** Set by the Suche section; sent along with every message. */
  surface?: 'search';
};

/**
 * One agent chat (refs 4, 7–16): the /chat/[threadId] route and the Suche section. Mount with
 * key={threadId}; it needs <ChatProvider> and <ChatSheetsProvider>.
 */
export function ThreadView({
  threadId,
  starter,
  onStarterConsumed,
  headerLeft,
  headerRight,
  bottomBar,
  surface,
}: ThreadViewProps) {
  const t = useChatTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showSnackbar } = useSnackbar();
  const { openMenu: openSheetMenu } = useChatSheets();
  const { images, setImages, pickImage, takePhoto, askOpenSettings } = useComposerMedia();
  const boot = useChatBootstrap();
  const th = useThread(threadId, surface);
  const actions = useChatActions();
  const thread = th.thread;
  const bots: ChatBot[] = useMemo(() => thread?.bots ?? [], [thread]);

  const listRef = useRef<FlatList<Item>>(null);
  const keyboardHeight = useKeyboardHeight();
  const [overlayHeight, setOverlayHeight] = useState(80);
  const [composerFocused, setComposerFocused] = useState(false);
  const [showScrollDown, setShowScrollDown] = useState(false);

  // ── Composer state ──
  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [mentions, setMentions] = useState<MentionCandidate[]>([]);

  /** Written while the agent is still answering; goes out as soon as it is done. */
  const [queued, setQueued] = useState<{ text: string; images: ComposerImage[] } | null>(null);

  // ── Sheets ──
  const [actionTarget, setActionTarget] = useState<ChatMessage | null>(null);
  const [botSheetOpen, setBotSheetOpen] = useState(false);
  const [file, setFile] = useState<{
    name: string;
    content: string | null;
    loading: boolean;
    error: string | null;
  } | null>(null);

  // ── "NEU" divider: captured once on open (render-phase adjust), then the thread is marked read.
  // Waits for a page fetched after this mount (cached pages miss routine posts), then places the
  // divider before the first bot message newer than the server's lastReadAt. ──
  const { loaded, loadSeq, messages, markRead } = th;
  const [mountLoadSeq] = useState(loadSeq);
  const [divider, setDivider] = useState<{
    captured: boolean;
    beforeId: string | null;
  }>({ captured: false, beforeId: null });
  if (!divider.captured && thread && (th.isStreaming || (loaded && loadSeq > mountLoadSeq))) {
    setDivider({
      captured: true,
      beforeId: th.isStreaming ? null : firstNewMessageId(messages, thread.lastReadAt),
    });
  }
  const newBeforeId = divider.beforeId;
  const setNewBeforeId = (id: string | null) => setDivider({ captured: true, beforeId: id });
  // As a kept-alive section the chat can finish an answer while another section is on screen:
  // only what is actually visible counts as read.
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [])
  );
  useEffect(() => {
    if (divider.captured && focused) markRead();
  }, [divider.captured, focused, markRead]);

  // ── Review page of a submission ──
  const [review, setReview] = useState<{ actionId: string; open: boolean; error: string | null } | null>(null);
  const reviewPart = useMemo(() => {
    for (const m of messages) {
      for (const p of m.parts) if (p.type === 'approval' && p.actionId === review?.actionId) return { part: p, message: m };
    }
    return null;
  }, [messages, review?.actionId]);
  const onApprovalReview = useCallback(
    (part: ApprovalPart) => setReview({ actionId: part.actionId, open: true, error: null }),
    []
  );

  // Replies that arrive while the chat is open are read immediately.
  const wasStreaming = useRef(false);
  useEffect(() => {
    if (wasStreaming.current && !th.isStreaming && focused) {
      markRead();
      // An answer that ends in a submission opens its review page.
      const actionId = approvalToReview(messages);
      if (actionId && !queued) setReview({ actionId, open: true, error: null });
    }
    wasStreaming.current = th.isStreaming;
  }, [th.isStreaming, focused, markRead, messages, queued]);

  // Quota exhausted → paywall (once per error).
  const quotaShownFor = useRef<unknown>(null);
  useEffect(() => {
    const err = th.error;
    if (err && err.code === 'quota' && quotaShownFor.current !== err) {
      quotaShownFor.current = err;
      router.push('/chat/ultra' as Href);
    }
  }, [th.error, router]);

  // ── Voice recording ──
  const voice = useLiveDictation({
    transcribe: (uri) => actions.transcribe(uri),
    notify: (message) => showSnackbar({ message }),
    onPermissionDenied: () =>
      askOpenSettings(
        'Mikrofon-Zugriff erlauben',
        'Für Sprachnachrichten braucht Mecky Zugriff auf dein Mikrofon. Du kannst ihn in den Einstellungen erlauben.'
      ),
    onText: (text) => {
      const typed = draftRef.current.trim();
      const full = typed ? `${typed} ${text}` : text;
      sendRef.current({ text: full, images: imagesRef.current });
    },
  });

  // ── Mentions ──
  const mentionCandidates: MentionCandidate[] = useMemo(() => {
    const seen = new Set<string>();
    const out: MentionCandidate[] = [];
    for (const b of [...bots, ...boot.presets, ...boot.bots]) {
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      out.push({ id: b.id, name: b.name, avatar: b.avatar });
    }
    return out;
  }, [bots, boot.presets, boot.bots]);

  // ── Send ──
  const scrollToBottom = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  const onSend = ({ text, images: imgs }: { text: string; images: ComposerImage[] }) => {
    if (th.isStreaming) {
      setQueued((q) => mergeQueued(q, { text, images: imgs }));
      setImages([]);
      setDraft('');
      return;
    }
    // A free-text answer supersedes an open options card (ref 13: "verworfen").
    for (let i = th.messages.length - 1; i >= 0; i--) {
      const m = th.messages[i];
      if (m.role === 'user') break;
      const opt = m.parts.find((p) => p.type === 'options');
      if (opt && opt.type === 'options' && !opt.selected && !opt.dismissed && !isTempId(m.id)) {
        th.dismissOptions(m.id).catch(() => {});
        break;
      }
    }
    const mentionBotIds = mentions.filter((c) => text.includes(`@${c.name}`)).map((c) => c.id);
    const reply = replyTarget && !isTempId(replyTarget.id) ? replyTarget.id : undefined;
    th.send({
      text,
      ...(imgs.length ? { imageUris: imgs.map((i) => i.uri) } : {}),
      ...(reply ? { replyToId: reply } : {}),
      ...(mentionBotIds.length ? { mentionBotIds } : {}),
    }).catch((err: unknown) => {
      showSnackbar({
        message: err instanceof ChatApiError ? err.message : 'Senden fehlgeschlagen.',
      });
    });
    setImages([]);
    setReplyTarget(null);
    setMentions([]);
    setDraft('');
    setTimeout(scrollToBottom, 50);
  };

  // The recorder callback outlives renders; it reads the latest composer state through refs.
  const sendRef = useRef(onSend);
  sendRef.current = onSend;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const imagesRef = useRef(images);
  imagesRef.current = images;

  /** Back into the composer, in front of whatever was typed since. */
  const unqueue = useCallback(() => {
    if (!queued) return;
    const restored = mergeQueued(queued, { text: draftRef.current.trim(), images: imagesRef.current });
    setQueued(null);
    setDraft(restored.text);
    setImages(restored.images);
  }, [queued, setImages]);
  useEffect(() => {
    if (!queued || th.isStreaming) return;
    if (th.error) {
      unqueue();
      return;
    }
    setQueued(null);
    sendRef.current(queued);
  }, [queued, th.isStreaming, th.error, unqueue]);

  // Starter ("Für dich", Suche): once the first page is there, send it or leave it in the composer.
  // Handled once per mount; the host drops it so a re-render never re-sends.
  const starterHandled = useRef(false);
  useEffect(() => {
    if (starterHandled.current || !starter) return;
    const text = starter.text.trim();
    const starterImages = starter.images ?? [];
    if (!text && !starterImages.length) return;
    if (!thread || !loaded || th.isStreaming) return;
    starterHandled.current = true;
    onStarterConsumed?.();
    if (starter.autoSend) sendRef.current({ text, images: starterImages });
    else {
      setDraft(starter.text);
      setImages(starterImages);
    }
  }, [starter, onStarterConsumed, thread, loaded, th.isStreaming, setImages]);

  // ── Message interactions ──
  const openLink = useCallback((url: string) => {
    if (!/^https?:\/\//i.test(url)) return;
    WebBrowser.openBrowserAsync(url).catch(() => {});
  }, []);

  /** Pictures sent in a message open in the app's lightbox, with a thumbnail strip for several. */
  const [gallery, setGallery] = useState<{ urls: string[]; index: number } | null>(null);
  const openGallery = useCallback((urls: string[], index: number) => setGallery({ urls, index }), []);

  const openFile = useCallback(
    async (part: FilePart) => {
      setFile({ name: part.name, content: null, loading: true, error: null });
      try {
        const f = await actions.fetchFile(part.fileId);
        setFile({
          name: f.name || part.name,
          content: f.content,
          loading: false,
          error: null,
        });
      } catch (err) {
        setFile({
          name: part.name,
          content: null,
          loading: false,
          error: err instanceof ChatApiError ? err.message : 'Datei konnte nicht geladen werden.',
        });
      }
    },
    [actions]
  );

  const onLongPress = useCallback((m: ChatMessage) => {
    if (isTempId(m.id)) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setActionTarget(m);
  }, []);

  const { answerOption, react } = th;
  const onOptionSelect = useCallback(
    (m: ChatMessage, key: string) => {
      answerOption(m.id, key).catch(() => {});
      setTimeout(scrollToBottom, 50);
    },
    [answerOption, scrollToBottom]
  );

  const soon = useCallback((message = 'Bald verfügbar') => showSnackbar({ message }), [showSnackbar]);

  // ── Device calendar (phase 3) ──
  const { addCalendarEvent, authorizeDeviceCalendar, setPartStatus } = th;
  const onCalendarAdd = useCallback(
    async (m: ChatMessage, index: number) => {
      if (isTempId(m.id)) return;
      try {
        await addCalendarEvent(m.id, index);
      } catch {
        showSnackbar({ message: 'Kalender konnte nicht geöffnet werden.' });
      }
    },
    [addCalendarEvent, showSnackbar]
  );
  const onCalendarDismiss = useCallback(
    (m: ChatMessage, index: number) => {
      if (!isTempId(m.id)) setPartStatus(m.id, index, 'dismissed').catch(() => {});
    },
    [setPartStatus]
  );
  const onIntegrationAuthorize = useCallback(
    async (part: Extract<ChatPart, { type: 'integration' }>, m: ChatMessage, index: number) => {
      if (part.provider !== 'device_calendar') {
        soon('Kalender-Verbindung kommt bald');
        return;
      }
      if (isTempId(m.id)) return;
      const access = await authorizeDeviceCalendar(m.id, index).catch(() => 'blocked' as const);
      if (access === 'granted') setTimeout(scrollToBottom, 50);
      else if (access === 'blocked') {
        askOpenSettings(
          'Kalenderzugriff ist aus',
          'Du kannst ihn in den Einstellungen erlauben – oder mir die Termine diktieren.'
        );
      }
    },
    [authorizeDeviceCalendar, soon, askOpenSettings, scrollToBottom]
  );

  // ── Agent approvals (harness wave 1; money = wave 2) ──
  const { approveAction, rejectAction, completeAction } = th;
  const taler = useRoebelTaler();
  const talerSend = taler.send;
  const talerAvailable = taler.groupBalanceRaw;
  const talerLoading = taler.loading;
  const signingRef = useRef(false);
  /** The review page covers the snackbar, so it gets the reason as well. */
  const approvalFailed = useCallback(
    (message: string) => {
      showSnackbar({ message });
      setReview((r) => (r ? { ...r, error: message } : r));
    },
    [showSnackbar]
  );
  /**
   * Money card: the server resolved the recipient into signRequest.toWallet (never displayed).
   * Approve (server marks it approved) → sign the Röbel Münzen transfer on this device →
   * report txHash or error via /complete; the bot then continues.
   */
  const approveMoney = useCallback(
    async (part: ApprovalPart) => {
      if (signingRef.current) return;
      const plan = planMuenzenTransfer(part, parseTalerAmount, talerLoading ? undefined : talerAvailable);
      if (!plan.ok) {
        approvalFailed(plan.error);
        return;
      }
      signingRef.current = true;
      try {
        if (part.status === 'pending') {
          try {
            await approveAction(part.actionId);
          } catch (err) {
            approvalFailed(err instanceof ChatApiError ? err.message : 'Freigabe fehlgeschlagen.');
            return;
          }
        }
        showSnackbar({ message: 'Wird signiert …' });
        let result: { txHash: string } | { error: string };
        try {
          result = { txHash: await talerSend(plan.to, plan.amount) };
        } catch (err) {
          result = { error: transferErrorMessage(err) };
        }
        if ('error' in result) showSnackbar({ message: result.error });
        else showSnackbar({ message: `${plan.amountLabel} Röbel Münzen an ${plan.toName} gesendet` });
        try {
          await completeAction(part.actionId, result);
          setTimeout(scrollToBottom, 50);
        } catch (err) {
          showSnackbar({ message: err instanceof ChatApiError ? err.message : 'Ergebnis konnte nicht gemeldet werden.' });
        }
      } finally {
        signingRef.current = false;
      }
    },
    [approveAction, completeAction, talerSend, talerAvailable, talerLoading, approvalFailed, showSnackbar, scrollToBottom]
  );
  /** A submitted event opens its edit page; going back leads to this chat. */
  const focusedRef = useRef(focused);
  useEffect(() => {
    focusedRef.current = focused;
  }, [focused]);
  const openCreatedEvent = useCallback(
    (eventId: string, note: string | undefined) => {
      if (!focusedRef.current) return;
      setReview(null);
      showSnackbar({ message: note ?? 'Veranstaltung eingereicht.', duration: 4000 });
      router.push({ pathname: '/edit-event/[id]', params: { id: eventId } });
    },
    [router, showSnackbar]
  );
  const onApprovalApprove = useCallback(
    async (part: ApprovalPart, m: ChatMessage) => {
      if (isTempId(m.id)) return;
      if (part.signRequest?.kind === 'muenzen_transfer' || part.risk === 'money') {
        await approveMoney(part);
        return;
      }
      try {
        await approveAction(part.actionId, openCreatedEvent);
        setTimeout(scrollToBottom, 50);
      } catch (err) {
        approvalFailed(err instanceof ChatApiError ? err.message : 'Freigabe fehlgeschlagen.');
      }
    },
    [approveAction, approveMoney, approvalFailed, openCreatedEvent, scrollToBottom]
  );
  const onApprovalReject = useCallback(
    async (part: ApprovalPart, m: ChatMessage) => {
      if (isTempId(m.id)) return;
      try {
        await rejectAction(part.actionId);
      } catch (err) {
        showSnackbar({ message: err instanceof ChatApiError ? err.message : 'Ablehnen fehlgeschlagen.' });
      }
    },
    [rejectAction, showSnackbar]
  );

  const requestChanges = (actionId: string, changes: string) => {
    setReview(null);
    setTimeout(scrollToBottom, 50);
    rejectAction(actionId, changes).catch((err: unknown) => {
      showSnackbar({ message: err instanceof ChatApiError ? err.message : 'Die Änderung konnte nicht gesendet werden.' });
    });
  };

  // Background tasks: live task cards poll while this screen is focused.
  const { cancelTask } = useTaskPolling(threadId);
  const onTaskCancel = useCallback(
    async (taskId: string) => {
      try {
        await cancelTask(taskId);
      } catch (err) {
        showSnackbar({ message: err instanceof ChatApiError ? err.message : 'Abbrechen fehlgeschlagen.' });
      }
    },
    [cancelTask, showSnackbar]
  );

  // ── List items (chronological, then reversed for the inverted list) ──
  const items: Item[] = useMemo(() => {
    const out: Item[] = [];
    let prevDay = '';
    let prev: ChatMessage | null = null;
    const isGroup = thread?.kind === 'group' || bots.length > 1;
    for (const m of th.messages) {
      if (m.role === 'bot' && m.parts.length === 0) continue; // streaming bubble before its first delta
      const dk = dayKey(m.createdAt);
      if (dk !== prevDay) {
        out.push({ kind: 'day', key: `day-${m.id}`, iso: m.createdAt });
        prevDay = dk;
      }
      if (m.id === newBeforeId) out.push({ kind: 'new', key: 'new' });
      const showName = isGroup && m.role === 'bot' && (!prev || prev.role !== 'bot' || prev.botId !== m.botId);
      const botName = showName ? (bots.find((b) => b.id === m.botId)?.name ?? null) : null;
      out.push({ kind: 'msg', key: m.id, message: m, botName });
      prev = m;
    }
    if (th.error && th.error.retry) out.push({ kind: 'failed', key: 'failed' });
    if (th.isStreaming) {
      const streamingMsg = th.streamingMessageId ? th.messages.find((m) => m.id === th.streamingMessageId) : null;
      // Text that is being written speaks for itself; after a picture or card the agent may still be at work.
      const last = streamingMsg?.parts[streamingMsg.parts.length - 1];
      const drawing = last?.type === 'generated_image' && last.status === 'generating';
      if (last?.type !== 'text' && !drawing) {
        const lastBot = [...th.messages].reverse().find((m) => m.role === 'bot');
        const botId = th.streamingBotId ?? lastBot?.botId ?? bots[0]?.id ?? null;
        const typingBot = bots.find((b) => b.id === botId) ?? bots[0];
        out.push({ kind: 'typing', key: 'typing', name: isGroup ? typingBot?.name : undefined, activity: th.activity, bot: typingBot ?? null });
      }
    }
    return out.reverse();
  }, [th.messages, th.error, th.isStreaming, th.streamingMessageId, th.streamingBotId, th.activity, thread, bots, newBeforeId]);

  const { retry, discardFailed } = th;
  const isStreamingNow = th.isStreaming;
  const renderItem = useCallback(
    ({ item }: { item: Item }) => {
      switch (item.kind) {
        case 'day':
          return <DayStamp label={formatDayStamp(item.iso)} />;
        case 'new':
          return <NewDivider />;
        case 'typing':
          return <TypingIndicator bot={item.bot} name={item.name} activity={item.activity} style={styles.typing} />;
        case 'failed':
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Nicht gesendet, erneut versuchen"
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                retry().catch(() => {});
              }}
              onLongPress={() =>
                openSheetMenu({
                  title: 'Nicht gesendet',
                  items: [
                    [{ label: 'Erneut versuchen', icon: 'refresh-outline', onPress: () => retry().catch(() => {}) }],
                    [{ label: 'Nachricht verwerfen', icon: 'trash-outline', destructive: true, onPress: discardFailed }],
                  ],
                })
              }
              style={styles.failedRow}
            >
              <Ionicons name="alert-circle" size={15} color={t.recordingRed} />
              <Text style={[styles.failedText, { color: t.recordingRed }]}>
                Nicht gesendet · <Text style={styles.failedAction}>Erneut versuchen</Text>
              </Text>
            </Pressable>
          );
        case 'msg':
          return (
            <View style={styles.msg}>
              {item.botName ? <Text style={[styles.botName, { color: t.textSecondary }]}>{item.botName}</Text> : null}
              <MessageParts
                message={item.message}
                onLongPress={onLongPress}
                onOptionSelect={onOptionSelect}
                onFilePress={openFile}
                onIntegrationAuthorize={onIntegrationAuthorize}
                onCalendarAdd={onCalendarAdd}
                onCalendarDismiss={onCalendarDismiss}
                onApprovalApprove={onApprovalApprove}
                onApprovalReject={onApprovalReject}
                onApprovalReview={onApprovalReview}
                onTaskCancel={onTaskCancel}
                approvalsDisabled={isStreamingNow}
                onImagePress={openLink}
                onImagesPress={openGallery}
                onLinkPress={openLink}
                onReactionPress={(emoji) => {
                  if (!isTempId(item.message.id)) react(item.message.id, emoji).catch(() => {});
                }}
              />
            </View>
          );
      }
    },
    [
      t,
      retry,
      discardFailed,
      openSheetMenu,
      onLongPress,
      onOptionSelect,
      openFile,
      openLink,
      openGallery,
      react,
      onIntegrationAuthorize,
      onCalendarAdd,
      onCalendarDismiss,
      onApprovalApprove,
      onApprovalReject,
      onApprovalReview,
      onTaskCancel,
      isStreamingNow,
    ]
  );

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setShowScrollDown(e.nativeEvent.contentOffset.y > 280);
  }, []);

  // ── Layout ──
  const bottomOffset =
    keyboardHeight > 0
      ? keyboardHeight + 8
      : bottomBar !== undefined
        ? bottomBar + 8
        : Math.max(insets.bottom - 4, 12);
  const headerHeight = insets.top + 6 + chatSize.control;
  const title = thread ? threadTitle(thread) : '';
  const botName = bots.length > 1 ? 'alle' : (bots[0]?.name ?? 'Mecky');
  const transparent = `${t.background}00`;

  const actionMessage = actionTarget;

  return (
    <View style={[styles.root, { backgroundColor: t.background }]}>
      {/* Android 13+: messages go soft under the header and the composer, on top of the fades. */}
      <ProgressiveBlurEdges
        style={styles.flex}
        top={headerHeight + 34}
        bottom={overlayHeight + bottomOffset + 24}
      >
      <FlatList
        ref={listRef}
        inverted
        data={items}
        keyExtractor={(i) => i.key}
        renderItem={renderItem}
        onScroll={onScroll}
        scrollEventThrottle={32}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onEndReached={() => {
          if (th.hasMore) th.loadOlder();
        }}
        onEndReachedThreshold={0.4}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={<View style={{ height: overlayHeight + bottomOffset + 10 }} />}
        ListFooterComponent={
          <View
            style={{
              height: headerHeight + 18,
              justifyContent: 'flex-end',
              alignItems: 'center',
            }}
          >
            {th.loadingOlder ? (
              <ShimmerLine width={96} height={10} accessibilityLabel="Ältere Nachrichten laden" style={styles.olderLoader} />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          !th.loaded ? (
            <ThreadSkeleton style={styles.firstLoader} />
          ) : th.error && !th.error.retry ? (
            <View style={styles.loadError}>
              <Text style={[styles.loadErrorText, { color: t.textSecondary }]}>{th.error.message}</Text>
              <Pressable accessibilityRole="button" onPress={() => th.refresh()} hitSlop={8}>
                <Text style={[styles.loadErrorAction, { color: t.link }]}>Erneut versuchen</Text>
              </Pressable>
            </View>
          ) : null
        }
      />
      </ProgressiveBlurEdges>

      {/* Top fade + floating glass header (content scrolls underneath, ref 8). */}
      <LinearGradient
        pointerEvents="none"
        colors={[t.background, t.background, transparent]}
        locations={[0, 0.55, 1]}
        style={[styles.topFade, { height: headerHeight + 34 }]}
      />
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        {headerLeft ?? (
          <GlassCircleButton accessibilityLabel="Zurück" onPress={() => router.back()}>
            <Feather name="chevron-left" size={26} color={t.icon} />
          </GlassCircleButton>
        )}
        {/* Equal-width buttons on both sides keep the pill centered. */}
        <View style={styles.pillSlot}>
          {thread ? (
            <GlassPillHeader
              avatars={bots.map((b) => b.avatar)}
              names={bots.map((b) => b.name)}
              title={title}
              onPress={() => setBotSheetOpen(true)}
              style={styles.pill}
            />
          ) : null}
        </View>
        {headerRight ?? (
          <GlassCircleButton
            accessibilityLabel="Computer"
            onPress={() => router.push(`/chat/computer/${encodeURIComponent(threadId)}` as Href)}
          >
            <Feather name="monitor" size={21} color={t.icon} />
          </GlassCircleButton>
        )}
      </View>

      {/* Bottom fade + composer. */}
      <ComposerFade
        height={overlayHeight + bottomOffset + 24}
        focused={composerFocused && keyboardHeight > 0}
      />
      {/* A first message on its way (starter) already counts as working. */}
      <WorkingGlow active={th.isStreaming || !!starter?.autoSend} />
      {showScrollDown ? (
        <ScrollToBottomButton
          onPress={scrollToBottom}
          style={[styles.scrollDown, { bottom: overlayHeight + bottomOffset + 12 }]}
        />
      ) : null}
      <View
        style={[styles.bottom, { bottom: bottomOffset }]}
        onLayout={(e) => setOverlayHeight(Math.round(e.nativeEvent.layout.height))}
      >
        {replyTarget ? (
          <View style={[styles.replyBar, { backgroundColor: t.surface }, haloShadow(t)]}>
            <Feather name="corner-up-left" size={16} color={t.textSecondary} />
            <Text numberOfLines={1} style={[styles.replyText, { color: t.textSecondary }]}>
              {messagePreview(replyTarget.parts)}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Antwort abbrechen"
              hitSlop={8}
              onPress={() => setReplyTarget(null)}
            >
              <Feather name="x" size={18} color={t.textSecondary} />
            </Pressable>
          </View>
        ) : null}
        {queued ? (
          <View style={[styles.replyBar, { backgroundColor: t.surface }, haloShadow(t)]}>
            <Feather name="clock" size={16} color={t.textSecondary} />
            <Text numberOfLines={1} style={[styles.replyText, { color: t.textSecondary }]}>
              {`Wird gleich gesendet: ${queued.text || 'Bild'}`}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Nachricht zurückholen"
              hitSlop={8}
              onPress={unqueue}
            >
              <Feather name="x" size={18} color={t.textSecondary} />
            </Pressable>
          </View>
        ) : null}
        <Composer
          botName={botName}
          value={draft}
          onChangeText={setDraft}
          onSend={onSend}
          images={images}
          onRemoveImage={(i) => setImages((prev) => prev.filter((_, idx) => idx !== i))}
          onPickImage={pickImage}
          onTakePhoto={takePhoto}
          onPickFile={() => soon()}
          onStartRecording={voice.start}
          onFocusChange={setComposerFocused}
          mentionCandidates={mentionCandidates}
          onMention={(c) => setMentions((prev) => (prev.some((p) => p.id === c.id) ? prev : [...prev, c]))}
        />
      </View>

      <VoiceScreen voice={voice} agentName={bots.length > 1 ? 'Alle Agenten' : (bots[0]?.name ?? 'Mecky')} />

      {review && reviewPart ? (
        <ReviewScreen
          key={review.actionId}
          visible={review.open}
          part={reviewPart.part}
          error={review.error}
          disabled={th.isStreaming}
          onSubmit={async () => {
            setReview((r) => (r ? { ...r, error: null } : r));
            await onApprovalApprove(reviewPart.part, reviewPart.message);
          }}
          onChange={(changes) => requestChanges(review.actionId, changes)}
          onClose={() => setReview((r) => (r ? { ...r, open: false } : r))}
        />
      ) : null}

      <MessageActionSheet
        visible={!!actionMessage}
        onClose={() => setActionTarget(null)}
        onReact={(emoji) => {
          const m = actionMessage;
          if (m) react(m.id, emoji).catch(() => {});
        }}
        onMoreReactions={() => soon()}
        onReply={() => {
          const m = actionMessage;
          if (m) setReplyTarget(m);
        }}
        onStartThread={() => soon()}
        onMarkUnread={() => {
          const m = actionMessage;
          if (m) setNewBeforeId(m.id);
        }}
        onCopy={() => {
          const m = actionMessage;
          if (!m) return;
          Clipboard.setStringAsync(copyText(m))
            .then(() => showSnackbar({ message: 'Kopiert', duration: 1500 }))
            .catch(() => {});
        }}
      />
      <ImageZoomModal
        visible={!!gallery}
        images={gallery?.urls ?? []}
        initialIndex={gallery?.index ?? 0}
        title={gallery && gallery.urls.length > 1 ? 'Bilder' : 'Bild'}
        thumbnails
        onClose={() => setGallery(null)}
      />
      <FileSheet
        visible={!!file}
        onClose={() => setFile(null)}
        name={file?.name ?? ''}
        content={file?.content ?? null}
        loading={file?.loading}
        error={file?.error}
      />
      {botSheetOpen ? (
        <BotSheet
          visible
          onClose={() => setBotSheetOpen(false)}
          bots={bots}
          threadId={threadId}
          onCall={(bot) => {
            setBotSheetOpen(false);
            router.push({ pathname: '/settings/dev-voice', params: { botId: bot.id, name: bot.name, avatar: JSON.stringify(bot.avatar) } } as Href);
          }}
          onSave={async (id, patch) => {
            await actions.updateBot(id, patch);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  listContent: { paddingHorizontal: chatSize.screenPadH, flexGrow: 1 },
  msg: { marginBottom: 8 },
  botName: {
    fontFamily: chatFont.medium,
    fontSize: 13,
    marginLeft: 6,
    marginBottom: 4,
    marginTop: 6,
  },
  typing: { marginTop: 8, marginBottom: 6 },
  failedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 5,
    marginTop: -2,
    marginBottom: 10,
  },
  failedText: { fontFamily: chatFont.regular, fontSize: 13 },
  failedAction: { fontFamily: chatFont.semiBold },
  olderLoader: { marginBottom: 8 },
  firstLoader: { marginTop: 8 },
  loadError: {
    alignItems: 'center',
    paddingHorizontal: 32,
    paddingVertical: 40,
    gap: 10,
  },
  loadErrorText: {
    fontFamily: chatFont.regular,
    fontSize: 15,
    textAlign: 'center',
  },
  loadErrorAction: { fontFamily: chatFont.semiBold, fontSize: 15 },
  topFade: { position: 'absolute', top: 0, left: 0, right: 0 },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: chatSize.controlInset,
  },
  pillSlot: { flex: 1, alignItems: 'center', paddingHorizontal: 8 },
  pill: { flexShrink: 1 },
  bottom: { position: 'absolute', left: 0, right: 0 },
  scrollDown: { position: 'absolute', right: 30 },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: chatSize.controlInset + chatSize.control + 10,
    marginBottom: 8,
    marginRight: chatSize.controlInset,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 18,
  },
  replyText: { flex: 1, fontFamily: chatFont.regular, fontSize: 14 },
});
