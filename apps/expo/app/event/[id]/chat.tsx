import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, FlatList, Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import EventChatBubble from '@/components/event-chat/EventChatBubble';
import EventChatComposer from '@/components/event-chat/EventChatComposer';
import { PRIVACY_NOTE } from '@/components/event-chat/copy';
import { BlackPillButton } from '@/components/chat/BlackPillButton';
import { ChatSheetsProvider, useChatSheets } from '@/components/chat/ChatSheetsProvider';
import { DayStamp, formatDayStamp } from '@/components/chat/DayStamp';
import { GlassCircleButton } from '@/components/chat/GlassCircleButton';
import { MessageActionSheet } from '@/components/chat/MessageActionSheet';
import { chatFont, chatSize, haloShadow, useChatTokens } from '@/components/chat/tokens';
import ImageZoomModal from '@/components/ImageZoomModal';
import { ChatSkeleton } from '@/components/event-chat/ChatSkeleton';
import { GroupChatStack, useOrgChatFaces } from '@/components/org/GroupChatStack';
import { useRequireAuth } from '@/context/AuthGateContext';
import { useSnackbar } from '@/context/SnackbarContext';
import { useEventChat } from '@/hooks/useEventChat';
import { useGoBack } from '@/hooks/useGoBack';
import { setActiveConversationId } from '@/lib/active-conversation';
import { eventChatErrorText, isOrgChatId, ORG_CHAT_PREFIX, type PickedPhoto } from '@/lib/event-chat/api';
import { eventPhase, peopleLabel, PHASE_HINT, rowLayout } from '@/lib/event-chat/logic';
import type { EventChatMessage } from '@/lib/event-chat/types';

const ORG_HINT = 'Hier schreiben alle Mitglieder und das Team miteinander. Nur Mitglieder können mitlesen.';

export default function EventChatScreen() {
  return (
    <ChatSheetsProvider>
      <Stack.Screen options={{ headerShown: false }} />
      <EventChat />
    </ChatSheetsProvider>
  );
}

/** How much of the screen the keyboard covers (same measurement as the DM screen). */
function useKeyboardOverlap(): number {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      setOverlap(Math.max(0, Dimensions.get('screen').height - e.endCoordinates.screenY));
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setOverlap(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return overlap;
}

function EventChat() {
  const { id, join: joinParam } = useLocalSearchParams<{ id: string; join?: string }>();
  const t = useChatTokens();
  const router = useRouter();
  const goBack = useGoBack();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardOverlap();
  const requireAuth = useRequireAuth();
  const { showSnackbar } = useSnackbar();
  const { openMenu, confirm } = useChatSheets();
  const chat = useEventChat(id);
  // Org member chats (id `org-<account>`) use this screen too; only words and links differ.
  const isOrg = isOrgChatId(id);
  const orgId = isOrg ? id.slice(ORG_CHAT_PREFIX.length) : '';
  const orgFaces = useOrgChatFaces(orgId, isOrg);
  const { status, state, messages, join } = chat;

  const [joining, setJoining] = useState(false);
  const [target, setTarget] = useState<EventChatMessage | null>(null);
  const [replyTo, setReplyTo] = useState<EventChatMessage | null>(null);
  const [zoom, setZoom] = useState<{ images: string[]; index: number } | null>(null);

  const attempt = useCallback(
    async (run: () => Promise<unknown>, done?: string) => {
      try {
        await run();
        if (done) showSnackbar({ message: done });
      } catch (err) {
        showSnackbar({ message: eventChatErrorText(err) });
      }
    },
    [showSnackbar],
  );

  const handleJoin = useCallback(async () => {
    if (!chat.signedIn) {
      requireAuth(() => {});
      return;
    }
    setJoining(true);
    await attempt(join);
    setJoining(false);
  }, [chat.signedIn, requireAuth, attempt, join]);

  // Came from "Event-Chat beitreten" in the invitation: that tap was the decision, do not ask twice.
  const autoJoined = useRef(false);
  useEffect(() => {
    if (joinParam !== '1' || status !== 'join' || autoJoined.current || state?.removed) return;
    autoJoined.current = true;
    void handleJoin();
  }, [joinParam, status, state?.removed, handleJoin]);

  // No banner for the chat that is on screen.
  useFocusEffect(
    useCallback(() => {
      setActiveConversationId(id);
      return () => setActiveConversationId(null);
    }, [id]),
  );

  const handleSend = (body: string, photos: PickedPhoto[]) => {
    const quoted = replyTo;
    setReplyTo(null);
    void attempt(() => chat.send(body, photos, quoted));
  };

  const { react } = chat;
  const handleReaction = useCallback(
    (m: EventChatMessage, emoji: string, on: boolean) => void attempt(() => react(m.id, emoji, on)),
    [attempt, react],
  );
  const handlePhoto = useCallback((m: EventChatMessage, index: number) => setZoom({ images: m.photos.map((p) => p.url), index }), []);
  const handlePerson = useCallback(
    (username: string) => router.push({ pathname: '/user/[username]', params: { username } }),
    [router],
  );
  const { retry, discard } = chat;
  const handleRetry = useCallback(
    (m: EventChatMessage) =>
      openMenu({
        title: 'Nicht gesendet',
        items: [
          { label: 'Erneut senden', icon: 'refresh-cw', iconSet: 'feather', onPress: () => void attempt(() => retry(m.id)) },
          { label: 'Verwerfen', icon: 'trash-2', iconSet: 'feather', destructive: true, onPress: () => discard(m.id) },
        ],
      }),
    [openMenu, attempt, retry, discard],
  );

  const deleteMessage = async (m: EventChatMessage) => {
    // iOS cannot present the confirm sheet while the action sheet's window is still closing.
    if (Platform.OS === 'ios') await new Promise((r) => setTimeout(r, 400));
    const ok = await confirm({
      title: 'Nachricht löschen?',
      message: m.own ? 'Sie wird für alle im Chat gelöscht.' : `Die Nachricht von ${m.name} wird für alle im Chat gelöscht.`,
      confirmLabel: 'Löschen',
      destructive: true,
    });
    if (ok) await attempt(() => chat.remove(m.id));
  };

  const openEvent = () =>
    isOrg
      ? router.push({ pathname: '/account/[id]', params: { id: orgId } } as never)
      : router.dismissTo({ pathname: '/event/[id]', params: { id } });
  const openPhotos = () => router.push({ pathname: '/event/[id]/chat-photos' as any, params: { id } });
  const openPeople = () => router.push({ pathname: '/event/[id]/chat-people' as any, params: { id, organiser: state?.organiser ? '1' : '' } });

  const leave = async () => {
    const ok = await confirm({
      title: isOrg ? 'Gruppenchat verlassen?' : 'Event-Chat verlassen?',
      message: isOrg
        ? 'Deine Nachrichten bleiben im Chat. Solange du Mitglied bist, kannst du jederzeit wieder beitreten.'
        : 'Deine Nachrichten bleiben im Chat. Du kannst jederzeit wieder beitreten.',
      confirmLabel: 'Verlassen',
      destructive: true,
    });
    if (!ok) return;
    try {
      await chat.leave();
      goBack();
    } catch (err) {
      showSnackbar({ message: eventChatErrorText(err) });
    }
  };

  const openOptions = () =>
    openMenu({
      anchor: 'top-right',
      items: [
        [
          { label: 'Fotos', icon: 'image', iconSet: 'feather', onPress: openPhotos },
          { label: 'Personen', icon: 'users', iconSet: 'feather', onPress: openPeople },
          isOrg
            ? { label: 'Organisation ansehen', icon: 'home', iconSet: 'feather', onPress: openEvent }
            : { label: 'Event ansehen', icon: 'calendar', iconSet: 'feather', onPress: openEvent },
        ],
        [
          {
            label: state?.muted ? 'Stummschaltung aufheben' : 'Stummschalten',
            icon: state?.muted ? 'bell' : 'bell-off',
            iconSet: 'feather',
            onPress: () => void attempt(() => chat.mute(!state?.muted), state?.muted ? 'Du bekommst wieder Mitteilungen' : 'Chat stummgeschaltet'),
          },
          { label: 'Verlassen', icon: 'log-out', iconSet: 'feather', destructive: true, onPress: () => void leave() },
        ],
      ],
    });

  const renderItem = ({ item, index }: { item: EventChatMessage; index: number }) => {
    const layout = rowLayout(messages, index);
    return (
      <View>
        {layout.newDay ? <DayStamp label={formatDayStamp(item.created_at)} style={{ color: t.textSecondary }} /> : null}
        <EventChatBubble
          message={item}
          first={layout.first}
          last={layout.last}
          onLongPress={setTarget}
          onToggleReaction={handleReaction}
          onOpenPhoto={handlePhoto}
          onOpenPerson={handlePerson}
          onRetry={handleRetry}
        />
      </View>
    );
  };

  const headerHeight = insets.top + 6 + chatSize.control + 10;
  const event = state?.event;

  return (
    <View style={[styles.fill, { backgroundColor: t.background }]}>
      {status === 'loading' ? (
        <ChatSkeleton paddingTop={headerHeight + 12} paddingBottom={insets.bottom + 76} />
      ) : status === 'error' ? (
        <View style={styles.center}>
          <Text style={[styles.title, { color: t.textPrimary }]}>Der Chat lädt gerade nicht</Text>
          <Text style={[styles.text, { color: t.textSecondary }]}>{chat.error}</Text>
          <BlackPillButton label="Erneut versuchen" onPress={chat.reload} style={styles.button} />
        </View>
      ) : status === 'join' ? (
        <View style={[styles.center, { paddingBottom: insets.bottom + 24 }]}>
          {isOrg ? (
            <View style={styles.stack}><GroupChatStack faces={orgFaces.faces} total={orgFaces.total} loading={orgFaces.loading} size={64} /></View>
          ) : event?.image_url ? (
            <Image source={{ uri: event.image_url }} style={[styles.cover, { backgroundColor: t.skeleton }]} contentFit="cover" />
          ) : null}
          {state?.removed ? (
            <>
              <Text style={[styles.title, { color: t.textPrimary }]}>Kein Zugang mehr</Text>
              <Text style={[styles.text, { color: t.textSecondary }]}>
                {isOrg ? 'Die Organisation hat dich aus diesem Chat entfernt.' : 'Der Veranstalter hat dich aus diesem Chat entfernt.'}
              </Text>
            </>
          ) : (
            <>
              <Text style={[styles.title, { color: t.textPrimary }]}>{isOrg ? 'Zurück in den Gruppenchat' : 'Komm in den Event-Chat'}</Text>
              <Text style={[styles.text, { color: t.textSecondary }]}>
                {isOrg ? ORG_HINT : PHASE_HINT[eventPhase(event?.date)]} {PRIVACY_NOTE}
              </Text>
              <BlackPillButton label="Beitreten" onPress={() => void handleJoin()} loading={joining} style={styles.button} />
              {state && state.members > 0 ? (
                <Text style={[styles.small, { color: t.textSecondary }]}>{peopleLabel(state.members)} dabei</Text>
              ) : null}
            </>
          )}
        </View>
      ) : (
        <>
          {messages.length === 0 ? (
            <View style={styles.center}>
              {isOrg ? (
                <View style={styles.stack}><GroupChatStack faces={orgFaces.faces} total={orgFaces.total} loading={orgFaces.loading} size={64} /></View>
              ) : null}
              <Text style={[styles.title, { color: t.textPrimary }]}>Schreib die erste Nachricht</Text>
              <Text style={[styles.text, { color: t.textSecondary }]}>{isOrg ? ORG_HINT : PHASE_HINT[eventPhase(event?.date)]}</Text>
            </View>
          ) : (
            <FlatList
              data={messages}
              keyExtractor={(m) => m.id}
              renderItem={renderItem}
              inverted
              style={styles.fill}
              contentContainerStyle={{ paddingTop: 8, paddingBottom: headerHeight + 12 }}
              onEndReached={() => void chat.loadOlder()}
              onEndReachedThreshold={0.4}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
            />
          )}
          <View style={{ paddingBottom: keyboard > 0 ? keyboard : insets.bottom }}>
            <EventChatComposer
              onSend={handleSend}
              replyTo={replyTo}
              onCancelReply={() => setReplyTo(null)}
              onError={(message) => showSnackbar({ message })}
            />
          </View>
        </>
      )}

      <LinearGradient
        pointerEvents="none"
        colors={[t.background, t.background, `${t.background}00`]}
        locations={[0, 0.55, 1]}
        style={[styles.topFade, { height: headerHeight + 24 }]}
      />
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <GlassCircleButton accessibilityLabel="Zurück" onPress={goBack}>
          <Feather name="chevron-left" size={26} color={t.icon} />
        </GlassCircleButton>
        {event ? (
          <Pressable
            onPress={status === 'ready' ? openPeople : openEvent}
            accessibilityRole="button"
            accessibilityLabel={`${event.title}, ${peopleLabel(state?.members ?? 0)}`}
            style={({ pressed }) => [styles.pill, { backgroundColor: t.surface, opacity: pressed ? 0.8 : 1 }, haloShadow(t)]}
          >
            {event.image_url ? <Image source={{ uri: event.image_url }} style={styles.pillImage} contentFit="cover" /> : null}
            <View style={styles.pillText}>
              <Text style={[styles.pillTitle, { color: t.textPrimary }]} numberOfLines={1}>{event.title}</Text>
              <Text style={[styles.pillMeta, { color: t.textSecondary }]} numberOfLines={1}>{peopleLabel(state?.members ?? 0)}</Text>
            </View>
          </Pressable>
        ) : (
          <View style={styles.fill} />
        )}
        {status === 'ready' ? (
          <GlassCircleButton accessibilityLabel="Mehr" onPress={openOptions}>
            <Feather name="more-horizontal" size={24} color={t.icon} />
          </GlassCircleButton>
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>

      <MessageActionSheet
        visible={!!target}
        onClose={() => setTarget(null)}
        onReact={(emoji) => target && handleReaction(target, emoji, !target.reactions.some((r) => r.emoji === emoji && r.mine))}
        onReply={() => setReplyTo(target)}
        onCopy={target?.body ? () => void Clipboard.setStringAsync(target.body) : undefined}
        onReport={target && !target.own ? () => void attempt(() => chat.report(target.id), 'Danke, die Nachricht wurde gemeldet') : undefined}
        onDelete={target && (target.own || state?.organiser) ? () => void deleteMessage(target) : undefined}
      />
      <ImageZoomModal visible={!!zoom} images={zoom?.images ?? []} initialIndex={zoom?.index ?? 0} onClose={() => setZoom(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  cover: { width: 132, height: 132, borderRadius: 32, borderCurve: 'continuous', marginBottom: 22 },
  title: { fontFamily: chatFont.bold, fontSize: 24, letterSpacing: -0.4, textAlign: 'center' },
  text: { fontFamily: chatFont.regular, fontSize: 16, lineHeight: 22, textAlign: 'center', marginTop: 8 },
  small: { fontFamily: chatFont.regular, fontSize: 14, marginTop: 14 },
  button: { marginTop: 22 },
  topFade: { position: 'absolute', top: 0, left: 0, right: 0 },
  header: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: chatSize.controlInset },
  headerSpacer: { width: chatSize.control },
  pill: { flex: 1, height: chatSize.control, borderRadius: chatSize.control / 2, flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 7, paddingRight: 16 },
  stack: { marginBottom: 20 },
  pillImage: { width: 30, height: 30, borderRadius: 15 },
  pillText: { flex: 1, paddingLeft: 2 },
  pillTitle: { fontFamily: chatFont.semiBold, fontSize: 15 },
  pillMeta: { fontFamily: chatFont.regular, fontSize: 12 },
});
