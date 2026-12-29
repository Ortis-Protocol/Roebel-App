const mockPost = jest.fn();
const mockRpc = jest.fn(async () => ({ error: null }));
jest.mock('../signed-request', () => ({ VENUE_SCOPE: 'roebel-venue-v1', postSigned: (...a: unknown[]) => mockPost(...a) }));
jest.mock('../supabase', () => ({
  supabase: { from: () => { throw new Error('no direct table access'); }, rpc: (...a: unknown[]) => (mockRpc as any)(...a) },
}));
jest.mock('@/lib/place-scope', () => ({ contentPlaceAgs: () => '13070064' }));
jest.mock('../analytics/track', () => ({ trackEvent: jest.fn() }));

import { Alert } from 'react-native';
import { createMenuItem, deleteMenuCategory, updateMenuItem } from '../supabase-menu';
import { createDeal, incrementDealViews } from '../supabase-deals';
import { createOrgListing, deleteListing } from '../supabase-marketplace';

const signer = { address: '0xABC', signMessage: async () => '0x' };
const mockAlert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
beforeEach(() => jest.clearAllMocks());

it('sends a new dish to its restaurant and leaves unset fields out', async () => {
  mockPost.mockResolvedValue({ ok: true, data: { id: 'i1' } });
  const item = await createMenuItem(signer, { restaurant_id: 'r1', category_id: 'c1', name: 'Soljanka', price: 5, is_vegan: undefined });
  expect(item).toEqual({ id: 'i1' });
  expect(mockPost).toHaveBeenCalledWith('/api/venues/manage', signer, 'row_create', {
    kind: 'item', parent_id: 'r1', fields: { category_id: 'c1', name: 'Soljanka', price: 5 },
  }, 'roebel-venue-v1');
});

it('tells the person when a menu change was not saved', async () => {
  mockPost.mockResolvedValue({ ok: false, code: 'FORBIDDEN', message: 'Dafür fehlt dir die Berechtigung.' });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(await updateMenuItem(signer, 'i1', { price: 6 })).toBe(false);
  expect(mockAlert).toHaveBeenCalledWith('Nicht gespeichert', 'Dafür fehlt dir die Berechtigung.');
  expect(await deleteMenuCategory(null, 'c1')).toBe(false);
  expect(mockPost).toHaveBeenCalledTimes(1);
});

it('a deal without a status starts as a draft, and a refusal reaches the screen', async () => {
  mockPost.mockResolvedValueOnce({ ok: true, data: { id: 'd1' } });
  await createDeal(signer, { business_id: 'b1', title: 'T', deal_type: 'discount' });
  expect(mockPost.mock.calls[0][3]).toEqual({ kind: 'deal', parent_id: 'b1', fields: { title: 'T', deal_type: 'discount', status: 'draft' } });
  mockPost.mockResolvedValueOnce({ ok: false, code: 'X', message: 'Nein' });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await expect(createDeal(signer, { business_id: 'b1', title: 'T', deal_type: 'discount' })).rejects.toThrow('Nein');
});

it('counts views through the counter function', async () => {
  await incrementDealViews('d1');
  expect(mockRpc).toHaveBeenCalledWith('increment_deal_views', { deal_id: 'd1' });
});

it('listings go through the server, and a refusal reaches the screen', async () => {
  mockPost.mockResolvedValue({ ok: true, data: { id: 'l1' } });
  await createOrgListing('org1', signer, { title: 'Honig', price: 7, neighborhood: undefined } as never);
  expect(mockPost).toHaveBeenLastCalledWith('/api/venues/manage', signer, 'listing_create',
    { account_id: 'org1', fields: { title: 'Honig', price: 7, place_ags: '13070064' } }, 'roebel-venue-v1');
  await deleteListing(signer, 'l1');
  expect(mockPost).toHaveBeenLastCalledWith('/api/venues/manage', signer, 'listing_update', { id: 'l1', fields: { status: 'deleted' } }, 'roebel-venue-v1');
  mockPost.mockResolvedValue({ ok: false, code: 'FORBIDDEN', message: 'Nein' });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await expect(deleteListing(signer, 'l1')).rejects.toThrow('Nein');
});
