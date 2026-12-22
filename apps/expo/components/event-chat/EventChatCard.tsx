import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { useBannerSurface } from '@/components/profile/bannerSurface';
import { fetchPeople, fetchSummary, knownMember } from '@/lib/event-chat/api';
import { useEventChatInbox } from '@/lib/event-chat/inbox-store';
import { eventPhase, PHASE_HINT, summaryLabel } from '@/lib/event-chat/logic';
import type { EventChatPerson, EventChatSummary } from '@/lib/event-chat/types';
import type { SigningAccount } from '@/lib/signed-request';

const ILLUSTRATION = require('@/assets/illustration/event-chat.webp');
const FACE = 34;
const MAX_FACES = 3;

type Props = { eventId: string; date: string | null | undefined };

/**
 * Entry to the event chat on the event page (where "Erfahrungen" used to be). Hidden while chats are
 * switched off. Shows the illustration; once you're in the chat, the faces of who's there instead
 * (members only, like the chat itself: profile pictures never leave the chat for outsiders).
 */
export default function EventChatCard({ eventId, date }: Props) {
  const router = useRouter();
  const { colors } = useTheme();
  const surface = useBannerSurface();
  const account = useActiveAccount() as SigningAccount | undefined;
  const { chats } = useEventChatInbox();
  const [summary, setSummary] = useState<EventChatSummary | null>(null);
  const [people, setPeople] = useState<EventChatPerson[]>([]);
  const inboxRow = chats.find((c) => c.event_id === eventId);
  const unread = inboxRow?.unread ?? 0;
  const member = !!inboxRow || knownMember(eventId);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      fetchSummary(eventId)
        .then((s) => {
          if (!alive) return;
          setSummary(s);
          if (s.enabled && member && account) {
            fetchPeople(account, eventId)
              .then((r) => alive && setPeople(r.people))
              .catch(() => {});
          }
        })
        .catch(() => {});
      return () => {
        alive = false;
      };
    }, [eventId, member, account]),
  );

  if (!summary?.enabled) return null;
  // Others first, then me; people with a picture before initials.
  const faces = [...people]
    .sort((a, b) => Number(a.me) - Number(b.me) || Number(!a.avatar_url) - Number(!b.avatar_url))
    .slice(0, MAX_FACES);
  const extra = Math.max(0, summary.members - faces.length);
  const meta = unread > 0 ? `${unread} ${unread === 1 ? 'neue Nachricht' : 'neue Nachrichten'}` : summaryLabel(summary.members, summary.messages);
  const ring = (surface.backgroundColor as string) ?? colors.surface;

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/event/[id]/chat' as any, params: { id: eventId } })}
      accessibilityRole="button"
      accessibilityLabel={`Event-Chat. ${PHASE_HINT[eventPhase(date)]}${meta ? `. ${meta}` : ''}`}
      style={({ pressed }) => [styles.card, surface, pressed && styles.pressed]}
    >
      {faces.length > 0 ? (
        <View style={styles.faces}>
          {faces.map((p, i) => (
            <View
              key={p.member_id}
              style={[styles.face, { borderColor: ring, backgroundColor: colors.surfaceSecondary, marginLeft: i === 0 ? 0 : -12, zIndex: MAX_FACES - i }]}
            >
              {p.avatar_url ? (
                <Image source={{ uri: p.avatar_url }} style={styles.faceImage} contentFit="cover" />
              ) : (
                <Text style={[styles.initials, { color: colors.textSecondary }]}>{(p.name || '?').slice(0, 1).toUpperCase()}</Text>
              )}
            </View>
          ))}
          {extra > 0 ? (
            <View style={[styles.face, { borderColor: ring, backgroundColor: colors.surfaceSecondary, marginLeft: -12 }]}>
              <Text style={[styles.more, { color: colors.textSecondary }]}>+{extra > 99 ? 99 : extra}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <Image source={ILLUSTRATION} style={styles.illustration} contentFit="contain" accessible={false} />
      )}
      <View style={styles.body}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Event-Chat</Text>
        <Text style={[styles.text, { color: colors.textPrimary }]}>{PHASE_HINT[eventPhase(date)]}</Text>
        {meta ? <Text style={[styles.meta, { color: unread > 0 ? colors.primary : colors.textSecondary }]}>{meta}</Text> : null}
      </View>
      <Feather name="chevron-right" size={20} color={colors.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 24, borderCurve: 'continuous' },
  pressed: { opacity: 0.7 },
  illustration: { width: 60, height: 60 },
  faces: { flexDirection: 'row', alignItems: 'center' },
  face: {
    width: FACE + 4,
    height: FACE + 4,
    borderRadius: (FACE + 4) / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  faceImage: { width: FACE, height: FACE, borderRadius: FACE / 2 },
  initials: { fontFamily: fontFamily.semiBold, fontSize: 14 },
  more: { fontFamily: fontFamily.semiBold, fontSize: 12 },
  body: { flex: 1, gap: 3 },
  title: { fontFamily: fontFamily.heading, fontSize: 17 },
  text: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 20 },
  meta: { fontFamily: fontFamily.medium, fontSize: 13 },
});
