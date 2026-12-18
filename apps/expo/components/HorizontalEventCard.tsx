import { prefetchEventDetail, seedEventDetail } from '@/lib/queries/detailQueries';
import React, { memo, useId, useState } from 'react';
import { Link } from 'expo-router';
import { View, Text, Pressable, StyleSheet, Platform } from 'react-native';
import Animated from 'react-native-reanimated';
import { EVENT_SHARED_TRANSITION } from '@/lib/navigation/sharedTransition';
import { imageFade } from '@/lib/image-fade';
import { Image } from 'expo-image';
import { EventRecord } from '@/lib/types';
import { currency, formatEventCardWhen, formatLocation } from '@/lib/utils';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import EventInterestPeek from './EventInterestPeek';
import EventCancelledScrim from './EventCancelledScrim';
import { transformedImageUrl } from '@/lib/image-url';
import LiveEventMedia, { isStreaming, useEventLiveShow } from '@/components/live/LiveEventMedia';

import { POSTER_ASPECT_RATIO, POSTER_CARD_WIDTH, POSTER_RADIUS } from '@/constants/poster';

export { POSTER_ASPECT_RATIO, POSTER_CARD_WIDTH, POSTER_RADIUS };

type Props = {
  event: EventRecord;
  /** Stretch the card to its container width and show the image at its
   *  natural aspect ratio (no crop) instead of the fixed rail poster. */
  fullWidth?: boolean;
};

/**
 * Poster card for the explore rails ("Diese Woche", "In der Nähe", "Alle
 * Veranstaltungen") and the detail page's "Weitere Veranstaltungen": the
 * flyer tall and uncropped, then title, price · place, a relative "when"
 * line and the interest peek (avatar stack + count). No date badge, no
 * heart — interest is toggled on the detail page.
 *
 * On iOS 18+ the poster zooms into the detail page's flyer
 * (Link.AppleZoom → Link.AppleZoomTarget in app/event/[id].tsx) and shrinks
 * back on dismiss. On Android the poster is a Reanimated shared element
 * (needs a native build with ENABLE_SHARED_ELEMENT_TRANSITIONS; a no-op
 * before that). Its tag is unique per card instance, because the same event
 * can sit in two rails, and travels to the detail page as the `st` param.
 */
function HorizontalEventCard({ event, fullWidth = false }: Props) {
  const { colors } = useTheme();
  const liveShow = useEventLiveShow(event.id);
  const when = formatEventCardWhen(event.date, event.time);
  const place = formatLocation(event.location);
  const price = event.ticket_price == null ? null : currency(event.ticket_price);
  const priceAndPlace = [price, place].filter(Boolean).join(' · ');
  // In full-width mode we size the image container to the picture's own
  // aspect ratio so it scales up without cropping. Default to A4 until loaded.
  const [aspectRatio, setAspectRatio] = useState(POSTER_ASPECT_RATIO);
  const reactId = useId();
  const sharedTag = Platform.OS === 'android' ? `event-poster-${event.id}-${reactId}` : undefined;

  return (
    <Link href={{ pathname: '/event/[id]', params: sharedTag ? { id: event.id, st: sharedTag } : { id: event.id } }} asChild onPress={() => seedEventDetail(event)}>
      <Pressable
        onPressIn={() => prefetchEventDetail(event.id)}
        // Plain style object, no ({ pressed }) => style: Link asChild merges styles through a Slot
        // that drops function styles (the card lost its width and the poster grew full-screen).
        style={fullWidth ? styles.cardFullWidth : styles.card}
        accessibilityRole="button"
        accessibilityLabel={`Details für ${event.title} öffnen`}
      >
      {({ pressed }) => (
      <View style={pressed ? styles.cardPressed : undefined}>
      <Link.AppleZoom>
      <Animated.View
        sharedTransitionTag={sharedTag}
        sharedTransitionStyle={sharedTag ? EVENT_SHARED_TRANSITION : undefined}
        // One flattened object: Link.AppleZoom is a Slot, which mangles style arrays.
        style={StyleSheet.flatten([
          styles.poster,
          { aspectRatio: fullWidth ? aspectRatio : POSTER_ASPECT_RATIO, backgroundColor: colors.cardPlaceholder },
        ])}
      >
        {event.image_url ? (
          <Image
            source={{ uri: transformedImageUrl(event.image_url, { width: 640 }) ?? undefined }}
            style={styles.posterImage}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={event.image_url ?? undefined}
            transition={imageFade(150)}
            accessibilityIgnoresInvertColors
            onLoad={
              fullWidth
                ? (e) => {
                    const { width, height } = e.source;
                    if (width && height) setAspectRatio(width / height);
                  }
                : undefined
            }
          />
        ) : null}
        {isStreaming(liveShow) ? <LiveEventMedia show={liveShow} style={{ borderRadius: POSTER_RADIUS }} /> : null}
        {event.is_cancelled && <EventCancelledScrim radius={POSTER_RADIUS} compact />}
      </Animated.View>
      </Link.AppleZoom>

      <View style={styles.caption}>
        <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
          {event.title}
        </Text>
        {priceAndPlace ? (
          <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
            {priceAndPlace}
          </Text>
        ) : null}
        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
          {when}
        </Text>
        <EventInterestPeek eventId={event.id} style={styles.peek} />
      </View>
      </View>
      )}
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  card: {
    width: POSTER_CARD_WIDTH,
  },
  cardFullWidth: {
    width: '100%',
  },
  cardPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
  poster: {
    width: '100%',
    borderRadius: POSTER_RADIUS,
    overflow: 'hidden',
  },
  posterImage: {
    width: '100%',
    height: '100%',
  },
  caption: {
    paddingTop: 12,
    gap: 4,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: fontFamily.medium,
  },
  meta: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fontFamily.regular,
  },
  peek: {
    marginTop: 6,
  },
});

export default memo(HorizontalEventCard);
