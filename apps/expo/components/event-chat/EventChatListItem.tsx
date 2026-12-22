import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { chatFont, useChatTokens } from '@/components/chat/tokens';
import { AVATAR_RADIUS, AVATAR_SIZE, formatTimestamp } from '@/components/messages/ConversationListItem';
import type { EventChatInboxRow } from '@/lib/event-chat/types';
import { isOrgChatId } from '@/lib/event-chat/api';

/** An event chat in the inbox: same row as a DM, with the event picture. */
export default function EventChatListItem({ chat, onPress }: { chat: EventChatInboxRow; onPress: () => void }) {
  const t = useChatTokens();
  const unread = chat.unread > 0;
  const preview = chat.preview ?? 'Noch keine Nachrichten';
  const org = isOrgChatId(chat.event_id);
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: t.chipBackground }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${org ? 'Gruppenchat' : 'Event-Chat'} ${chat.title}, ${unread ? `${chat.unread} ungelesen, ` : ''}${preview}`}
    >
      {chat.image_url ? (
        <Image source={{ uri: chat.image_url }} style={[styles.picture, { backgroundColor: t.chipBackground }]} contentFit="cover" />
      ) : (
        <View style={[styles.picture, styles.center, { backgroundColor: t.chipBackground }]}>
          <Feather name={org ? 'users' : 'calendar'} size={24} color={t.textSecondary} />
        </View>
      )}
      <View style={styles.body}>
        <View style={styles.line}>
          <Text style={[styles.title, { color: t.textPrimary }, unread && styles.titleUnread]} numberOfLines={1}>{chat.title}</Text>
          <Text style={[styles.time, { color: unread && !chat.muted ? t.link : t.textSecondary }]}>{formatTimestamp(chat.last_at)}</Text>
        </View>
        <View style={[styles.line, styles.second]}>
          <Text style={[styles.preview, { color: unread ? t.textPrimary : t.textSecondary }]} numberOfLines={1}>{preview}</Text>
          {chat.muted ? <Feather name="bell-off" size={15} color={t.textSecondary} /> : null}
          {unread ? (
            <View style={[styles.badge, { backgroundColor: chat.muted ? t.textSecondary : t.link }]}>
              <Text style={styles.badgeText}>{chat.unread > 99 ? '99+' : chat.unread}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12, gap: 15 },
  picture: { width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_RADIUS, borderCurve: 'continuous' },
  center: { alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  second: { marginTop: 4 },
  title: { flex: 1, fontSize: 17, fontFamily: chatFont.medium, letterSpacing: -0.2 },
  titleUnread: { fontFamily: chatFont.semiBold },
  time: { fontSize: 15, fontFamily: chatFont.regular },
  preview: { flex: 1, fontSize: 16, fontFamily: chatFont.regular, letterSpacing: -0.1 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#FFFFFF', fontFamily: chatFont.semiBold, fontSize: 12 },
});
