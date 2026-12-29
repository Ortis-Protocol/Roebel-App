import { buildEvent, type NostrEvent } from '@ortis-protocol/nostr';
import { availableFields, publishedFields, removalMailto, type ListingProfile } from '../listings';
import { isListingVerified, type VerificationInput } from '../listing-verification';

jest.mock('../signed-request', () => ({ postSigned: jest.fn(), LISTING_SCOPE: 'roebel-listing-v1' }));

const LISTING = 'https://www.openstreetmap.org/node/123456';
const ORG = `0x${'ab'.repeat(32)}`;
const TOWN = new Uint8Array(32).fill(1);
const ORG_KEY = new Uint8Array(32).fill(2);

const event = (secret: Uint8Array, kind: number, tags: string[][], createdAt = 100): NostrEvent => buildEvent(secret, kind, '', { createdAt, tags });
const confirmation = (status = 'claimed', org = ORG, at = 100, key = TOWN) =>
  event(key, 32140, [['d', LISTING], ['status', status], ...(status === 'claimed' ? [['netizen_org', org, 'roebel']] : [])], at);
const profile = (listing = LISTING, at = 100) => event(ORG_KEY, 0, [['netizen_org', ORG, 'roebel'], ['r', listing, 'listing']], at);

const input = (over: Partial<VerificationInput> = {}): VerificationInput => ({
  listingUrl: LISTING, orgId: ORG, townPubkey: confirmation().pubkey,
  confirmations: [confirmation()], profiles: [profile()], isKeyAuthorized: async () => true, ...over,
});

describe('isListingVerified', () => {
  it('holds when all four checks pass', async () => {
    expect(await isListingVerified(input())).toBe(true);
  });
  it('fails without the confirmation, or when it was withdrawn or names somebody else', async () => {
    expect(await isListingVerified(input({ confirmations: [] }))).toBe(false);
    expect(await isListingVerified(input({ confirmations: [confirmation(), confirmation('withdrawn', ORG, 200)] }))).toBe(false);
    expect(await isListingVerified(input({ confirmations: [confirmation('claimed', `0x${'cd'.repeat(32)}`)] }))).toBe(false);
  });
  it('ignores a confirmation that the town did not sign', async () => {
    expect(await isListingVerified(input({ confirmations: [confirmation('claimed', ORG, 100, ORG_KEY)] }))).toBe(false);
  });
  it('fails for a key the Safe does not authorise', async () => {
    expect(await isListingVerified(input({ isKeyAuthorized: async () => false }))).toBe(false);
  });
  it('fails for a forged profile and when the newest profile names another listing', async () => {
    expect(await isListingVerified(input({ profiles: [{ ...profile(), content: 'x' }] }))).toBe(false);
    expect(await isListingVerified(input({ profiles: [profile(), profile('https://www.openstreetmap.org/node/9', 200)] }))).toBe(false);
  });
});

describe('public fields', () => {
  const p: ListingProfile = { name: 'B', about: ' ', address: 'Markt 1', phone: null, website: null, opening_hours: { monday: { open: '', close: '', closed: true } } as any };
  it('offers only fields with a value', () => {
    expect(availableFields(p, true)).toEqual(['address', 'images']);
    expect(availableFields({ ...p, opening_hours: { monday: { open: '09:00', close: '12:00', closed: false } } as any }, false)).toEqual(['address', 'opening_hours']);
  });
  it('reads the ticks back from what is public', () => {
    expect(publishedFields(null)).toEqual([]);
    expect(publishedFields({ name: 'B', category: 'restaurant', phone: '+49', banner: 'x' })).toEqual(['phone', 'images']);
  });
  it('names entry and source in the removal mail', () => {
    expect(decodeURIComponent(removalMailto('Café & Co', LISTING))).toContain(LISTING);
    expect(removalMailto('Café & Co', null)).toContain('Caf%C3%A9%20%26%20Co');
  });
});
