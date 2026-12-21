/**
 * Restaurant hero: the photo pager fades into a solid band in a colour taken from the cover
 * photo; logo, name and category sit on that band in white, followed by a row of translucent
 * info chips (rating, opening hours, location). Rendered as the `renderHero` layer of
 * CollapsingHeroScreen, so it collapses, blurs and stretches like every other detail hero.
 *
 * The band starts neutral and crossfades to the photo colour once it is read (cached after the
 * first visit, so returning to a restaurant paints it at once).
 */
import React, { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { ClockIcon, LocationIcon, StarIcon } from '@/components/Icons';
import BadgeCheckIcon from '@/assets/icons/badge-check.svg';
import { VERIFIED_GOLD } from '@/components/profile/IdentityRow';
import { OrgHeroImages, STAR_GOLD } from '@/components/org/OrgProfileHero';
import { formatRating, type OpenState } from '@/lib/org-profile';
import { HERO_FALLBACK_COLOR, useImageBandColor } from '@/lib/image-color';
import { fontFamily } from '@/constants/theme';
import type { AccountRatingSummary } from '@/lib/types';

/** Whole hero, photo + band (the content sheet overlaps its bottom by `overlap`). */
export const RESTAURANT_HERO_HEIGHT = 500;
/** Solid colour band below the photo. */
const BAND = 200;
/** Gradient from the photo into the band. */
const FADE = 170;

type Props = {
  images: string[];
  /** URL the pager shows first (already transformed): the colour is read from it. */
  colorSource: string | null;
  logoUrl: string | null;
  name: string;
  verified: boolean;
  category: string | null;
  ratingSummary: AccountRatingSummary | null;
  openState: OpenState | null;
  address: string | null;
  /** How far the content sheet overlaps the hero bottom. */
  overlap: number;
  onPageChange?: (page: number) => void;
  onRatingPress?: () => void;
  onHoursPress?: () => void;
  onOpenLocation?: () => void;
};

function withAlpha(hex: string, alpha: number): string {
  const a = Math.round(alpha * 255).toString(16).padStart(2, '0');
  return `${hex.slice(0, 7)}${a}`;
}

function ColorLayer({ color, imageHeight }: { color: string; imageHeight: number }) {
  return (
    <>
      <LinearGradient
        colors={[withAlpha(color, 0), withAlpha(color, 0.55), color]}
        locations={[0, 0.5, 1]}
        style={[styles.fade, { top: imageHeight - FADE }]}
      />
      <View style={[styles.band, { top: imageHeight, backgroundColor: color }]} />
    </>
  );
}

function InfoChip({
  icon,
  title,
  subtitle,
  onPress,
  accessibilityLabel,
}: {
  icon?: React.ReactNode;
  title: React.ReactNode;
  subtitle: string;
  onPress?: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}
    >
      {icon ? <View style={styles.chipIcon}>{icon}</View> : null}
      <View style={styles.chipText}>
        <View style={styles.chipTitleRow}>{title}</View>
        {subtitle ? (
          <Text style={styles.chipSubtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export default function RestaurantHero({
  images,
  colorSource,
  logoUrl,
  name,
  verified,
  category,
  ratingSummary,
  openState,
  address,
  overlap,
  onPageChange,
  onRatingPress,
  onHoursPress,
  onOpenLocation,
}: Props) {
  const imageHeight = RESTAURANT_HERO_HEIGHT - BAND;
  const photoColor = useImageBandColor(colorSource);

  // Crossfade neutral → photo colour. A colour already cached on mount shows without a fade.
  const shown = useSharedValue(photoColor ? 1 : 0);
  useEffect(() => {
    shown.set(withTiming(photoColor ? 1 : 0, { duration: 420 }));
  }, [photoColor, shown]);
  const photoLayerStyle = useAnimatedStyle(() => ({ opacity: shown.get() }));

  const hasRating = !!ratingSummary && ratingSummary.rating_count > 0;
  const shortAddress = address ? address.split(',')[0].trim() : '';

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: photoColor ?? HERO_FALLBACK_COLOR }]}>
      <OrgHeroImages
        images={images}
        height={imageHeight}
        counterBottom={FADE + 12}
        onPageChange={onPageChange}
      />

      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <ColorLayer color={HERO_FALLBACK_COLOR} imageHeight={imageHeight} />
        {photoColor ? (
          <Animated.View style={[StyleSheet.absoluteFill, photoLayerStyle]}>
            <ColorLayer color={photoColor} imageHeight={imageHeight} />
          </Animated.View>
        ) : null}
      </View>

      <View pointerEvents="box-none" style={[styles.identity, { bottom: overlap + 18 }]}>
        <View style={styles.nameRow} pointerEvents="none">
          {logoUrl ? (
            <Image
              source={{ uri: logoUrl }}
              style={styles.logo}
              contentFit="cover"
              cachePolicy="memory-disk"
              accessibilityIgnoresInvertColors
            />
          ) : null}
          <Text style={styles.name} numberOfLines={2} accessibilityRole="header">
            {name}
            {verified ? (
              <>
                {' '}
                <View style={styles.badgeWrap} accessibilityLabel="Verifiziert">
                  <BadgeCheckIcon width={24} height={24} color={VERIFIED_GOLD} />
                </View>
              </>
            ) : null}
          </Text>
        </View>

        {category ? (
          <Text style={styles.meta} numberOfLines={1} pointerEvents="none">
            {category}
          </Text>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
          style={styles.chipScroll}
        >
          {onRatingPress || hasRating ? (
            <InfoChip
              onPress={onRatingPress}
              accessibilityLabel={hasRating ? `Bewertung ${formatRating(ratingSummary!.avg_stars)} von 5` : 'Bewerten'}
              title={
                hasRating ? (
                  <>
                    <Text style={styles.chipTitle}>{formatRating(ratingSummary!.avg_stars)}</Text>
                    <StarIcon size={15} color={STAR_GOLD} />
                    <Text style={styles.chipTitle}>({ratingSummary!.rating_count})</Text>
                  </>
                ) : (
                  <Text style={styles.chipTitle}>Bewerten</Text>
                )
              }
              subtitle={hasRating ? 'Bewertungen' : 'Noch keine Bewertung'}
            />
          ) : null}
          {openState ? (
            <InfoChip
              onPress={onHoursPress}
              accessibilityLabel={`${openState.label} ${openState.detail}`.trim()}
              icon={<ClockIcon size={22} color="#FFFFFF" />}
              title={<Text style={styles.chipTitle}>{openState.label}</Text>}
              subtitle={openState.detail || 'Öffnungszeiten'}
            />
          ) : null}
          {onOpenLocation || shortAddress ? (
            <InfoChip
              onPress={onOpenLocation}
              accessibilityLabel={`${name} auf der Karte ansehen`}
              icon={<LocationIcon size={22} color="#FFFFFF" />}
              title={<Text style={styles.chipTitle}>Karte</Text>}
              subtitle={shortAddress || 'Auf der Karte ansehen'}
            />
          ) : null}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', left: 0, right: 0, height: FADE },
  band: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  identity: { position: 'absolute', left: 0, right: 0, gap: 8 },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
  },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FFFFFF',
  },
  name: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 30,
    lineHeight: 35,
    fontFamily: fontFamily.heading,
  },
  badgeWrap: { width: 24, height: 24, transform: [{ translateY: 4 }] },
  meta: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 16,
    fontFamily: fontFamily.regular,
    paddingHorizontal: 16,
  },
  chipScroll: { marginTop: 6, flexGrow: 0 },
  chipRow: { paddingHorizontal: 16, gap: 10 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  chipPressed: { backgroundColor: 'rgba(255,255,255,0.26)' },
  chipIcon: { width: 24, alignItems: 'center' },
  chipText: { gap: 1, maxWidth: 190 },
  chipTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  chipTitle: { color: '#FFFFFF', fontSize: 16, fontFamily: fontFamily.semiBold },
  chipSubtitle: { color: 'rgba(255,255,255,0.75)', fontSize: 14, fontFamily: fontFamily.regular },
});
