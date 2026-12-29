import { supabase } from './supabase';
import type { BusinessRecord, RestaurantRecord } from './types';

export type ClaimedVenue =
  | { table: 'restaurants'; venue: RestaurantRecord }
  | { table: 'businesses'; venue: BusinessRecord };

export const venueHref = (v: ClaimedVenue) => `/${v.table === 'restaurants' ? 'restaurant' : 'business'}/${v.venue.slug}`;

/** The entry an organisation took over (OSP-19), or null. */
export async function fetchClaimedVenue(accountId: string): Promise<ClaimedVenue | null> {
  const [r, b] = await Promise.all([
    supabase.from('restaurants').select('*').eq('account_id', accountId).eq('status', 'claimed').limit(1).maybeSingle(),
    supabase.from('businesses').select('*').eq('account_id', accountId).eq('status', 'claimed').limit(1).maybeSingle(),
  ]);
  if (r.data) return { table: 'restaurants', venue: r.data as unknown as RestaurantRecord };
  if (b.data) return { table: 'businesses', venue: b.data as unknown as BusinessRecord };
  return null;
}
