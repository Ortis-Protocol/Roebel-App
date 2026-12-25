import { useEffect } from 'react';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useComposer, type ComposerParams } from '@/context/ComposerContext';
import type { FeedType } from '@/lib/types/feed';

type CreateParams = {
  feedType?: string;
  /** Prefilled post text (the stamp moment's "Teilen": "Ich war dabei: <Event>"). */
  initialText?: string;
  linkedEventId?: string;
  linkedEventTitle?: string;
  linkedEventDate?: string;
  linkedEventTime?: string;
  linkedEventLocation?: string;
  linkedEventImageUrl?: string;
  linkedEventCategory?: string;
  linkedListingId?: string;
  linkedListingTitle?: string;
  linkedListingPrice?: string;
  linkedListingPriceType?: string;
  linkedListingCategory?: string;
  linkedListingCondition?: string;
  linkedListingMediaUrls?: string;
  linkedListingNeighborhood?: string;
  /** JSON of a LinkedDealRef (from the deal wizard's share sheet). */
  linkedDeal?: string;
  linkedMiniAppId?: string;
  linkedMiniAppSlug?: string;
  linkedMiniAppName?: string;
  linkedMiniAppDescription?: string;
  linkedMiniAppIconUrl?: string;
  linkedMiniAppPrimaryColor?: string;
  linkedMiniAppCategory?: string;
  quotedPostId?: string;
};

function parseJson<T>(value: string | undefined): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

function toComposerParams(p: CreateParams): ComposerParams {
  const out: ComposerParams = {};
  if (p.feedType === 'main' || p.feedType === 'rathaus' || p.feedType === 'app') {
    out.feedType = p.feedType as FeedType;
  }
  if (p.initialText) out.initialText = p.initialText;
  if (p.quotedPostId) out.quotedPostId = p.quotedPostId;
  if (p.linkedEventId) {
    out.linkedEvent = {
      id: p.linkedEventId,
      title: p.linkedEventTitle || '',
      date: p.linkedEventDate || '',
      time: p.linkedEventTime || null,
      location: p.linkedEventLocation || '',
      image_url: p.linkedEventImageUrl || null,
      category: p.linkedEventCategory || null,
    } as ComposerParams['linkedEvent'];
  }
  if (p.linkedListingId) {
    out.linkedListing = {
      id: p.linkedListingId,
      title: p.linkedListingTitle || '',
      price: parseFloat(p.linkedListingPrice || '0'),
      price_type: p.linkedListingPriceType || 'fixed',
      category: p.linkedListingCategory || 'sonstiges',
      condition: p.linkedListingCondition || null,
      media_urls: parseJson<string[]>(p.linkedListingMediaUrls),
      neighborhood: p.linkedListingNeighborhood || null,
    } as ComposerParams['linkedListing'];
  }
  const deal = parseJson<NonNullable<ComposerParams['linkedDeal']>>(p.linkedDeal);
  if (deal?.id) out.linkedDeal = deal;
  if (p.linkedMiniAppId && p.linkedMiniAppSlug) {
    out.linkedMiniApp = {
      id: p.linkedMiniAppId,
      slug: p.linkedMiniAppSlug,
      name: p.linkedMiniAppName || '',
      description: p.linkedMiniAppDescription || null,
      icon_url: p.linkedMiniAppIconUrl || null,
      primary_color: p.linkedMiniAppPrimaryColor || null,
      category: p.linkedMiniAppCategory || null,
    };
  }
  return out;
}

/**
 * `/create` is no page any more: the composer is a bottom sheet over whatever
 * screen is open (ComposerContext). Links that still point here (share
 * routes, chat tiles, deep links) land on this invisible screen, which opens
 * the sheet with their params and steps back.
 */
export default function CreateRedirect() {
  const router = useRouter();
  const params = useLocalSearchParams<CreateParams>();
  const { openComposer } = useComposer();

  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
    openComposer(toComposerParams(params));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
