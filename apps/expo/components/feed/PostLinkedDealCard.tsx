/**
 * Org deal card inside a feed post (deal_share posts): big picture on top,
 * business · deal type, title and value below; tap → deal detail.
 * Sibling of PostLinkedEventCard / PostLinkedMarketplaceCard.
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import type { LinkedDealRef } from '@/lib/types/feed';

const DEAL_TYPE_LABELS: Record<string, string> = {
  discount: 'Rabatt',
  special: 'Spezial',
  event: 'Aktion',
  new_product: 'Neues Produkt',
};

type Props = {
  deal: LinkedDealRef;
};

function untilLabel(endDate: string | null): string | null {
  if (!endDate) return null;
  const d = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return `bis ${d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}`;
}

export default function PostLinkedDealCard({ deal }: Props) {
  const { colors } = useTheme();
  const router = useRouter();

  const kicker = [deal.business?.name, DEAL_TYPE_LABELS[deal.deal_type]].filter(Boolean).join(' · ');
  const meta = [deal.deal_value, untilLabel(deal.end_date)].filter(Boolean).join(' · ');

  return (
    <Pressable
      onPress={() => router.push(`/deals/${deal.id}` as any)}
      style={[styles.container, { borderColor: colors.border, backgroundColor: colors.background }]}
      accessibilityRole="button"
      accessibilityLabel={`${deal.title}, Angebot ansehen`}
    >
      {deal.image_url ? (
        <Image
          source={{ uri: deal.image_url }}
          style={[styles.image, { backgroundColor: colors.cardPlaceholder }]}
          contentFit="cover"
          accessibilityIgnoresInvertColors
        />
      ) : null}
      <View style={styles.info}>
        {kicker ? (
          <Text style={[styles.kicker, { color: colors.textSecondary }]} numberOfLines={1}>
            {kicker}
          </Text>
        ) : null}
        <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>
          {deal.title}
        </Text>
        {meta ? (
          <Text style={[styles.meta, { color: colors.textPrimary }]} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    aspectRatio: 16 / 9,
  },
  info: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 4,
  },
  kicker: {
    fontSize: 12,
    fontFamily: 'MonaSans-Medium',
  },
  title: {
    fontSize: 17,
    fontFamily: 'MonaSans-SemiBold',
    lineHeight: 22,
  },
  meta: {
    fontSize: 15,
    fontFamily: 'MonaSans-SemiBold',
  },
});
