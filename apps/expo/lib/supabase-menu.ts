import { supabase } from './supabase';
import { venueWriteOrAlert, type VenueSigner } from './venue-writes';
import type {
  MenuCategoryRecord,
  MenuItemRecord,
  MenuItemSide,
  MenuItemVariant,
  MenuItemVoteSummary,
  MenuItemWithDetails,
} from './types';

export async function fetchMenuCategories(restaurantId: string): Promise<MenuCategoryRecord[]> {
  const { data, error } = await supabase
    .from('menu_categories')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('sort_order', { ascending: true });
  if (error) { console.error('Error fetching categories:', error); return []; }
  return data as MenuCategoryRecord[];
}

export async function createMenuCategory(signer: VenueSigner, restaurantId: string, name: string): Promise<MenuCategoryRecord | null> {
  const saved = await venueWriteOrAlert<MenuCategoryRecord>(signer, 'row_create', { kind: 'category', parent_id: restaurantId, fields: { name } });
  return saved?.data ?? null;
}

/** False when it was not saved (the person has already been told). */
export async function updateMenuCategory(
  signer: VenueSigner,
  categoryId: string, updates: Partial<Pick<MenuCategoryRecord, 'name' | 'is_active' | 'sort_order'>>,
): Promise<boolean> {
  return !!(await venueWriteOrAlert(signer, 'row_update', { kind: 'category', id: categoryId, fields: updates }));
}

export async function deleteMenuCategory(signer: VenueSigner, categoryId: string): Promise<boolean> {
  return !!(await venueWriteOrAlert(signer, 'row_delete', { kind: 'category', id: categoryId }));
}

export async function fetchMenuItems(categoryId: string): Promise<MenuItemRecord[]> {
  const { data, error } = await supabase
    .from('menu_items')
    .select('*')
    .eq('category_id', categoryId)
    .order('sort_order', { ascending: true });
  if (error) { console.error('Error fetching items:', error); return []; }
  return data as MenuItemRecord[];
}

export async function createMenuItem(signer: VenueSigner, input: {
  restaurant_id: string;
  category_id: string;
  name: string;
  price: number;
  description?: string | null;
  is_vegetarian?: boolean;
  is_vegan?: boolean;
  is_available?: boolean;
  image_url?: string | null;
  sides_required?: boolean;
  sides_label?: string;
  variants_label?: string;
  sort_order?: number;
}): Promise<MenuItemRecord | null> {
  const { restaurant_id, ...fields } = input;
  const saved = await venueWriteOrAlert<MenuItemRecord>(signer, 'row_create', { kind: 'item', parent_id: restaurant_id, fields });
  return saved?.data ?? null;
}

/** False when it was not saved (the person has already been told). */
export async function updateMenuItem(
  signer: VenueSigner,
  itemId: string,
  updates: Partial<
    Pick<
      MenuItemRecord,
      | 'name'
      | 'description'
      | 'price'
      | 'is_vegetarian'
      | 'is_vegan'
      | 'is_available'
      | 'sort_order'
      | 'image_url'
      | 'image_thumb_url'
      | 'sides_required'
      | 'sides_label'
      | 'variants_label'
      | 'category_id'
    >
  >,
): Promise<boolean> {
  return !!(await venueWriteOrAlert(signer, 'row_update', { kind: 'item', id: itemId, fields: updates }));
}

export async function deleteMenuItem(signer: VenueSigner, itemId: string): Promise<boolean> {
  return !!(await venueWriteOrAlert(signer, 'row_delete', { kind: 'item', id: itemId }));
}

export async function fetchMenuItemSides(menuItemId: string): Promise<MenuItemSide[]> {
  const { data, error } = await supabase
    .from('menu_item_sides')
    .select('*')
    .eq('menu_item_id', menuItemId)
    .order('sort_order', { ascending: true });
  if (error) { console.error('Error fetching sides:', error); return []; }
  return (data ?? []) as MenuItemSide[];
}

export async function fetchMenuItemVariants(menuItemId: string): Promise<MenuItemVariant[]> {
  const { data, error } = await supabase
    .from('menu_item_variants')
    .select('*')
    .eq('menu_item_id', menuItemId)
    .order('sort_order', { ascending: true });
  if (error) { console.error('Error fetching variants:', error); return []; }
  return (data ?? []) as MenuItemVariant[];
}

export async function fetchMenuItemDetail(itemId: string): Promise<MenuItemWithDetails | null> {
  const { data: item, error } = await supabase
    .from('menu_items')
    .select('*')
    .eq('id', itemId)
    .single();
  if (error || !item) { console.error('Error fetching item:', error); return null; }
  const [sides, variants, voteSummary] = await Promise.all([
    fetchMenuItemSides(itemId),
    fetchMenuItemVariants(itemId),
    fetchMenuItemVoteSummary(itemId),
  ]);
  return { ...(item as MenuItemRecord), sides, variants, vote_summary: voteSummary };
}

export async function fetchMenuItemVoteSummary(itemId: string): Promise<MenuItemVoteSummary | null> {
  const { data, error } = await supabase
    .from('menu_item_vote_summary')
    .select('*')
    .eq('menu_item_id', itemId)
    .maybeSingle();
  if (error) { console.error('Error fetching vote summary:', error); return null; }
  return (data as MenuItemVoteSummary | null) ?? null;
}

export async function fetchMenuItemVoteSummaries(itemIds: string[]): Promise<Record<string, MenuItemVoteSummary>> {
  if (!itemIds.length) return {};
  const { data, error } = await supabase
    .from('menu_item_vote_summary')
    .select('*')
    .in('menu_item_id', itemIds);
  if (error) { console.error('Error fetching vote summaries:', error); return {}; }
  const map: Record<string, MenuItemVoteSummary> = {};
  for (const row of (data ?? []) as MenuItemVoteSummary[]) map[row.menu_item_id] = row;
  return map;
}

export async function searchMenuItems(accountId: string, query: string): Promise<MenuItemRecord[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const { data, error } = await supabase.rpc('search_menu_items', {
    p_account_id: accountId,
    p_query: q,
  });
  if (error) { console.error('Error searching menu items:', error); return []; }
  return (data ?? []) as MenuItemRecord[];
}

export async function createMenuItemSide(signer: VenueSigner, input: {
  menu_item_id: string;
  name: string;
  description?: string | null;
  price_delta?: number;
  is_default?: boolean;
  sort_order?: number;
}): Promise<MenuItemSide | null> {
  const { menu_item_id, ...fields } = input;
  const saved = await venueWriteOrAlert<MenuItemSide>(signer, 'row_create', { kind: 'side', parent_id: menu_item_id, fields });
  return saved?.data ?? null;
}

/** False when it was not saved (the person has already been told). */
export async function updateMenuItemSide(
  signer: VenueSigner,
  sideId: string,
  updates: Partial<Pick<MenuItemSide, 'name' | 'description' | 'price_delta' | 'is_default' | 'sort_order'>>,
): Promise<boolean> {
  return !!(await venueWriteOrAlert(signer, 'row_update', { kind: 'side', id: sideId, fields: updates }));
}

export async function deleteMenuItemSide(signer: VenueSigner, sideId: string): Promise<boolean> {
  return !!(await venueWriteOrAlert(signer, 'row_delete', { kind: 'side', id: sideId }));
}

export async function createMenuItemVariant(signer: VenueSigner, input: {
  menu_item_id: string;
  name: string;
  price: number;
  is_default?: boolean;
  sort_order?: number;
}): Promise<MenuItemVariant | null> {
  const { menu_item_id, ...fields } = input;
  const saved = await venueWriteOrAlert<MenuItemVariant>(signer, 'row_create', { kind: 'variant', parent_id: menu_item_id, fields });
  return saved?.data ?? null;
}

/** False when it was not saved (the person has already been told). */
export async function updateMenuItemVariant(
  signer: VenueSigner,
  variantId: string,
  updates: Partial<Pick<MenuItemVariant, 'name' | 'price' | 'is_default' | 'sort_order'>>,
): Promise<boolean> {
  return !!(await venueWriteOrAlert(signer, 'row_update', { kind: 'variant', id: variantId, fields: updates }));
}

export async function deleteMenuItemVariant(signer: VenueSigner, variantId: string): Promise<boolean> {
  return !!(await venueWriteOrAlert(signer, 'row_delete', { kind: 'variant', id: variantId }));
}
