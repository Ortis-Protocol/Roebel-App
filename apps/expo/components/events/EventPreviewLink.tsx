import React from 'react';
import { Platform, Share } from 'react-native';
import { Link } from 'expo-router';
import type { EventRecord } from '@/lib/types';
import { seedEventDetail } from '@/lib/queries/detailQueries';

/**
 * iOS only: an event card that opens like a system link. A tap opens the event as before; a long
 * press shows the native preview of the event page with a "Teilen" action (UIKit context menu
 * through expo-router's Link.Preview). Cards use `EVENT_PREVIEW` to leave their own onPress out,
 * because the link navigates here.
 *
 * Android and web render the card unchanged.
 */
export const EVENT_PREVIEW = Platform.OS === 'ios';

type Props = { event: EventRecord; children: React.ReactElement };

export default function EventPreviewLink({ event, children }: Props) {
  if (!EVENT_PREVIEW) return children;

  const share = () => {
    void Share.share({
      // Same text as the share button on the event page.
      message: `${event.title}\n\n${event.location ? `📍 ${event.location}\n` : ''}https://www.roebel.app/events/${event.id}`,
      title: event.title,
    }).catch(() => undefined);
  };

  return (
    <Link
      href={{ pathname: '/event/[id]', params: { id: event.id } }}
      asChild
      // Same instant first frame as openEvent(): the detail query starts from the card's record.
      onPress={() => seedEventDetail(event)}
    >
      <Link.Trigger>{children}</Link.Trigger>
      <Link.Preview />
      <Link.Menu>
        <Link.MenuAction title="Teilen" icon="square.and.arrow.up" onPress={share} />
      </Link.Menu>
    </Link>
  );
}
