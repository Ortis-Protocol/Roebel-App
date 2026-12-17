import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { fetchSummary } from '@/lib/event-chat/api';
import { useEventChatInbox } from '@/lib/event-chat/inbox-store';
import { eventPhase, PHASE_HINT, summaryLabel } from '@/lib/event-chat/logic';
import type { EventChatSummary } from '@/lib/event-chat/types';

type Props = { eventId: string; date: string | null | undefined };

/** Entry to the event chat on the event page (where "Erfahrungen" used to be). Hidden while chats are switched off. */
export default function EventChatCard({ eventId, date }: Props) {
  const router = useRouter();
  const { colors } = useTheme();
  const { chats } = useEventChatInbox();
  const [summary, setSummary] = useState<EventChatSummary | null>(null);
  const unread = chats.find((c) => c.event_id === eventId)?.unread ?? 0;

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      fetchSummary(eventId).then((s) => alive && setSummary(s)).catch(() => {});
      return () => {
        alive = false;
      };
    }, [eventId]),
  );

  if (!summary?.enabled) return null;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/event/[id]/chat' as any, params: { id: eventId } })}
      accessibilityRole="button"
      style={({ pressed }) => [styles.card, { backgroundColor: colors.surfaceSecondary }, pressed && styles.pressed]}
    >
      <View style={[styles.icon, { backgroundColor: colors.primary }]}>
        <Feather name="message-circle" size={22} color={colors.onPrimary} />
      </View>
      <View style={styles.body}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Event-Chat</Text>
        <Text style={[styles.text, { color: colors.textPrimary }]}>{PHASE_HINT[eventPhase(date)]}</Text>
        <Text style={[styles.meta, { color: colors.textSecondary }]}>
          {unread > 0 ? `${unread} ${unread === 1 ? 'neue Nachricht' : 'neue Nachrichten'}` : summaryLabel(summary.members, summary.messages)}
        </Text>
      </View>
      <Feather name="chevron-right" size={20} color={colors.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 20, borderCurve: 'continuous' },
  pressed: { opacity: 0.7 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 3 },
  title: { fontFamily: fontFamily.heading, fontSize: 17 },
  text: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 20 },
  meta: { fontFamily: fontFamily.regular, fontSize: 13 },
});
