import React, { memo, useId, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Platform, Share } from 'react-native';
import { Link } from 'expo-router';
import Animated from 'react-native-reanimated';
import { Image } from 'expo-image';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { prefetchEventDetail, seedEventDetail } from '@/lib/queries/detailQueries';
import { EVENT_SHARED_TRANSITION } from '@/lib/navigation/sharedTransition';
import { imageFade } from '@/lib/image-fade';
import { transformedImageUrl } from '@/lib/image-url';
import { formatLocation, formatTime } from '@/lib/utils';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import type { EventRecord } from '@/lib/types';
import { ShareIcon } from '@/components/Icons';
import InterestButton from '@/components/InterestButton';
import EventInterestPeek from '@/components/EventInterestPeek';
import EventCancelledScrim from '@/components/EventCancelledScrim';

const RADIUS = 20;
const IMAGE_ASPECT = 16 / 9;

/** "SA., 11. JULI · 19:30" */
export function formatListDate(dateISO: string, time: string | null | undefined): string {
  const day = format(parseISO(dateISO), 'EEE, d. MMMM', { locale: de }).toUpperCase();
  const t = formatTime(time);
  return t ? `${day} · ${t}` : day;
}

async function shareEvent(event: EventRecord) {
  try {
    await Share.share({
      message: `${event.title}\n\n${event.location ? `📍 ${event.location}\n` : ''}https://www.roebel.app/events/${event.id}`,
      title: event.title,
    });
  } catch {
    // dismissed
  }
}

/**
 * One event in the Erkunden "Events" list: a wide picture with share + heart on it,
 * then title, date line, place · organiser and who is interested.
 * Portrait flyers are shown whole on a blurred copy of themselves instead of being cut.
 * Opens the detail page with the same zoom/shared-element transition as the rail posters.
 */
function ExploreEventListCard({ event }: { event: EventRecord }) {
  const { colors } = useTheme();
  const [portrait, setPortrait] = useState(false);
  const reactId = useId();
  const sharedTag = Platform.OS === 'android' ? `event-poster-${event.id}-${reactId}` : undefined;
  const uri = event.image_url ? transformedImageUrl(event.image_url, { width: 720 }) ?? undefined : undefined;
  // Backdrop for portrait flyers: a tiny thumbnail blurred a little is far cheaper than blurring the full picture.
  const thumb = event.image_url ? transformedImageUrl(event.image_url, { width: 48 }) ?? undefined : undefined;
  const place = formatLocation(event.location);
  const meta = [place, event.organizer_name ? `von ${event.organizer_name}` : null].filter(Boolean).join(' · ');

  return (
    <View style={styles.card}>
      <Link
        href={{ pathname: '/event/[id]', params: sharedTag ? { id: event.id, st: sharedTag } : { id: event.id } }}
        asChild
        onPress={() => seedEventDetail(event)}
      >
        <Pressable
          onPressIn={() => prefetchEventDetail(event.id)}
          style={styles.press}
          accessibilityRole="button"
          accessibilityLabel={`Details für ${event.title}${event.is_cancelled ? ' (abgesagt)' : ''} öffnen`}
        >
          {({ pressed }) => (
            <View style={pressed ? styles.pressed : undefined}>
              <Link.AppleZoom>
                <Animated.View
                  sharedTransitionTag={sharedTag}
                  sharedTransitionStyle={sharedTag ? EVENT_SHARED_TRANSITION : undefined}
                  style={StyleSheet.flatten([styles.media, { backgroundColor: colors.cardPlaceholder }])}
                >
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
                  ) : null}
                  {event.is_cancelled ? <EventCancelledScrim radius={RADIUS} /> : null}
                </Animated.View>
              </Link.AppleZoom>

              <View style={styles.caption}>
                <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>
                  {event.title}
                </Text>
                <Text style={[styles.date, { color: colors.textSecondary }]} numberOfLines={1}>
                  {formatListDate(event.date, event.time)}
                </Text>
                {meta ? (
                  <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                    {meta}
                  </Text>
                ) : null}
                <EventInterestPeek eventId={event.id} style={styles.peek} />
              </View>
            </View>
          )}
        </Pressable>
      </Link>

      {/* Over the picture, outside the Link so a tap here never opens the event */}
      <View style={styles.actions} pointerEvents="box-none">
        <Pressable
          onPress={() => shareEvent(event)}
          hitSlop={6}
          style={({ pressed }) => [styles.actionButton, pressed && styles.actionPressed]}
          accessibilityRole="button"
          accessibilityLabel={`${event.title} teilen`}
        >
          <ShareIcon size={20} color="#FFFFFF" />
        </Pressable>
        <View style={styles.actionButton}>
          <InterestButton eventId={event.id} iconOnly variant="onImage" />
        </View>
      </View>
    </View>
  );
}

export default memo(ExploreEventListCard);

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginBottom: 28,
  },
  press: {
    width: '100%',
  },
  pressed: {
    opacity: 0.92,
    transform: [{ scale: 0.985 }],
  },
  media: {
    width: '100%',
    aspectRatio: IMAGE_ASPECT,
    borderRadius: RADIUS,
    overflow: 'hidden',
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
  date: {
    fontFamily: fontFamily.medium,
    fontSize: 13,
    letterSpacing: 0.3,
  },
  meta: {
    fontFamily: fontFamily.regular,
    fontSize: 14,
  },
  peek: {
    marginTop: 8,
  },
  actions: {
    position: 'absolute',
    top: 12,
    right: 12,
    flexDirection: 'row',
    gap: 8,
  },
  actionButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.32)',
  },
  actionPressed: {
    opacity: 0.7,
  },
});
