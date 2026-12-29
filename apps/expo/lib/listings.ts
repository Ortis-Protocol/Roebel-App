// Claiming an automatically created restaurant or business entry and running its public profile (OSP-19).
// Server: apps/web/src/app/api/listings/claim. Everything here is signed; the server decides who may do what.
import { postSigned, LISTING_SCOPE, type ApiResult, type ListingAction, type SigningAccount } from './signed-request';
import type { OpeningHours } from './types';

export type VenueTable = 'restaurants' | 'businesses';
export type VenueRef = { table: VenueTable; id: string };
export type ClaimMethod = 'email' | 'website' | 'in_person';

export type ClaimInfo = {
  state: 'open' | 'claimed' | 'mine';
  account_id: string | null;
  /** Masked. Null = no clear address on the website. */
  email: string | null;
  website: string | null;
  /** The signed-in person is an attester and may confirm a claim on site. */
  can_confirm: boolean;
};
export type ClaimStarted = { method: ClaimMethod; email?: string; code?: string; url?: string; expires_at: string };

export type ListingProfile = {
  name: string;
  about: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  opening_hours: OpeningHours | null;
};
export type PublicField = 'about' | 'address' | 'phone' | 'website' | 'opening_hours' | 'images';
export type OwnedListing = {
  listing_url: string;
  venue_table: VenueTable;
  profile: ListingProfile;
  has_images: boolean;
  /** Exactly what is on the public record; null = nothing. */
  public_profile: Record<string, unknown> | null;
  public_confirmed_at: string | null;
  confirmation: 'none' | 'claimed' | 'withdrawn';
};

export const PUBLIC_FIELD_LABELS: Record<PublicField, string> = {
  about: 'Beschreibung',
  address: 'Adresse und Position',
  phone: 'Telefon',
  website: 'Website',
  opening_hours: 'Öffnungszeiten',
  images: 'Logo und Titelbild',
};

function call<T>(account: SigningAccount, action: ListingAction, payload: Record<string, unknown>): Promise<ApiResult<T>> {
  return postSigned<T>('/api/listings/claim', account, action, payload, LISTING_SCOPE);
}
const venue = (v: VenueRef) => ({ venue_table: v.table, venue_id: v.id });

export const claimInfo = (a: SigningAccount, v: VenueRef) => call<ClaimInfo>(a, 'claim_info', venue(v));
export const claimStart = (a: SigningAccount, v: VenueRef, method: ClaimMethod) => call<ClaimStarted>(a, 'claim_start', { ...venue(v), method });
export const claimCheck = (a: SigningAccount, v: VenueRef) => call<{ account_id: string }>(a, 'claim_check', venue(v));
export const claimConfirm = (a: SigningAccount, v: VenueRef, code: string) => call<{ confirmed: boolean }>(a, 'claim_confirm', { ...venue(v), code });
export const claimDispute = (a: SigningAccount, v: VenueRef) => call<{ reported: boolean }>(a, 'claim_dispute', venue(v));

export const getOwnedListing = (a: SigningAccount, accountId: string) => call<OwnedListing>(a, 'profile_get', { account_id: accountId });
/** publish: null leaves the public record alone, a list publishes the name and these fields, false takes it back. */
export const saveOwnedListing = (a: SigningAccount, accountId: string, profile: ListingProfile, publish: PublicField[] | false | null) =>
  call<OwnedListing>(a, 'profile_save', { account_id: accountId, profile, publish });
export const releaseListing = (a: SigningAccount, accountId: string, remove: boolean) =>
  call<{ released: boolean }>(a, 'claim_release', { account_id: accountId, remove });

/** Fields the entry has a value for: only these can be ticked. */
export function availableFields(p: ListingProfile, hasImages: boolean): PublicField[] {
  const out: PublicField[] = [];
  if (p.about?.trim()) out.push('about');
  if (p.address?.trim()) out.push('address');
  if (p.phone?.trim()) out.push('phone');
  if (p.website?.trim()) out.push('website');
  if (p.opening_hours && Object.values(p.opening_hours).some((d) => d && !d.closed)) out.push('opening_hours');
  if (hasImages) out.push('images');
  return out;
}

/** The fields that are public now, read back from the published snapshot. */
export function publishedFields(snapshot: Record<string, unknown> | null): PublicField[] {
  if (!snapshot) return [];
  const has = (k: string) => snapshot[k] != null;
  return (Object.keys(PUBLIC_FIELD_LABELS) as PublicField[]).filter((f) => (f === 'images' ? has('picture') || has('banner') : has(f)));
}

/** mailto for owners who want no entry at all; needs no claim. */
export function removalMailto(name: string, sourceUrl: string | null | undefined): string {
  const body = `Bitte entfernt den Eintrag „${name}“ aus der Ortis-App.${sourceUrl ? `\n\nQuelle: ${sourceUrl}` : ''}`;
  return `mailto:support@roebel.app?subject=${encodeURIComponent(`Eintrag entfernen: ${name}`)}&body=${encodeURIComponent(body)}`;
}
