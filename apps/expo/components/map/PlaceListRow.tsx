/**
 * One place in a category sheet: thumbnail, name, category with status, and
 * the address. Tapping selects the place on the map.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { imageFade } from '@/lib/image-fade';

import PressableScale from '@/components/PressableScale';
import { LocationIcon } from '@/components/Icons';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { useMarkerArt } from '@/lib/map/marker-art';
import {
  getCategoryLabel,
  getImageUrl,
  getSubtitle,
  getTitle,
  iconQuery,
  type PlaceItem,
} from '@/lib/map/place-item';
import PlaceIcon from './PlaceIcon';
import PlaceStatusBadge from './PlaceStatusBadge';

type Props = {
  item: PlaceItem;
  onPress: (item: PlaceItem) => void;
  /** Community count shown at the trailing edge, e.g. "👍 9". */
  trailing?: string | null;
};

export default function PlaceListRow({ item, onPress, trailing }: Props) {
  const { colors } = useTheme();
  const imageUrl = getImageUrl(item);
  const subtitle = getSubtitle(item);
  const emoji = useMarkerArt().emojiFor(iconQuery(item));

  return (
    <PressableScale
      onPress={() => onPress(item)}
      scaleTo={0.98}
      haptic="selection"
      accessibilityRole="button"
      accessibilityLabel={getTitle(item)}
      style={styles.row}
    >
      {imageUrl ? (
        <Image
          source={{ uri: imageUrl }}
          style={[styles.image, { backgroundColor: colors.surfaceSecondary }]}
          contentFit="cover"
          transition={imageFade(120)}
        />
      ) : (
        <View style={[styles.image, styles.placeholder, { backgroundColor: colors.surfaceSecondary }]}>
          <PlaceIcon emoji={emoji} size={46} />
        </View>
      )}

      <View style={styles.body}>
        <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
          {getTitle(item)}
        </Text>
        <View style={styles.meta}>
          <View style={styles.categoryRow}>
            <PlaceIcon emoji={emoji} size={16} />
            <Text style={[styles.category, { color: colors.textSecondary }]} numberOfLines={1}>
              {getCategoryLabel(item)}
            </Text>
          </View>
          <PlaceStatusBadge item={item} />
        </View>
        {subtitle ? (
          <View style={styles.meta}>
            <LocationIcon width={12} height={12} color={colors.textTertiary} />
            <Text style={[styles.subtitle, { color: colors.textTertiary }]} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>
        ) : null}
      </View>

      {trailing ? (
        <Text style={[styles.trailing, { color: colors.textSecondary }]}>{trailing}</Text>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  image: { width: 64, height: 64, borderRadius: 14 },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 4 },
  title: { fontSize: 16, fontFamily: fontFamily.heading },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  category: { fontSize: 12, fontFamily: fontFamily.medium, flexShrink: 1 },
  subtitle: { fontSize: 12, fontFamily: fontFamily.regular, flex: 1 },
  trailing: { fontSize: 13, fontFamily: fontFamily.semiBold },
});
