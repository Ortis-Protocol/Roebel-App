import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { BlackPillButton } from '@/components/chat/BlackPillButton';
import { chatFont, useChatTokens } from '@/components/chat/tokens';

const ILLUSTRATION = require('@/assets/illustration/messages-empty.webp');

type Props = {
  /** This device has no XMTP inbox yet: the CTA activates private messages. */
  canActivate: boolean;
  activating: boolean;
  onActivate: () => void;
  onCompose: () => void;
};

/**
 * Empty inbox: sealed envelope in the textured flat style. One CTA: activate
 * private (end-to-end encrypted) messages while that's still open, otherwise
 * start a new chat.
 */
export function MessagesEmptyState({ canActivate, activating, onActivate, onCompose }: Props) {
  const t = useChatTokens();
  return (
    <View style={styles.wrap}>
      <Image
        source={ILLUSTRATION}
        style={styles.illustration}
        contentFit="contain"
        accessibilityIgnoresInvertColors
        accessible={false}
      />
      <Text style={[styles.title, { color: t.textPrimary }]}>Hier ist es noch ganz still</Text>
      <Text style={[styles.body, { color: t.textSecondary }]}>
        {canActivate
          ? 'Schreib Nachbarn, Vereinen und Geschäften in Röbel. Mit privaten Nachrichten kannst nur du und dein Gegenüber sie lesen.'
          : 'Schreib Nachbarn, Vereinen und Geschäften in Röbel. Tippe auf den Stift, um loszulegen.'}
      </Text>

      {canActivate ? (
        <>
          <BlackPillButton
            label="Private Nachrichten aktivieren"
            onPress={onActivate}
            loading={activating}
            style={styles.cta}
          />
          <View style={styles.note}>
            <Feather name="lock" size={13} color={t.textSecondary} />
            <Text style={[styles.noteText, { color: t.textSecondary }]}>Ende-zu-Ende-verschlüsselt</Text>
          </View>
          <Pressable
            onPress={onCompose}
            accessibilityRole="button"
            hitSlop={8}
            style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}
          >
            <Text style={[styles.linkText, { color: t.textPrimary }]}>Neue Nachricht schreiben</Text>
          </Pressable>
        </>
      ) : (
        <BlackPillButton label="Neue Nachricht" onPress={onCompose} style={styles.cta} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingHorizontal: 32, paddingTop: 28, paddingBottom: 24 },
  illustration: { width: 200, height: 200, marginBottom: 20 },
  title: {
    fontSize: 22,
    fontFamily: chatFont.bold,
    letterSpacing: -0.4,
    textAlign: 'center',
    marginBottom: 8,
  },
  body: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: chatFont.regular,
    textAlign: 'center',
    maxWidth: 320,
  },
  cta: { marginTop: 28 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  noteText: { fontSize: 13, fontFamily: chatFont.medium },
  link: { marginTop: 18, paddingVertical: 4 },
  linkText: { fontSize: 15, fontFamily: chatFont.semiBold },
});

export default MessagesEmptyState;
