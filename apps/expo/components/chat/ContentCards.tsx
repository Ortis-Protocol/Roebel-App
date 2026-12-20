import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import BusinessDealCard from '@/components/BusinessDealCard';
import HeroEventCard from '@/components/HeroEventCard';
import MarketplaceCard from '@/components/MarketplaceCard';
import NewsCard from '@/components/NewsCard';
import OrgAccountCard from '@/components/OrgAccountCard';
import { useRailLockTouchHandlers } from '@/components/feed/HorizontalRailLock';
import { fetchContentCards, type ContentCardRecords } from '@/lib/chat/content-cards';
import { SLIDER_EDGE, SLIDER_GAP, eventCardWidth } from '@/lib/chat/content-slider-layout';
import type { ContentCardKind } from '@/lib/chat/types';
import { openEvent } from '@/lib/navigation/openDetail';
import { SUB_TYPE_LABELS, type EventRecord } from '@/lib/types';
import { ShimmerBlock } from './Shimmer';
import { chatSize, chatType, useChatTokens } from './tokens';

const EVENT_CARD_HEIGHT = 460;
const STALE_MS = 60_000;

/** Placeholder box per kind, the size of the real card so the thread does not jump. */
const BOX: Record<Exclude<ContentCardKind, 'events'>, { width: number; height: number }> = {
  news: { width: 300, height: 260 },
  deals: { width: 150, height: 222 },
  listings: { width: 150, height: 222 },
  orgs: { width: 280, height: 262 },
};

function EventCard({ event, width }: { event: EventRecord; width: number }) {
  return <HeroEventCard event={event} onPress={() => openEvent(event)} style={{ width, height: EVENT_CARD_HEIGHT }} />;
}

function Card({ kind, record, width }: { kind: ContentCardKind; record: ContentCardRecords[ContentCardKind]; width: number }) {
  switch (kind) {
    case 'events':
      return <EventCard event={record as ContentCardRecords['events']} width={width} />;
    case 'news':
      return <NewsCard article={record as ContentCardRecords['news']} compact />;
    case 'deals':
      return <BusinessDealCard deal={record as ContentCardRecords['deals']} />;
    case 'listings':
      return <MarketplaceCard listing={record as ContentCardRecords['listings']} />;
    case 'orgs': {
      const org = record as ContentCardRecords['orgs'];
      return (
        <OrgAccountCard
          account={org}
          upCount={null}
          kindLabel={(org.sub_type && SUB_TYPE_LABELS[org.sub_type]) || 'Organisation'}
        />
      );
    }
  }
}

const Gap = () => <View style={styles.gap} />;

/**
 * The app's own cards inside an answer. The slider runs from screen edge to screen
 * edge: it steps out of the thread's side padding and puts the same space inside the
 * scroller, so cards line up with the bubbles and are never cut off at the padding.
 */
export function ContentCards({ kind, ids }: { kind: ContentCardKind; ids: string[] }) {
  const t = useChatTokens();
  const { width: screenWidth } = useWindowDimensions();
  const railLock = useRailLockTouchHandlers();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['chat-cards', kind, ids.join(',')],
    queryFn: () => fetchContentCards(kind, ids),
    staleTime: STALE_MS,
  });

  const isEvents = kind === 'events';
  const count = data?.length ?? ids.length;
  const width = isEvents ? eventCardWidth(screenWidth, count) : (BOX[kind]?.width ?? 0);

  // A kind this build does not know.
  if (!isEvents && !BOX[kind]) return null;

  if (isPending) {
    const height = isEvents ? EVENT_CARD_HEIGHT : BOX[kind].height;
    return (
      <View accessibilityLabel="Karten werden geladen" style={[styles.bleed, styles.loading]}>
        {ids.slice(0, 3).map((id) => (
          <ShimmerBlock key={id} width={width} height={height} radius={isEvents ? 24 : 16} style={styles.noShrink} />
        ))}
      </View>
    );
  }

  if (!data?.length) {
    return (
      <Pressable
        accessibilityRole={isError ? 'button' : undefined}
        disabled={!isError}
        onPress={() => refetch()}
        style={[styles.note, { backgroundColor: t.bubbleBot }]}
      >
        <Text style={[chatType.secondary, { color: t.textSecondary }]}>
          {isError ? 'Karten konnten nicht geladen werden. Tippe, um es erneut zu versuchen.' : 'Nicht mehr verfügbar.'}
        </Text>
      </Pressable>
    );
  }

  return (
    <FlatList
      {...railLock}
      horizontal
      data={data as ContentCardRecords[ContentCardKind][]}
      keyExtractor={(r) => r.id}
      renderItem={({ item }) => <Card kind={kind} record={item} width={width} />}
      // The other cards bring their own right margin.
      ItemSeparatorComponent={isEvents ? Gap : undefined}
      extraData={width}
      showsHorizontalScrollIndicator={false}
      scrollEnabled={data.length > 1}
      keyboardShouldPersistTaps="handled"
      nestedScrollEnabled
      snapToInterval={isEvents ? width + SLIDER_GAP : undefined}
      decelerationRate={isEvents ? 'fast' : 'normal'}
      disableIntervalMomentum={isEvents}
      removeClippedSubviews={false}
      initialNumToRender={3}
      style={styles.bleed}
      contentContainerStyle={isEvents ? styles.content : styles.contentWithMargins}
    />
  );
}

const styles = StyleSheet.create({
  bleed: { marginHorizontal: -chatSize.screenPadH, flexGrow: 0 },
  content: { paddingHorizontal: SLIDER_EDGE },
  contentWithMargins: { paddingLeft: SLIDER_EDGE, paddingRight: SLIDER_EDGE - 12 },
  gap: { width: SLIDER_GAP },
  loading: { flexDirection: 'row', gap: SLIDER_GAP, paddingHorizontal: SLIDER_EDGE, overflow: 'hidden' },
  noShrink: { flexShrink: 0 },
  note: {
    alignSelf: 'flex-start',
    maxWidth: chatSize.bubbleMaxWidth,
    borderRadius: chatSize.bubbleRadius,
    paddingHorizontal: chatSize.bubblePadH,
    paddingVertical: chatSize.bubblePadV,
  },
});

export default ContentCards;
