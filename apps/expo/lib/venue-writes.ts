// Writes to restaurants, menus, businesses, deals, events and marketplace listings. The public app key may only read these
// tables; the web server (apps/web /api/venues/manage) checks the signer's role and writes.
import { Alert } from 'react-native';
import { postSigned, VENUE_SCOPE, type SigningAccount, type VenueAction } from './signed-request';

export type VenueSigner = SigningAccount | null | undefined;
export type VenueRowKind = 'category' | 'item' | 'side' | 'variant' | 'deal';

/** One write; throws with a message for the person when it was refused or failed. */
export async function venueWrite<T>(signer: VenueSigner, action: VenueAction, payload: Record<string, unknown>): Promise<T> {
  if (!signer) throw new Error('Bitte melde dich an.');
  // Fields that are not set are left out, so the signed text and the sent text are the same.
  const clean = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
  const result = await postSigned<T>('/api/venues/manage', signer, action, clean, VENUE_SCOPE);
  if (!result.ok) {
    console.error('Venue write failed:', action, result.code);
    throw new Error(result.message || 'Das hat leider nicht geklappt.');
  }
  return result.data;
}

/** For screens without their own error text: says that it was not saved and returns null. */
export async function venueWriteOrAlert<T>(signer: VenueSigner, action: VenueAction, payload: Record<string, unknown>): Promise<{ data: T } | null> {
  try {
    return { data: await venueWrite<T>(signer, action, payload) };
  } catch (error) {
    Alert.alert('Nicht gespeichert', error instanceof Error ? error.message : 'Bitte versuche es erneut.');
    return null;
  }
}
