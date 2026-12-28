/**
 * Dish detail content (photo, name, price, votes, description, variants, sides, comments,
 * "often ordered together"). No scroll view of its own: the bottom sheet on the restaurant page
 * (MenuItemSheet) and the deep-link route (/account/[id]/menu/[itemId]) each wrap it.
 *
 * `preview` = the row the user tapped. Name, price, description and the already-cached list
 * thumbnail render at once; only the parts that need the detail fetch show skeletons.
 */
import { useContentDimensions } from '@/lib/layout/useLayoutClass';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import MenuImage, { prefetchMenuImages } from '@/components/MenuImage';
import MenuItemThumbs from '@/components/MenuItemThumbs';
import SideSelectionGroup from '@/components/SideSelectionGroup';
import VariantSelectionGroup from '@/components/VariantSelectionGroup';
import DishComments from '@/components/DishComments';
import MeckyNotFound from '@/components/MeckyNotFound';
import { ShimmerSkeleton } from '@/components/SkeletonLoader';
import { useMenuItemDetail } from '@/hooks/useMenuItemDetail';
import { fetchMenuItemVoteSummaries } from '@/lib/supabase-menu';
import { supabase } from '@/lib/supabase';
import { hasMenuPrice } from '@/lib/utils';
import type { MenuItemRecord, MenuItemVoteSummary } from '@/lib/types';

export type MenuItemPreview = Pick<
  MenuItemRecord,
  'id' | 'name' | 'description' | 'price' | 'image_url' | 'image_thumb_url'
> & { has_variants?: boolean };

/** Photo aspect (menu photos are ~16:9; a bit taller reads better in the sheet). */
const PHOTO_ASPECT = 10 / 16;

function formatPrice(n: number): string {
  return `€${n.toFixed(2)}`;
}

export default function MenuItemDetailBody({
  itemId,
  preview,
  onOpenItem,
  photoTopInset = 0,
}: {
  itemId: string;
  preview?: MenuItemPreview | null;
  /** Tap on an "often ordered together" dish. */
  onOpenItem: (item: MenuItemPreview) => void;
  /** Extra space above the photo (full-screen route under the status bar). */
  photoTopInset?: number;
}) {
  const { colors } = useTheme();
  const { width } = useContentDimensions();
  const { item: loaded, loading, userVote, isSignedIn, setVote, clearVote } = useMenuItemDetail(itemId);
  // The hook keeps the previous dish while the next one loads: only trust a matching id.
  const item = loaded && loaded.id === itemId ? loaded : null;
  const base = item ?? (preview && preview.id === itemId ? preview : null);

  const [selectedSide, setSelectedSide] = useState<string | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<string | null>(null);
  const [related, setRelated] = useState<MenuItemRecord[]>([]);
  const [relatedVotes, setRelatedVotes] = useState<Record<string, MenuItemVoteSummary>>({});

  useEffect(() => {
    if (!item) return;
    const defaultSide = item.sides.find((s) => s.is_default) ?? item.sides[0];
    setSelectedSide(defaultSide?.id ?? null);
    const defaultVariant = item.variants.find((v) => v.is_default) ?? item.variants[0];
    setSelectedVariant(defaultVariant?.id ?? null);
  }, [item]);

  const displayPrice = useMemo(() => {
    if (!item) return base?.price ?? 0;
    if (item.variants.length && selectedVariant) {
      const v = item.variants.find((x) => x.id === selectedVariant);
      if (v) return Number(v.price);
    }
    return item.price;
  }, [item, base, selectedVariant]);

  const restaurantId = item?.restaurant_id;
  useEffect(() => {
    if (!restaurantId) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('menu_items')
        .select('*')
        .eq('restaurant_id', restaurantId)
        .neq('id', itemId)
        .eq('is_available', true)
        .limit(6);
      if (cancelled) return;
      const items = (data ?? []) as MenuItemRecord[];
      setRelated(items);
      prefetchMenuImages(items);
      const votes = await fetchMenuItemVoteSummaries(items.map((i) => i.id));
      if (!cancelled) setRelatedVotes(votes);
    })();
    return () => {
      cancelled = true;
    };
  }, [restaurantId, itemId]);

  if (!base) {
    if (loading) return <DetailSkeleton photoHeight={width * PHOTO_ASPECT} photoTopInset={photoTopInset} />;
    return <MeckyNotFound title="Gericht nicht gefunden" />;
  }

  const hasVariants = item ? item.variants.length > 0 : !!(base as MenuItemPreview).has_variants;
  const priceText = hasMenuPrice(displayPrice)
    ? hasVariants && !selectedVariant
      ? `ab ${formatPrice(base.price)}`
      : formatPrice(displayPrice)
    : null;

  return (
    <View>
      <View style={{ paddingTop: photoTopInset, backgroundColor: colors.surfaceSecondary }}>
        {base.image_url ? (
          <MenuImage
            uri={base.image_url}
            thumbUri={base.image_thumb_url}
            size="full"
            style={{ width, height: width * PHOTO_ASPECT }}
          />
        ) : (
          <View style={[styles.noPhoto, { height: width * PHOTO_ASPECT * 0.6 }]}>
            <Text style={[styles.noPhotoText, { color: colors.textTertiary }]}>Kein Bild</Text>
          </View>
        )}
      </View>

      <View style={styles.head}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{base.name}</Text>
        {priceText ? <Text style={[styles.price, { color: colors.textSecondary }]}>{priceText}</Text> : null}
        <View style={styles.thumbsRow}>
          {item ? (
            <MenuItemThumbs
              summary={item.vote_summary}
              interactive
              userVote={(userVote?.vote as 1 | -1 | undefined) ?? null}
              onVote={(v) => {
                if (!isSignedIn) return;
                if (userVote?.vote === v) clearVote();
                else setVote(v);
              }}
            />
          ) : (
            <ShimmerSkeleton width={96} height={32} borderRadius={9999} />
          )}
        </View>
        {!!base.description && (
          <Text style={[styles.description, { color: colors.textSecondary }]}>{base.description}</Text>
        )}
        {item && !isSignedIn ? (
          <Text style={[styles.hint, { color: colors.textTertiary }]}>Melde dich an, um zu bewerten.</Text>
        ) : null}
      </View>

      {!item ? (
        <View style={styles.optionsSkeleton}>
          <ShimmerSkeleton width="45%" height={20} />
          <ShimmerSkeleton width="100%" height={48} borderRadius={12} />
          <ShimmerSkeleton width="100%" height={48} borderRadius={12} />
        </View>
      ) : (
        <>
          {item.variants.length > 0 || item.sides.length > 0 ? (
            <View style={[styles.divider, { backgroundColor: colors.surfaceSecondary }]} />
          ) : null}
          {item.variants.length > 0 && (
            <VariantSelectionGroup
              label={item.variants_label || 'Größe wählen'}
              variants={item.variants}
              value={selectedVariant}
              onChange={setSelectedVariant}
            />
          )}
          {item.sides.length > 0 && (
            <SideSelectionGroup
              label={item.sides_label || 'Wähle deine Beilage'}
              required={item.sides_required}
              sides={item.sides}
              value={selectedSide}
              onChange={setSelectedSide}
            />
          )}

          <DishComments target={{ kind: 'menu_item', id: item.id }} />

          {related.length > 0 && (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Häufig zusammen bestellt</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.relRow}
              >
                {related.map((rel) => (
                  <Pressable
                    key={rel.id}
                    onPress={() => onOpenItem(rel)}
                    style={styles.relCard}
                    accessibilityRole="button"
                    accessibilityLabel={rel.name}
                  >
                    {rel.image_url ? (
                      <MenuImage uri={rel.image_url} thumbUri={rel.image_thumb_url} borderRadius={12} style={styles.relImg} />
                    ) : (
                      <View style={[styles.relImg, { backgroundColor: colors.surfaceSecondary }]} />
                    )}
                    <Text style={[styles.relName, { color: colors.textPrimary }]} numberOfLines={1}>
                      {rel.name}
                    </Text>
                    <View style={styles.relMeta}>
                      {hasMenuPrice(rel.price) && (
                        <Text style={[styles.relPrice, { color: colors.textPrimary }]}>{formatPrice(rel.price)}</Text>
                      )}
                      <MenuItemThumbs summary={relatedVotes[rel.id] ?? null} />
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}
        </>
      )}
    </View>
  );
}

function DetailSkeleton({ photoHeight, photoTopInset }: { photoHeight: number; photoTopInset: number }) {
  return (
    <View style={{ paddingTop: photoTopInset }}>
      <ShimmerSkeleton width="100%" height={photoHeight} borderRadius={0} />
      <View style={[styles.head, { gap: 10 }]}>
        <ShimmerSkeleton width="70%" height={28} />
        <ShimmerSkeleton width={80} height={18} />
        <ShimmerSkeleton width={96} height={32} borderRadius={9999} />
        <ShimmerSkeleton width="100%" height={14} />
        <ShimmerSkeleton width="85%" height={14} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  noPhoto: { justifyContent: 'center', alignItems: 'center' },
  noPhotoText: { fontFamily: fontFamily.medium, fontSize: 16 },
  head: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 20 },
  title: { fontSize: 28, lineHeight: 33, fontFamily: fontFamily.heading },
  price: { fontSize: 16, fontFamily: fontFamily.regular, marginTop: 6 },
  thumbsRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 12 },
  description: { fontSize: 16, lineHeight: 23, fontFamily: fontFamily.regular, marginTop: 12 },
  hint: { fontSize: 12, fontFamily: fontFamily.regular, marginTop: 8 },
  divider: { height: 8 },
  optionsSkeleton: { paddingHorizontal: 16, paddingTop: 8, gap: 12 },
  section: { paddingHorizontal: 16, paddingTop: 28 },
  sectionTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Medium', marginBottom: 12 },
  relRow: { gap: 12, paddingRight: 16 },
  relCard: { width: 140 },
  relImg: { width: 140, height: 140, borderRadius: 12 },
  relName: { fontSize: 14, fontFamily: fontFamily.medium, marginTop: 8 },
  relMeta: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  relPrice: { fontSize: 13, fontFamily: fontFamily.regular },
});
