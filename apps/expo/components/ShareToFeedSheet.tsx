/**
 * ShareToFeedSheet — shown right after something new reaches the Explore page
 * (an event, a marketplace listing, a service). It asks the author to announce
 * it with a feed post; „Im Feed teilen“ opens the composer with the item attached.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SheetModal from '@/components/ui/SheetModal';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';

export type ShareToFeedKind = 'event' | 'listing' | 'service' | 'deal' | 'org';

const COPY: Record<ShareToFeedKind, { title: string; body: string }> = {
  event: {
    title: 'Event eingereicht! Sag es deinen Nachbarn',
    body: 'Wir schauen kurz drüber. Teile schon jetzt einen Beitrag im Feed, damit Nachbarn davon erfahren. Sonst finden sie dein Event nur, wenn sie selbst danach suchen.',
  },
  listing: {
    title: 'Anzeige ist live! Sag es deinen Nachbarn',
    body: 'Teile einen Beitrag im Feed, damit Nachbarn davon erfahren. Sonst finden sie deine Anzeige nur, wenn sie selbst danach suchen.',
  },
  service: {
    title: 'Angebot ist live! Sag es deinen Nachbarn',
    body: 'Teile einen Beitrag im Feed, damit Nachbarn davon erfahren. Sonst finden sie dein Angebot nur, wenn sie selbst danach suchen.',
  },
  org: {
    title: 'Organisation angelegt! Stell sie vor',
    body: 'Sobald die Verwaltung sie freigibt, erscheint sie in der App. Teile schon jetzt einen Beitrag, damit Nachbarn wissen, dass es euch gibt.',
  },
  deal: {
    title: 'Angebot ist live! Sag es deinen Kunden',
    body: 'Teile einen Beitrag im Feed, damit Nachbarn davon erfahren. Sonst finden sie dein Angebot nur, wenn sie selbst danach suchen.',
  },
};

const FALLBACK_ICON: Record<ShareToFeedKind, keyof typeof Ionicons.glyphMap> = {
  event: 'calendar-outline',
  listing: 'pricetag-outline',
  service: 'construct-outline',
  deal: 'pricetags-outline',
  org: 'storefront-outline',
};

export type SharedEvent = {
  id: string;
  title: string;
  date: string;
  time?: string | null;
  location?: string | null;
  image_url?: string | null;
  category?: string | null;
};

/** Route to the post composer with the new event attached. */
export function eventPostRoute(event: SharedEvent) {
  return {
    pathname: '/create',
    params: {
      linkedEventId: event.id,
      linkedEventTitle: event.title,
      linkedEventDate: event.date,
      linkedEventTime: event.time || '',
      linkedEventLocation: event.location || '',
      linkedEventImageUrl: event.image_url || '',
      linkedEventCategory: event.category || '',
    },
  } as const;
}

type Props = {
  visible: boolean;
  kind: ShareToFeedKind;
  /** Name of the new item, shown under its picture. */
  itemTitle: string;
  imageUrl?: string | null;
  onShare: () => void;
  onClose: () => void;
};

export default function ShareToFeedSheet({ visible, kind, itemTitle, imageUrl, onShare, onClose }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const copy = COPY[kind];

  return (
    <SheetModal visible={visible} onRequestClose={onClose} onBackdropPress={onClose}>
      <View style={[styles.card, { backgroundColor: colors.sheet, marginBottom: Math.max(8, insets.bottom - 18) }]}>
        <View style={[styles.handle, { backgroundColor: colors.border }]} />
        <Pressable
          onPress={onClose}
          hitSlop={12}
          style={[styles.close, { backgroundColor: colors.surfaceSecondary }]}
          accessibilityRole="button"
          accessibilityLabel="Schließen"
        >
          <Ionicons name="close" size={20} color={colors.textPrimary} />
        </Pressable>

        <View style={[styles.preview, { backgroundColor: colors.surfaceSecondary }]}>
          {imageUrl ? (
            <Image source={{ uri: imageUrl }} style={styles.previewImage} contentFit="cover" accessible={false} />
          ) : (
            <View style={styles.previewIcon}>
              <Ionicons name={FALLBACK_ICON[kind]} size={28} color={colors.textSecondary} />
            </View>
          )}
          <Text style={[styles.previewTitle, { color: colors.textPrimary }]} numberOfLines={2}>
            {itemTitle}
          </Text>
        </View>

        <Text style={[styles.title, { color: colors.textPrimary }]} accessibilityRole="header">
          {copy.title}
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>{copy.body}</Text>

        <View style={styles.actions}>
          <Pressable onPress={onClose} style={styles.later} accessibilityRole="button">
            <Text style={[styles.laterText, { color: colors.textPrimary }]}>Nicht jetzt</Text>
          </Pressable>
          <Pressable
            onPress={onShare}
            style={({ pressed }) => [styles.share, { backgroundColor: colors.textPrimary, opacity: pressed ? 0.85 : 1 }]}
            accessibilityRole="button"
          >
            <Text style={[styles.shareText, { color: colors.background }]}>Im Feed teilen</Text>
          </Pressable>
        </View>
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 8, borderRadius: 40, paddingHorizontal: 24, paddingTop: 10, paddingBottom: 24 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 14 },
  close: { position: 'absolute', top: 20, right: 20, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, padding: 10, marginTop: 34, marginBottom: 22 },
  previewImage: { width: 64, height: 64, borderRadius: 14 },
  previewIcon: { width: 64, height: 64, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  previewTitle: { flex: 1, fontFamily: fontFamily.semiBold, fontSize: 16, lineHeight: 21 },
  title: { fontFamily: fontFamily.heading, fontSize: 26, lineHeight: 31 },
  body: { fontFamily: fontFamily.regular, fontSize: 16, lineHeight: 23, marginTop: 10 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 28 },
  later: { flex: 1, height: 54, alignItems: 'center', justifyContent: 'center' },
  laterText: { fontFamily: fontFamily.semiBold, fontSize: 17 },
  share: { flex: 1.4, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  shareText: { fontFamily: fontFamily.semiBold, fontSize: 17 },
});
