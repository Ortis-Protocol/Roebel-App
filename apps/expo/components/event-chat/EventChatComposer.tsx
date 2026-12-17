import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { GlassCircleButton } from '@/components/chat/GlassCircleButton';
import { chatFont, chatSize, haloShadow, useChatTokens } from '@/components/chat/tokens';
import type { PickedPhoto } from '@/lib/event-chat/api';
import type { EventChatMessage } from '@/lib/event-chat/types';

const MAX_PHOTOS = 6;

type Props = {
  onSend: (body: string, photos: PickedPhoto[]) => void;
  replyTo: EventChatMessage | null;
  onCancelReply: () => void;
  onError: (message: string) => void;
};

/** Same anatomy as the DM and Mecky composers: floating circle + pill; the circle picks photos. */
export default function EventChatComposer({ onSend, replyTo, onCancelReply, onError }: Props) {
  const t = useChatTokens();
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const canSend = text.trim().length > 0 || photos.length > 0;

  const pick = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_PHOTOS,
        orderedSelection: true,
        quality: 1,
      });
      if (result.canceled) return;
      setPhotos(result.assets.slice(0, MAX_PHOTOS).map((a) => ({ uri: a.uri, width: a.width, height: a.height })));
    } catch {
      onError('Deine Fotos konnten nicht geöffnet werden.');
    }
  };

  const send = () => {
    if (!canSend) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onSend(text.trim(), photos);
    setText('');
    setPhotos([]);
  };

  return (
    <View>
      {replyTo ? (
        <View style={styles.reply}>
          <Ionicons name="arrow-undo-outline" size={16} color={t.textSecondary} />
          <Text style={[styles.replyText, { color: t.textSecondary }]} numberOfLines={1}>
            {replyTo.own ? 'Du' : replyTo.name}: {replyTo.body || '📷 Foto'}
          </Text>
          <Pressable onPress={onCancelReply} hitSlop={12} accessibilityRole="button" accessibilityLabel="Antwort abbrechen">
            <Feather name="x" size={18} color={t.textSecondary} />
          </Pressable>
        </View>
      ) : null}
      {photos.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.previews} keyboardShouldPersistTaps="handled">
          {photos.map((p, i) => (
            <View key={p.uri}>
              <Image source={{ uri: p.uri }} style={[styles.preview, { backgroundColor: t.skeleton }]} contentFit="cover" />
              <Pressable
                onPress={() => setPhotos((all) => all.filter((x) => x.uri !== p.uri))}
                hitSlop={10}
                style={[styles.removePreview, { backgroundColor: t.primaryButton }]}
                accessibilityRole="button"
                accessibilityLabel={`Foto ${i + 1} entfernen`}
              >
                <Feather name="x" size={13} color={t.primaryButtonText} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}
      <View style={styles.row}>
        <GlassCircleButton accessibilityLabel="Fotos auswählen" onPress={pick}>
          <Feather name="image" size={21} color={t.icon} />
        </GlassCircleButton>
        <View style={[styles.pill, { backgroundColor: t.surface }, haloShadow(t)]}>
          <TextInput
            style={[styles.input, { color: t.textPrimary }]}
            value={text}
            onChangeText={setText}
            placeholder="Nachricht"
            placeholderTextColor={t.placeholder}
            selectionColor={t.textPrimary}
            multiline
            maxLength={2000}
            accessibilityLabel="Nachricht schreiben"
          />
          {canSend ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Senden"
              onPress={send}
              hitSlop={4}
              style={({ pressed }) => [styles.round, { backgroundColor: t.primaryButton, opacity: pressed ? 0.8 : 1 }]}
            >
              <Feather name="arrow-up" size={21} color={t.primaryButtonText} />
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  reply: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: chatSize.controlInset + 6, paddingTop: 8 },
  replyText: { flex: 1, fontFamily: chatFont.regular, fontSize: 14 },
  previews: { gap: 10, paddingHorizontal: chatSize.controlInset, paddingTop: 12 },
  preview: { width: 68, height: 68, borderRadius: 16, borderCurve: 'continuous' },
  removePreview: { position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: chatSize.controlInset, paddingTop: 8, paddingBottom: 10 },
  pill: { flex: 1, minHeight: chatSize.control, borderRadius: chatSize.control / 2, flexDirection: 'row', alignItems: 'flex-end', paddingRight: 4 },
  input: { flex: 1, fontFamily: chatFont.regular, fontSize: 17, lineHeight: 22, paddingLeft: 17, paddingRight: 8, paddingTop: 11, paddingBottom: 11, maxHeight: 140 },
  round: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
});
