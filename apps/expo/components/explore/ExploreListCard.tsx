import React, { memo, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { imageFade } from '@/lib/image-fade';
import { transformedImageUrl } from '@/lib/image-url';
import GlassTag, { GlassTagText } from '@/components/GlassTag';

const RADIUS = 20;

type Props = {
  title: string;
  /** Small caps line under the title (date, kind …). */
  eyebrow?: string | null;
  /** Grey lines below, empty ones dropped. */
  meta?: (string | null | undefined)[];
  image?: string | null;
  /** Shown centred on the placeholder colour when there is no picture (a logo). */
  fallbackLogo?: string | null;
  fallbackText?: string;
  /** Glass pill on the picture, top left. */
  badge?: string | null;
  onPress: () => void;
  onPressIn?: () => void;
};

/**
 * The big card of the Erkunden category lists (News, Gastro, Kino, Shops):
 * the same frame as the Events list card, a wide picture, then title + lines.
 * Portrait pictures (posters, flyers) are shown whole on a blurred copy.
 */
function ExploreListCard({ title, eyebrow, meta, image, fallbackLogo, fallbackText, badge, onPress, onPressIn }: Props) {
  const { colors } = useTheme();
  const [portrait, setPortrait] = useState(false);
  const uri = image ? transformedImageUrl(image, { width: 720 }) ?? undefined : undefined;
  // Tiny blurred thumbnail behind portrait pictures (cheap, unlike blurring the full one).
  const thumb = image ? transformedImageUrl(image, { width: 48 }) ?? undefined : undefined;
  const logo = !uri && fallbackLogo ? transformedImageUrl(fallbackLogo, { width: 240 }) ?? undefined : undefined;
  const lines = (meta ?? []).filter((l): l is string => !!l);

  return (
    <Pressable
      onPress={onPress}
      onPressIn={onPressIn}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={title}
    >
      <View style={[styles.media, { backgroundColor: colors.cardPlaceholder }]}>
        {thumb && portrait ? (
          <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={6} cachePolicy="memory-disk" />
        ) : null}
        {uri ? (
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            contentFit={portrait ? 'contain' : 'cover'}
            cachePolicy="memory-disk"
            recyclingKey={uri}
            transition={imageFade(150)}
            accessibilityIgnoresInvertColors
            onLoad={(e) => {
              const { width, height } = e.source;
              if (width && height) setPortrait(width / height < 1.15);
            }}
          />
        ) : logo ? (
          <Image source={{ uri: logo }} style={styles.logo} contentFit="cover" cachePolicy="memory-disk" />
        ) : fallbackText ? (
          <Text style={[styles.fallbackText, { color: colors.textTertiary }]}>{fallbackText}</Text>
        ) : null}
        {badge ? (
          <GlassTag style={styles.badge}>
            <GlassTagText>{badge}</GlassTagText>
          </GlassTag>
        ) : null}
      </View>

      <View style={styles.caption}>
        <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>
          {title}
        </Text>
        {eyebrow ? (
          <Text style={[styles.eyebrow, { color: colors.textSecondary }]} numberOfLines={1}>
            {eyebrow}
          </Text>
        ) : null}
        {lines.map((line, i) => (
          <Text key={i} style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={2}>
            {line}
          </Text>
        ))}
      </View>
    </Pressable>
  );
}

export default memo(ExploreListCard);

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginBottom: 28,
  },
  pressed: {
    opacity: 0.92,
    transform: [{ scale: 0.985 }],
  },
  media: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: RADIUS,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: 84,
    height: 84,
    borderRadius: 42,
  },
  fallbackText: {
    fontFamily: fontFamily.heading,
    fontSize: 40,
  },
  badge: {
    position: 'absolute',
    top: 12,
    left: 12,
  },
  caption: {
    paddingTop: 12,
    gap: 3,
  },
  title: {
    fontFamily: fontFamily.heading,
    fontSize: 21,
    lineHeight: 26,
    marginBottom: 2,
  },
  eyebrow: {
    fontFamily: fontFamily.medium,
    fontSize: 13,
    letterSpacing: 0.3,
  },
  meta: {
    fontFamily: fontFamily.regular,
    fontSize: 14,
    lineHeight: 19,
  },
});
