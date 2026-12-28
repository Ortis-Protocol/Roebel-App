import { gridColumns, gridItemWidth } from '@/lib/layout/page-width';
import { useContentDimensions } from '@/lib/layout/useLayoutClass';
import React, { useMemo } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { formatTime } from '@/lib/utils';
import { describeOpenState, formatAddress, formatRating } from '@/lib/org-profile';
import { fetchAccountRatingSummaries } from '@/lib/supabase-ratings';
import type {
  BusinessDealWithBusiness,
  MarketplaceListingRecord,
  MovieRecord,
  NewsArticle,
  RestaurantRecord,
} from '@/lib/types';
import { ORG_ACCOUNTS_QUERY_KEY, fetchOrgAccountsSection } from '@/components/NearbyOrgAccountsSection';
import { GridCardSkeleton, ListCardSkeleton } from '@/components/skeleton/EntrySkeletons';
import MarketplaceCard from '@/components/MarketplaceCard';
import BusinessDealCard from '@/components/BusinessDealCard';
import ExploreListCard from './ExploreListCard';

/** Erkunden category tabs that show a list in place (besides Alles and Events). */
export type ExploreListMode = 'news' | 'restaurants' | 'movies' | 'businesses' | 'deals' | 'marketplace';

const FULL_PAGE: Record<ExploreListMode, { route: string; label: string }> = {
  news: { route: '/news', label: 'Alle News' },
  restaurants: { route: '/restaurant', label: 'Alle Speisekarten' },
  movies: { route: '/movies', label: 'Ganzes Kinoprogramm' },
  businesses: { route: '/businesses', label: 'Alle Unternehmen' },
  deals: { route: '/deals', label: 'Alle Angebote' },
  marketplace: { route: '/marketplace', label: 'Zum Marktplatz' },
};

const EMPTY_TEXT: Record<ExploreListMode, string> = {
  news: 'Noch keine News aus deinem Ort.',
  restaurants: 'Noch keine Gastronomie eingetragen.',
  movies: 'Gerade keine Vorstellungen geplant.',
  businesses: 'Noch keine Unternehmen eingetragen.',
  deals: 'Gerade keine Angebote.',
  marketplace: 'Gerade nichts auf dem Marktplatz.',
};

const upper = (iso: string, pattern: string) => format(parseISO(iso), pattern, { locale: de }).toUpperCase();

export type ExploreListData = {
  news: NewsArticle[];
  restaurants: RestaurantRecord[];
  movies: MovieRecord[];
  deals: BusinessDealWithBusiness[];
  listings: MarketplaceListingRecord[];
  /** Per list: still loading the first time. */
  loading: Partial<Record<ExploreListMode, boolean>>;
};

/**
 * One Erkunden category, in place under the tabs: big cards (News, Gastro, Kino,
 * Shops) or a two-column grid (Angebote, Marktplatz), then a link to the full page.
 */
export function ExploreCategoryList({ mode, data, limit }: { mode: ExploreListMode; data: ExploreListData; limit: number }) {
  const router = useRouter();
  const { colors } = useTheme();

  let body: React.ReactNode;
  let count = 0;
  if (data.loading[mode]) {
    body = mode === 'deals' || mode === 'marketplace' ? <GridCardSkeleton /> : <ListCardSkeleton />;
    count = -1;
  } else if (mode === 'news') {
    count = data.news.length;
    body = data.news.slice(0, limit).map((a) => (
      <ExploreListCard
        key={a.id}
        title={a.title}
        image={a.cover_image_url}
        eyebrow={a.published_at ? upper(a.published_at, 'EEE, d. MMMM') : null}
        meta={[a.excerpt, a.author_name ? `von ${a.author_name}` : null]}
        fallbackText="News"
        onPress={() => router.push(`/news/${a.slug}` as never)}
      />
    ));
  } else if (mode === 'restaurants') {
    count = data.restaurants.length;
    body = <GastroList restaurants={data.restaurants} limit={limit} />;
  } else if (mode === 'movies') {
    count = data.movies.length;
    body = data.movies.slice(0, limit).map((m) => {
      const t = formatTime(m.time);
      return (
        <ExploreListCard
          key={m.id}
          title={m.title}
          image={m.cover_image_url}
          badge={m.fsk}
          eyebrow={`${upper(m.date, 'EEE, d. MMMM')}${t ? ` · ${t}` : ''}`}
          fallbackText="Kino"
          onPress={() => router.push(`/movies/${m.id}` as never)}
        />
      );
    });
  } else if (mode === 'businesses') {
    body = <ShopsList limit={limit} />;
    count = -1; // ShopsList shows its own empty state
  } else if (mode === 'deals') {
    count = data.deals.length;
    body = <Grid items={data.deals.map((d) => ({ key: d.id, deal: d }))} />;
  } else {
    count = data.listings.length;
    body = <Grid items={data.listings.map((l) => ({ key: l.id, listing: l }))} />;
  }

  const full = FULL_PAGE[mode];
  return (
    <Animated.View key={mode} entering={FadeIn.duration(220)} exiting={FadeOut.duration(120)} style={styles.top}>
      {count === 0 ? <Empty text={EMPTY_TEXT[mode]} /> : body}
      <Pressable
        onPress={() => router.push(full.route as never)}
        style={({ pressed }) => [styles.outline, { borderColor: colors.border }, pressed && styles.pressed]}
        accessibilityRole="button"
      >
        <Text style={[styles.outlineText, { color: colors.textSecondary }]}>{full.label}</Text>
      </Pressable>
    </Animated.View>
  );
}

function Empty({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.empty}>
      <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{text}</Text>
    </View>
  );
}

function GastroList({ restaurants, limit }: { restaurants: RestaurantRecord[]; limit: number }) {
  const router = useRouter();
  // Same key as the Gastro rail on Alles, so it comes from the cache.
  const accountIds = useMemo(
    () => [...new Set(restaurants.map((r) => r.account_id).filter((id): id is string => !!id))].sort(),
    [restaurants]
  );
  const { data: ratings } = useQuery({
    queryKey: ['explore', 'restaurant-ratings', accountIds],
    queryFn: () => fetchAccountRatingSummaries(accountIds),
    meta: { persist: true },
    enabled: accountIds.length > 0,
  });

  return (
    <>
      {restaurants.slice(0, limit).map((r) => {
        const account = r.account;
        const open = describeOpenState(account?.opening_hours ?? r.opening_hours ?? null);
        const rating = r.account_id ? ratings?.[r.account_id] : null;
        const stars = rating && rating.rating_count > 0 ? `★ ${formatRating(rating.avg_stars)} (${rating.rating_count})` : null;
        return (
          <ExploreListCard
            key={r.id}
            title={r.name}
            image={account?.cover_url || r.cover_image_url}
            fallbackLogo={account?.avatar_url || r.logo_url}
            fallbackText={r.name.slice(0, 1)}
            badge={open?.label}
            eyebrow={[stars, open?.detail].filter(Boolean).join(' · ') || null}
            meta={[formatAddress(account?.address || r.address)]}
            onPress={() => router.push(`/restaurant/${r.slug}` as never)}
          />
        );
      })}
    </>
  );
}

function ShopsList({ limit }: { limit: number }) {
  const router = useRouter();
  const { data, isLoading } = useQuery({
    queryKey: ORG_ACCOUNTS_QUERY_KEY,
    queryFn: fetchOrgAccountsSection,
    meta: { persist: true },
  });
  if (isLoading) return <ListCardSkeleton />;
  const accounts = data?.accounts ?? [];
  if (accounts.length === 0) return <Empty text={EMPTY_TEXT.businesses} />;
  return (
    <>
      {accounts.slice(0, limit).map((a) => {
        const rating = data?.ratings?.[a.id];
        const stars = rating && rating.rating_count > 0 ? `★ ${formatRating(rating.avg_stars)} (${rating.rating_count})` : null;
        const ups = data?.summaries?.[a.id]?.up_count ?? 0;
        return (
          <ExploreListCard
            key={a.id}
            title={a.name}
            image={a.cover_url}
            fallbackLogo={a.avatar_url}
            fallbackText={a.name.slice(0, 1)}
            badge={a.is_verified ? 'Verifiziert' : null}
            eyebrow={stars}
            meta={[formatAddress(a.address), ups > 0 ? `${ups} ${ups === 1 ? 'Empfehlung' : 'Empfehlungen'}` : null]}
            onPress={() => router.push({ pathname: '/account/[id]' as never, params: { id: a.id } })}
          />
        );
      })}
    </>
  );
}

type GridItem = { key: string; deal?: BusinessDealWithBusiness; listing?: MarketplaceListingRecord };

function Grid({ items }: { items: GridItem[] }) {
  const { width } = useContentDimensions();
  const cell = { width: gridItemWidth(width, gridColumns(width)), marginRight: 0 };
  return (
    <View style={styles.grid}>
      {items.map((it) =>
        it.deal ? (
          <BusinessDealCard key={it.key} deal={it.deal} compact style={cell} />
        ) : it.listing ? (
          <MarketplaceCard key={it.key} listing={it.listing} compact style={cell} />
        ) : null
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    paddingTop: 16,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    columnGap: 12,
    rowGap: 20,
    marginBottom: 12,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 32,
  },
  emptyText: {
    fontFamily: fontFamily.regular,
    fontSize: 15,
    textAlign: 'center',
  },
  outline: {
    alignSelf: 'center',
    marginTop: 12,
    paddingHorizontal: 16,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    justifyContent: 'center',
  },
  outlineText: {
    fontFamily: fontFamily.medium,
    fontSize: 14,
  },
  pressed: {
    opacity: 0.7,
  },
});
