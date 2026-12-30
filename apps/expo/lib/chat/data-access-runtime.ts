// Wires data-access.ts to the chat API and the account's Nostr key.
import { NOSTR_KEY_DERIVATION_MESSAGE, deriveNostrIdentity } from '@ortis-protocol/nostr';
import { deriveAndStoreIdentity, loadStoredIdentity } from '@/lib/nostr/identity';
import { passkeySessionOf } from '@/lib/passkey/active';
import type { SigningAccount } from '@/lib/signed-request';
import { fetchDataAccess, postDataAccess } from './api';
import type { DataAccessDeps } from './data-access';

/**
 * The stored key belongs to the phone, not to the account: it stays when somebody else signs in.
 * So a normal account derives its key afresh (the same one on every phone) and uses the stored key
 * only as a second try. A passkey cannot derive; its key comes from the phone or the key backup.
 */
export async function secretKeys(account: SigningAccount): Promise<Uint8Array[]> {
  if (passkeySessionOf(account)) return [(await deriveAndStoreIdentity(account)).secretKey];
  const derived = deriveNostrIdentity(await account.signMessage({ message: NOSTR_KEY_DERIVATION_MESSAGE }));
  const stored = await loadStoredIdentity();
  return stored ? [derived.secretKey, stored.secretKey] : [derived.secretKey];
}

export const dataAccessDeps = (account: SigningAccount): DataAccessDeps => ({
  fetch: () => fetchDataAccess(account),
  post: (body) => postDataAccess(account, body),
  secretKeys: () => secretKeys(account),
});
