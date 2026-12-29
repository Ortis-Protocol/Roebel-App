import { supabase } from './supabase';
import { venueWrite, type VenueSigner } from './venue-writes';
import type { BusinessDealRecord, CreateDealInput, DealAnalytics } from './types';
import { trackEvent } from './analytics/track';

/**
 * Fetch all deals for a business
 */
export async function fetchDealsByBusiness(businessId: string): Promise<BusinessDealRecord[]> {
  const { data, error } = await supabase
    .from('business_deals')
    .select('*')
    .eq('business_id', businessId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching deals:', error);
    return [];
  }

  return data as BusinessDealRecord[];
}

/**
 * Fetch a single deal by ID
 */
export async function fetchDealById(dealId: string): Promise<BusinessDealRecord | null> {
  const { data, error } = await supabase
    .from('business_deals')
    .select('*')
    .eq('id', dealId)
    .single();

  if (error) {
    console.error('Error fetching deal:', error);
    return null;
  }

  return data as BusinessDealRecord;
}

/**
 * Create a new deal
 */
export async function createDeal(signer: VenueSigner, deal: CreateDealInput): Promise<BusinessDealRecord> {
  const { business_id, ...fields } = deal;
  return venueWrite<BusinessDealRecord>(signer, 'row_create', {
    kind: 'deal', parent_id: business_id, fields: { ...fields, status: fields.status || 'draft' },
  });
}

/**
 * Update a deal
 */
export async function updateDeal(
  signer: VenueSigner,
  dealId: string,
  updates: Partial<Pick<BusinessDealRecord, 'title' | 'description' | 'deal_type' | 'deal_value' | 'image_url' | 'start_date' | 'end_date' | 'status' | 'is_active'>>
): Promise<BusinessDealRecord> {
  return venueWrite<BusinessDealRecord>(signer, 'row_update', { kind: 'deal', id: dealId, fields: updates });
}

/**
 * Delete a deal
 */
export async function deleteDeal(signer: VenueSigner, dealId: string): Promise<void> {
  await venueWrite(signer, 'row_delete', { kind: 'deal', id: dealId });
}

/**
 * Increment deal views count
 */
export async function incrementDealViews(dealId: string, surface = 'deal'): Promise<void> {
  trackEvent({ objectType: 'deal', objectId: dealId, metric: 'view', surface });
  await supabase.rpc('increment_deal_views', { deal_id: dealId } as never);
}

/**
 * Increment deal clicks count
 */
export async function incrementDealClicks(dealId: string, surface = 'deal'): Promise<void> {
  trackEvent({ objectType: 'deal', objectId: dealId, metric: 'click', surface });
  await supabase.rpc('increment_deal_clicks', { deal_id: dealId } as never);
}

/**
 * Toggle deal boost status; the server sets the end (seven days)
 */
export async function toggleDealBoost(signer: VenueSigner, dealId: string, isBoosted: boolean): Promise<BusinessDealRecord> {
  return venueWrite<BusinessDealRecord>(signer, 'deal_boost', { id: dealId, on: isBoosted });
}

/**
 * Fetch all active deals (public-facing) with business info
 */
export async function fetchActiveDeals(): Promise<(BusinessDealRecord & { business?: any })[]> {
  const today = new Date().toISOString().split('T')[0];
  const { data, error } = await supabase
    .from('business_deals')
    .select('*, business:businesses(id, name, slug, logo_url, category)')
    .eq('status', 'active')
    .eq('is_active', true)
    .or(`end_date.is.null,end_date.gte.${today}`)
    .order('is_boosted', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching active deals:', error);
    return [];
  }

  return data as (BusinessDealRecord & { business?: any })[];
}

// Only the columns BusinessDealCard reads in its compact rail form plus the
// filter/order columns. A column that does not exist 42703-fails the whole
// select, so extend this list only with names verified against the schema.
const EXPLORE_DEAL_COLUMNS =
  'id, title, description, deal_type, deal_value, image_url, is_boosted, end_date, created_at, status, is_active, business:businesses(id, name, slug, logo_url, category)';

/**
 * Active deals for the Erkunden Marktplatz rail: same filters as
 * fetchActiveDeals, but narrowed columns and capped at the rail's size.
 */
export async function fetchExploreDeals(limit = 4): Promise<(BusinessDealRecord & { business?: any })[]> {
  const today = new Date().toISOString().split('T')[0];
  const { data, error } = await supabase
    .from('business_deals')
    .select(EXPLORE_DEAL_COLUMNS)
    .eq('status', 'active')
    .eq('is_active', true)
    .or(`end_date.is.null,end_date.gte.${today}`)
    .order('is_boosted', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    console.error('Error fetching explore deals:', error);
    return [];
  }

  return (data ?? []) as unknown as (BusinessDealRecord & { business?: any })[];
}

/**
 * Fetch analytics for a business's deals
 */
export async function fetchDealAnalytics(businessId: string): Promise<DealAnalytics> {
  const { data, error } = await supabase
    .from('business_deals')
    .select('id, deal_type, status, is_boosted, views_count, clicks_count')
    .eq('business_id', businessId);

  if (error) {
    console.error('Error fetching deal analytics:', error);
    return {
      totalDeals: 0,
      activeDeals: 0,
      totalViews: 0,
      totalClicks: 0,
      boostedDeals: 0,
      dealsByType: { discount: 0, special: 0, event: 0, new_product: 0 },
    };
  }

  const deals = data || [];
  return {
    totalDeals: deals.length,
    activeDeals: deals.filter(d => d.status === 'active').length,
    totalViews: deals.reduce((sum, d) => sum + (d.views_count || 0), 0),
    totalClicks: deals.reduce((sum, d) => sum + (d.clicks_count || 0), 0),
    boostedDeals: deals.filter(d => d.is_boosted).length,
    dealsByType: {
      discount: deals.filter(d => d.deal_type === 'discount').length,
      special: deals.filter(d => d.deal_type === 'special').length,
      event: deals.filter(d => d.deal_type === 'event').length,
      new_product: deals.filter(d => d.deal_type === 'new_product').length,
    },
  };
}
