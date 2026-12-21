/**
 * What one data card in a chat answer shows, for every kind the same shape:
 * picture, small grey label, title and a meta line (strong part + quiet part).
 * Pure, so the wording is tested without rendering.
 */
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import {
  CONDITION_LABELS,
  DEAL_TYPE_LABELS,
  MARKETPLACE_CATEGORY_LABELS,
  PRICE_TYPE_LABELS,
} from '@/lib/map/constants';
import { SUB_TYPE_LABELS } from '@/lib/types';
import type { ContentCardKind } from '@/lib/chat/types';
import type { ContentCardRecords } from '@/lib/chat/content-cards';

export type ContentCardView = {
  id: string;
  image: string | null;
  /** Posters keep their whole picture (contained over a blurred copy); photos fill the frame. */
  poster: boolean;
  eyebrow: string;
  title: string;
  /** Line right under the title (events: the place). */
  subtitle: string;
  strong: string;
  muted: string;
  /** White tag on the picture, as on the Explore hero cards (events: the day). */
  tag: string | null;
  /** Dark label on the picture, e.g. "Abgesagt". */
  badge: string | null;
  accessibilityLabel: string;
};

function day(date: string | null | undefined): string {
  if (!date) return '';
  try {
    return format(parseISO(date), 'EEE, d. MMM', { locale: de });
  } catch {
    return '';
  }
}

/** The hero cards' day tag: the weekday within the coming week, else a short date. */
export function dayTag(date: string | null | undefined, now: Date = new Date()): string | null {
  if (!date) return null;
  try {
    const d = parseISO(date);
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((d.getTime() - today.getTime()) / 86_400_000);
    if (days === 0) return 'Heute';
    if (days === 1) return 'Morgen';
    if (days > 1 && days < 7) return format(d, 'EEEE', { locale: de });
    return format(d, 'EEE, d. MMM', { locale: de });
  } catch {
    return null;
  }
}

/** "19:00:00" → "19:00 Uhr". */
function clock(time: string | null | undefined): string {
  return time && /^\d{1,2}:\d{2}/.test(time) ? `${time.slice(0, 5)} Uhr` : '';
}

/** First part of an address ("Marktplatz 1, 17207 Röbel" → "Marktplatz 1"). */
function shortPlace(location: string | null | undefined): string {
  return (location ?? '').split(',')[0]?.trim() ?? '';
}

function euro(price: number, priceType: string): string {
  if (priceType === 'free') return 'Gratis';
  const value = price.toLocaleString('de-DE', {
    style: 'currency',
    currency: 'EUR',
  });
  const suffix = PRICE_TYPE_LABELS[priceType] || '';
  return suffix ? `${value} ${suffix}` : value;
}

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');

export function contentCardView<K extends ContentCardKind>(
  kind: K,
  record: ContentCardRecords[K],
  now: Date = new Date(),
): ContentCardView {
  switch (kind) {
    case 'events': {
      const e = record as ContentCardRecords['events'];
      return finish(e.id, {
        image: e.image_url,
        poster: true,
        eyebrow: '',
        title: e.title,
        subtitle: shortPlace(e.location),
        strong: '',
        muted: join(clock(e.time), e.organizer_name ? `Von ${e.organizer_name}` : null),
        tag: e.is_cancelled ? null : dayTag(e.date, now),
        badge: e.is_cancelled ? 'Abgesagt' : null,
      });
    }
    case 'news': {
      const n = record as ContentCardRecords['news'];
      return finish(n.id, {
        image: n.cover_image_url,
        poster: false,
        eyebrow: n.author_name ?? '',
        title: n.title,
        strong: day(n.published_at),
        muted: n.category ?? '',
        subtitle: '',
        tag: null,
        badge: null,
      });
    }
    case 'deals': {
      const d = record as ContentCardRecords['deals'];
      return finish(d.id, {
        image: d.image_url ?? d.media_urls?.[0] ?? null,
        poster: false,
        eyebrow: d.business?.name ?? '',
        title: d.title,
        strong: d.deal_value || DEAL_TYPE_LABELS[d.deal_type] || '',
        muted: d.end_date ? `bis ${day(d.end_date)}` : '',
        subtitle: '',
        tag: null,
        badge: null,
      });
    }
    case 'listings': {
      const l = record as ContentCardRecords['listings'];
      return finish(l.id, {
        image: l.media_urls?.[0] ?? null,
        poster: false,
        eyebrow: MARKETPLACE_CATEGORY_LABELS[l.category] ?? l.category ?? '',
        title: l.title,
        strong: euro(l.price, l.price_type),
        muted: join(l.condition ? CONDITION_LABELS[l.condition] : null, l.neighborhood),
        subtitle: '',
        tag: null,
        badge: l.status === 'reserved' ? 'Reserviert' : null,
      });
    }
    case 'orgs': {
      const o = record as ContentCardRecords['orgs'];
      return finish(o.id, {
        image: o.cover_url ?? o.avatar_url ?? null,
        poster: !o.cover_url && !!o.avatar_url,
        eyebrow: (o.sub_type && SUB_TYPE_LABELS[o.sub_type]) || 'Organisation',
        title: o.name,
        strong: o.is_verified ? 'Verifiziert' : '',
        muted: shortPlace(o.address),
        subtitle: '',
        tag: null,
        badge: null,
      });
    }
    default:
      throw new Error(`unknown card kind ${String(kind)}`);
  }
}

function finish(id: string, v: Omit<ContentCardView, 'id' | 'accessibilityLabel'>): ContentCardView {
  return { id, ...v, accessibilityLabel: join(v.tag, v.title, v.subtitle, v.strong, v.muted) };
}
