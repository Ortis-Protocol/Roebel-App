import { useFitHeight } from '@/lib/layout/useLayoutClass';
import { useContentDimensions } from '@/lib/layout/useLayoutClass';
import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import HeroEventCard from '@/components/HeroEventCard';
import { useRailLockTouchHandlers } from '@/components/feed/HorizontalRailLock';
import { contentCardView, type ContentCardView } from '@/lib/chat/content-card-view';
import { fetchContentCards, type ContentCardRecords } from '@/lib/chat/content-cards';
import {
  SLIDER_EDGE,
  SLIDER_GAP,
  SLIDER_SHADOW_BOTTOM,
  SLIDER_SHADOW_TOP,
  centeredInset,
  chatCardWidth,
  eventCardWidth,
} from '@/lib/chat/content-slider-layout';
import type { ContentCardKind } from '@/lib/chat/types';
import { imageFade } from '@/lib/image-fade';
import { transformedImageUrl } from '@/lib/image-url';
import { openEvent, openListing } from '@/lib/navigation/openDetail';
import { ShimmerBlock } from './Shimmer';
import { cardSurface, chatFont, chatSize, chatType, useChatTokens } from './tokens';

const STALE_MS = 60_000;
const KINDS: ContentCardKind[] = ['events', 'news', 'deals', 'listings', 'orgs'];
/** Space between the card's edge and its picture, as in the reference. */
const INSET = 8;
const IMAGE_RADIUS = chatSize.cardRadius - INSET;
/** Text block below the picture: label, two title lines, meta line. Fixed so all cards in a row match. */
const TEXT_HEIGHT = 112;
/** Event cards are the Explore hero card: picture with day tag, big title, place and button. */
const EVENT_CARD_HEIGHT = 470;

function useOpen(kind: ContentCardKind) {
  const router = useRouter();
  return (record: ContentCardRecords[ContentCardKind]) => {
    switch (kind) {
      case 'events':
        return openEvent(record as ContentCardRecords['events']);
      case 'listings':
        return openListing(record as ContentCardRecords['listings']);
      case 'news':
        return router.push(`/news/${(record as ContentCardRecords['news']).slug}` as any);
      case 'deals':
        return router.push(`/deals/${record.id}` as any);
      case 'orgs':
        return router.push({
          pathname: '/account/[id]' as any,
          params: { id: record.id },
        });
    }
  };
}

function Picture({ view, size }: { view: ContentCardView; size: number }) {
  const t = useChatTokens();
  const frame = {
    width: size,
    height: size,
    borderRadius: IMAGE_RADIUS,
    backgroundColor: t.cardInset,
  };
  if (!view.image) return <View style={[styles.picture, frame]} />;
  const uri = transformedImageUrl(view.image, { width: 720 }) ?? view.image;
  return (
    <View style={[styles.picture, frame]}>
      {view.poster ? (
        <>
          {/* A poster keeps its whole picture; a blurred copy fills the frame around it. */}
          <Image
            source={{
              uri: transformedImageUrl(view.image, { width: 64, quality: 40 }) ?? view.image,
            }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            blurRadius={24}
            cachePolicy="memory-disk"
          />
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            cachePolicy="memory-disk"
            transition={imageFade(150)}
          />
        </>
      ) : (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={imageFade(150)}
        />
      )}
      {view.tag ? (
        <View style={[styles.tag, { backgroundColor: t.card }]}>
          <Text style={[styles.tagText, { color: t.textPrimary }]}>{view.tag}</Text>
        </View>
      ) : null}
      {view.badge ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{view.badge}</Text>
        </View>
      ) : null}
    </View>
  );
}

function RichCard({ view, width, onPress }: { view: ContentCardView; width: number; onPress: () => void }) {
  const t = useChatTokens();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={view.accessibilityLabel}
      style={({ pressed }) => [cardSurface(t), styles.card, { width, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
    >
      <Picture view={view} size={width - 2 * INSET - 2} />
      <View style={[styles.text, { height: TEXT_HEIGHT - INSET }]}>
        {view.eyebrow ? (
          <Text numberOfLines={1} style={[styles.eyebrow, { color: t.textSecondary }]}>
            {view.eyebrow}
          </Text>
        ) : null}
        <Text numberOfLines={2} style={[styles.title, { color: t.textPrimary }]}>
          {view.title}
        </Text>
        {view.subtitle ? (
          <Text numberOfLines={1} style={[styles.subtitle, { color: t.textPrimary }]}>
            {view.subtitle}
          </Text>
        ) : null}
        <Text numberOfLines={1} style={styles.meta}>
          {view.strong ? <Text style={[styles.strong, { color: t.textPrimary }]}>{view.strong}</Text> : null}
          {view.strong && view.muted ? '  ' : null}
          {view.muted ? <Text style={[styles.muted, { color: t.textSecondary }]}>{view.muted}</Text> : null}
        </Text>
      </View>
    </Pressable>
  );
}

/** The Explore hero card, lifted off the thread with the shared card shadow. */
function HeroInChat({ event, width, height }: { event: ContentCardRecords['events']; width: number; height: number }) {
  const t = useChatTokens();
  return (
    <View style={[styles.heroShadow, { width, height, boxShadow: t.cardShadow } as ViewStyle]}>
      <HeroEventCard event={event} onPress={() => openEvent(event)} style={{ width, height }} />
    </View>
  );
}

/**
 * The app's own records inside an answer, as high-fidelity cards. One card sits in the
 * middle of the screen; several form a slider that starts at the bubbles' left edge and
 * runs to the screen edge, with room above and below so the shadow is never cut off.
 */
export function ContentCards({ kind, ids }: { kind: ContentCardKind; ids: string[] }) {
  const t = useChatTokens();
  const { width: screenWidth } = useContentDimensions();
  // Short windows (a Flip's cover screen): the event card shrinks so the thread stays readable.
  const eventCardHeight = useFitHeight(EVENT_CARD_HEIGHT, 0.7, 240);
  const railLock = useRailLockTouchHandlers();
  const open = useOpen(kind);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['chat-cards', kind, ids.join(',')],
    queryFn: () => fetchContentCards(kind, ids),
    staleTime: STALE_MS,
    enabled: KINDS.includes(kind),
  });

  // A kind this build does not know.
  if (!KINDS.includes(kind)) return null;

  const isEvents = kind === 'events';
  const width = isEvents ? eventCardWidth(screenWidth) : chatCardWidth(screenWidth);
  const count = data?.length ?? ids.length;
  const edge = count === 1 ? centeredInset(screenWidth, width) : SLIDER_EDGE;
  const cardHeight = isEvents ? eventCardHeight : width - 2 + TEXT_HEIGHT;

  if (isPending) {
    return (
      <View accessibilityLabel="Karten werden geladen" style={[styles.bleed, styles.loading, { paddingLeft: edge }]}>
        {ids.slice(0, 3).map((id) => (
          <ShimmerBlock
            key={id}
            width={width}
            height={cardHeight}
            radius={chatSize.cardRadius}
            style={styles.noShrink}
          />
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

  const records = data as ContentCardRecords[ContentCardKind][];
  return (
    <FlatList
      {...railLock}
      horizontal
      data={records}
      keyExtractor={(r) => r.id}
      renderItem={({ item }) => (
        isEvents ? (
          <HeroInChat event={item as ContentCardRecords['events']} width={width} height={eventCardHeight} />
        ) : (
          <RichCard view={contentCardView(kind as ContentCardKind, item)} width={width} onPress={() => open(item)} />
        )
      )}
      ItemSeparatorComponent={Gap}
      extraData={width}
      showsHorizontalScrollIndicator={false}
      scrollEnabled={records.length > 1}
      keyboardShouldPersistTaps="handled"
      nestedScrollEnabled
      snapToInterval={width + SLIDER_GAP}
      decelerationRate="fast"
      disableIntervalMomentum
      removeClippedSubviews={false}
      initialNumToRender={3}
      style={styles.bleed}
      contentContainerStyle={[styles.content, { paddingLeft: edge, paddingRight: count === 1 ? edge : SLIDER_EDGE }]}
    />
  );
}

const Gap = () => <View style={styles.gap} />;

const styles = StyleSheet.create({
  bleed: {
    marginHorizontal: -chatSize.screenPadH,
    flexGrow: 0,
    overflow: 'visible',
  },
  content: {
    paddingTop: SLIDER_SHADOW_TOP,
    paddingBottom: SLIDER_SHADOW_BOTTOM,
  },
  gap: { width: SLIDER_GAP },
  loading: {
    flexDirection: 'row',
    gap: SLIDER_GAP,
    paddingTop: SLIDER_SHADOW_TOP,
    paddingBottom: SLIDER_SHADOW_BOTTOM,
    overflow: 'hidden',
  },
  noShrink: { flexShrink: 0 },
  card: { padding: INSET },
  heroShadow: { borderRadius: 24, height: EVENT_CARD_HEIGHT },
  picture: { overflow: 'hidden' },
  text: {
    paddingHorizontal: 8,
    paddingTop: 12,
    gap: 3,
  },
  eyebrow: {
    fontFamily: chatFont.medium,
    fontSize: 12.5,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  title: {
    fontFamily: chatFont.semiBold,
    fontSize: 16.5,
    lineHeight: 21,
    letterSpacing: -0.2,
  },
  subtitle: { fontFamily: chatFont.medium, fontSize: 15, lineHeight: 20, marginTop: 1 },
  meta: { marginTop: 2 },
  /** The white day tag of the Explore hero cards. */
  tag: {
    position: 'absolute',
    top: 10,
    left: 10,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  tagText: { fontFamily: chatFont.semiBold, fontSize: 12.5 },
  strong: { fontFamily: chatFont.bold, fontSize: 15 },
  muted: { fontFamily: chatFont.regular, fontSize: 14 },
  badge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(0,0,0,0.72)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { fontFamily: chatFont.semiBold, fontSize: 12, color: '#FFFFFF' },
  note: {
    alignSelf: 'flex-start',
    maxWidth: chatSize.bubbleMaxWidth,
    borderRadius: chatSize.bubbleRadius,
    paddingHorizontal: chatSize.bubblePadH,
    paddingVertical: chatSize.bubblePadV,
  },
});

export default ContentCards;
