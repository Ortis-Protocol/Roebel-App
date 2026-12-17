import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import UserAvatarWithFrame from '@/components/UserAvatarWithFrame';
import { ReplyQuote } from '@/components/chat/ReplyQuote';
import { chatFont, chatSize, useChatTokens } from '@/components/chat/tokens';
import { splitLinks } from '@/lib/event-chat/logic';
import type { EventChatMessage } from '@/lib/event-chat/types';

const PHOTO_WIDTH = 232;
const GAP = 3;
const TILE = (PHOTO_WIDTH - GAP) / 2;

type Props = {
  message: EventChatMessage;
  first: boolean;
  last: boolean;
  onLongPress: (m: EventChatMessage) => void;
  onToggleReaction: (m: EventChatMessage, emoji: string, on: boolean) => void;
  onOpenPhoto: (m: EventChatMessage, index: number) => void;
  onOpenPerson: (username: string) => void;
  onRetry: (m: EventChatMessage) => void;
};

function EventChatBubble({ message: m, first, last, onLongPress, onToggleReaction, onOpenPhoto, onOpenPerson, onRetry }: Props) {
  const t = useChatTokens();
  const canAct = !m.deleted && !m.delivery;
  const textColor = m.own ? t.bubbleUserText : t.bubbleBotText;
  const time = new Date(m.created_at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const longPress = canAct ? () => onLongPress(m) : undefined;
  const single = m.photos.length === 1;

  return (
    <View style={[styles.row, m.own && styles.rowOwn, first && styles.rowFirst]}>
      {m.own ? null : (
        <View style={styles.avatarSlot}>
          {last ? (
            <Pressable
              onPress={() => m.username && onOpenPerson(m.username)}
              disabled={!m.username}
              accessibilityRole="button"
              accessibilityLabel={`Profil von ${m.name}`}
              hitSlop={6}
            >
              <UserAvatarWithFrame size={28} uri={m.avatar_url} fallbackInitial={m.name[0]?.toUpperCase()} frameAssetUrl={null} />
            </Pressable>
          ) : null}
        </View>
      )}
      <View style={[styles.wrapper, m.own && styles.wrapperOwn]}>
        {first && !m.own ? (
          <View style={styles.nameRow}>
            <Text style={[styles.name, { color: t.textSecondary }]} numberOfLines={1}>{m.name}</Text>
            {m.organiser ? (
              <View style={[styles.tag, { backgroundColor: t.chipBackground }]}>
                <Text style={[styles.tagText, { color: t.textPrimary }]}>Veranstalter</Text>
              </View>
            ) : null}
          </View>
        ) : null}
        {m.reply_to ? <ReplyQuote preview={`${m.reply_to.name ? `${m.reply_to.name}: ` : ''}${m.reply_to.text}`} align={m.own ? 'right' : 'left'} style={styles.quote} /> : null}

        {m.deleted ? (
          <View style={[styles.bubble, { backgroundColor: t.chipBackground }]}>
            <Text style={[styles.deleted, { color: t.textSecondary }]}>Nachricht gelöscht</Text>
          </View>
        ) : (
          <>
            {m.photos.length > 0 ? (
              <View style={[styles.photos, m.delivery === 'sending' && styles.dim]}>
                {m.photos.map((p, i) => (
                  <Pressable
                    key={p.path}
                    onPress={() => onOpenPhoto(m, i)}
                    onLongPress={longPress}
                    delayLongPress={300}
                    accessibilityRole="imagebutton"
                    accessibilityLabel={`Foto ${i + 1} von ${m.photos.length}, ${m.own ? 'von dir' : `von ${m.name}`}`}
                  >
                    <Image
                      // The signed address changes with every refresh; the file behind the path never does.
                      source={{ uri: p.url, cacheKey: p.path }}
                      style={[
                        { backgroundColor: t.skeleton },
                        single
                          ? { width: PHOTO_WIDTH, height: Math.min(300, Math.max(130, (PHOTO_WIDTH * p.h) / p.w)) }
                          : { width: m.photos.length % 2 === 1 && i === 0 ? PHOTO_WIDTH : TILE, height: TILE },
                      ]}
                      contentFit="cover"
                      recyclingKey={p.path}
                    />
                  </Pressable>
                ))}
              </View>
            ) : null}
            {m.body ? (
              <Pressable
                onLongPress={longPress}
                delayLongPress={300}
                style={[styles.bubble, { backgroundColor: m.own ? t.bubbleUser : t.bubbleBot }, m.delivery === 'sending' && styles.dim]}
              >
                <Text style={[styles.text, { color: textColor }]}>
                  {splitLinks(m.body).map((part, i) =>
                    part.url ? (
                      <Text key={i} style={styles.link} accessibilityRole="link" onPress={() => Linking.openURL(part.url!).catch(() => {})}>
                        {part.text}
                      </Text>
                    ) : (
                      part.text
                    ),
                  )}
                </Text>
              </Pressable>
            ) : null}
          </>
        )}

        {m.reactions.length > 0 ? (
          <View style={[styles.reactions, m.own && styles.reactionsOwn]}>
            {m.reactions.map((r) => (
              <Pressable
                key={r.emoji}
                onPress={() => onToggleReaction(m, r.emoji, !r.mine)}
                accessibilityRole="button"
                accessibilityState={{ selected: r.mine }}
                accessibilityLabel={`${r.emoji}, ${r.count}`}
                hitSlop={6}
                style={[styles.reaction, { backgroundColor: t.chipBackground, borderColor: r.mine ? t.textPrimary : t.chipBackground }]}
              >
                <Text style={styles.reactionEmoji}>{r.emoji}</Text>
                {r.count > 1 ? <Text style={[styles.reactionCount, { color: t.textPrimary }]}>{r.count}</Text> : null}
              </Pressable>
            ))}
          </View>
        ) : null}

        {m.delivery === 'failed' ? (
          <Pressable onPress={() => onRetry(m)} hitSlop={10} style={styles.failed} accessibilityRole="button">
            <Feather name="alert-circle" size={13} color={t.recordingRed} />
            <Text style={[styles.time, { color: t.recordingRed }]}>Nicht gesendet. Tippen für Optionen</Text>
          </Pressable>
        ) : last ? (
          <Text style={[styles.time, styles.timeGap, { color: t.textSecondary }]}>{m.delivery ? 'Wird gesendet …' : time}</Text>
        ) : null}
      </View>
    </View>
  );
}

export default React.memo(EventChatBubble);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', paddingHorizontal: chatSize.screenPadH, marginTop: 3 },
  rowOwn: { justifyContent: 'flex-end' },
  rowFirst: { marginTop: 12 },
  avatarSlot: { width: 36, justifyContent: 'flex-end' },
  wrapper: { maxWidth: chatSize.bubbleMaxWidth, alignItems: 'flex-start' },
  wrapperOwn: { alignItems: 'flex-end' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4, marginLeft: 4 },
  name: { fontFamily: chatFont.medium, fontSize: 13, flexShrink: 1 },
  tag: { borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 },
  tagText: { fontFamily: chatFont.medium, fontSize: 11 },
  quote: { maxWidth: '100%', marginLeft: 4, marginBottom: 4 },
  bubble: {
    paddingHorizontal: chatSize.bubblePadH,
    paddingVertical: chatSize.bubblePadV,
    borderRadius: chatSize.bubbleRadius,
    borderCurve: 'continuous',
  },
  text: { fontFamily: chatFont.regular, fontSize: 17, lineHeight: 22 },
  deleted: { fontFamily: chatFont.regular, fontSize: 15 },
  link: { textDecorationLine: 'underline' },
  photos: {
    width: PHOTO_WIDTH,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GAP,
    borderRadius: chatSize.bubbleRadius,
    borderCurve: 'continuous',
    overflow: 'hidden',
    marginBottom: 3,
  },
  dim: { opacity: 0.6 },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  reactionsOwn: { justifyContent: 'flex-end' },
  reaction: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 13, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  reactionEmoji: { fontSize: 14 },
  reactionCount: { fontFamily: chatFont.medium, fontSize: 12 },
  failed: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  time: { fontFamily: chatFont.regular, fontSize: 12 },
  timeGap: { marginTop: 4, marginHorizontal: 4 },
});
