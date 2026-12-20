/**
 * Records behind a chat 'cards' part. The part only names ids, so a card always
 * shows the current state (cancelled, sold, new picture) even in an old thread.
 */
import { supabase } from '@/lib/supabase';
import { ROEBEL_AGS } from '@/lib/town-data';
import type { ContentCardKind } from '@/lib/chat/types';
import type {
  BusinessDealWithBusiness,
  EventRecord,
  MarketplaceListingRecord,
  NewsArticle,
  OrgAccountCardRecord,
  OrgSubType,
} from '@/lib/types';

export type OrgContentCard = OrgAccountCardRecord & { sub_type: OrgSubType | null };

export type ContentCardRecords = {
  events: EventRecord;
  news: NewsArticle;
  deals: BusinessDealWithBusiness;
  listings: MarketplaceListingRecord;
  orgs: OrgContentCard;
};

/** Rows in the order of `ids`; ids without a row (deleted, hidden) are left out. */
export function inIdOrder<T extends { id: string }>(rows: T[], ids: string[]): T[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter((r): r is T => r !== undefined);
}

function queryFor(kind: ContentCardKind, ids: string[]) {
  switch (kind) {
    case 'events':
      // Röbel App: never another town's events.
      return supabase.from('events').select('*').eq('status', 'approved').eq('place_ags', ROEBEL_AGS).in('id', ids);
    case 'news':
      return supabase.from('news_articles').select('*').eq('status', 'published').in('id', ids);
    case 'deals':
      return supabase
        .from('business_deals')
        .select('*, business:businesses(id, name, slug, logo_url, category)')
        .eq('is_active', true)
        .in('id', ids);
    case 'listings':
      return supabase.from('marketplace_listings').select('*').eq('status', 'active').in('id', ids);
    case 'orgs':
      return supabase
        .from('accounts' as any)
        .select('id, name, avatar_url, cover_url, address, is_verified, sub_type')
        .eq('account_type', 'organisation')
        .in('id', ids);
  }
}

export async function fetchContentCards<K extends ContentCardKind>(kind: K, ids: string[]): Promise<ContentCardRecords[K][]> {
  const { data, error } = await queryFor(kind, ids);
  if (error) throw error;
  return inIdOrder((data ?? []) as unknown as ContentCardRecords[K][], ids);
}
