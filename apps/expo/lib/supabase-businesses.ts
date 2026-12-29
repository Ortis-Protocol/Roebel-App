import { supabase } from './supabase';
import { canSignSilently } from './signed-request';
import { venueWrite, type VenueSigner } from './venue-writes';
import type { BusinessRecord, CreateBusinessInput } from './types';

/**
 * Fetch all approved businesses
 */
export async function fetchBusinesses(): Promise<BusinessRecord[]> {
  const { data, error } = await supabase
    .from('businesses')
    .select('*')
    .eq('status', 'published')
    .order('name', { ascending: true });

  if (error) {
    console.error('Error fetching businesses:', error);
    return [];
  }

  return data as BusinessRecord[];
}

/**
 * Fetch a single business by slug
 */
export async function fetchBusinessBySlug(slug: string): Promise<BusinessRecord | null> {
  const { data, error } = await supabase
    .from('businesses')
    .select('*')
    .eq('slug', slug)
    // 'seeded' = town-agent row of a place outside Röbel (only the place-scoped lists link to it)
    .in('status', ['published', 'seeded', 'claimed'])
    .single();

  if (error) {
    console.error('Error fetching business:', error);
    return null;
  }

  return data as BusinessRecord;
}

/**
 * Fetch all businesses owned by a wallet address (any status)
 */
export async function fetchBusinessesByOwner(walletAddress: string): Promise<BusinessRecord[]> {
  const { data, error } = await supabase
    .from('businesses')
    .select('*')
    .eq('owner_wallet_address', walletAddress.toLowerCase())
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching user businesses:', error);
    return [];
  }

  return data as BusinessRecord[];
}

/**
 * The business behind the ACTIVE org account (businesses.account_id), falling back to the newest
 * business of the owner wallet — until the account link exists (migration 20261124_org_analytics)
 * or for businesses the backfill could not attribute.
 */
export async function fetchPrimaryBusinessForAccount(
  accountId: string | null | undefined,
  walletAddress: string | null | undefined,
  signer?: VenueSigner
): Promise<BusinessRecord | null> {
  // `true` once we know businesses.account_id exists (no 42703), so links can be written.
  let linkColumn = false;
  if (accountId) {
    const { data, error } = await supabase
      .from('businesses')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false });
    if (!error) {
      linkColumn = true;
      if (data && data.length > 0) return data[0] as BusinessRecord;
    }
  }
  if (!walletAddress) return null;
  // Only businesses not linked to some OTHER org: never show org B's Anzeigen inside org A.
  const owned = (await fetchBusinessesByOwner(walletAddress)).filter((b: any) => !b.account_id);
  const pick = owned.find((b) => b.status === 'approved') ?? owned[0] ?? null;
  if (pick && accountId && linkColumn && signer) {
    // Opening the business while acting as this org claims it for the org (analytics need the link).
    // Only without a fingerprint prompt: nobody asked for anything here.
    void canSignSilently(signer)
      .then((silent) => (silent ? venueWrite(signer, 'business_link', { id: pick.id, account_id: accountId }) : null))
      .catch(() => {});
  }
  return pick;
}

/**
 * Create a new business profile; the server sets status = 'pending' and the signer as owner
 */
export async function createBusiness(signer: VenueSigner, input: CreateBusinessInput, accountId?: string): Promise<BusinessRecord> {
  return venueWrite<BusinessRecord>(signer, 'business_create', { fields: input, account_id: accountId });
}

/**
 * Update an existing business profile
 */
export async function updateBusiness(
  signer: VenueSigner,
  businessId: string,
  updates: Partial<Pick<BusinessRecord, 'name' | 'description' | 'category' | 'phone' | 'email' | 'website_url' | 'address' | 'cover_image_url' | 'logo_url' | 'gallery_images' | 'opening_hours'>>
): Promise<BusinessRecord> {
  return venueWrite<BusinessRecord>(signer, 'business_update', { id: businessId, fields: updates });
}
