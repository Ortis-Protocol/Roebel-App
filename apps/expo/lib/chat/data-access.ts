// "Datenzugriff": the person's control over the server's access to their encrypted AI chats,
// memory and wiki. The data key exists twice: once for the server and once for the person, encrypted
// to a Nostr key only their device has. Withdrawing deletes the server's; giving access back means
// opening the person's copy here and handing the key over. Pure logic, wired in data-access-runtime.ts.
import { getConversationKey, getPublicKeyHex, nip44Decrypt } from '@ortis-protocol/nostr';

export interface OwnCopy {
  /** The Nostr key the copy is encrypted to. */
  pubkey: string;
  /** "<one-time pubkey>:<NIP-44 payload>" */
  wrap: string;
}

export interface DataAccess {
  available: boolean;
  state: 'active' | 'withdrawn';
  withdrawnAt: string | null;
  ownCopy: OwnCopy | null;
}

export type DataAccessRequest =
  | { action: 'own_copy'; pubkey: string }
  | { action: 'withdraw'; key: string }
  | { action: 'restore'; key: string };

export class DataAccessError extends Error {}

export interface DataAccessDeps {
  fetch: () => Promise<DataAccess>;
  post: (body: DataAccessRequest) => Promise<DataAccess>;
  /**
   * Secret keys this account can use, best first. The first one must be recoverable on a new phone,
   * because a new copy is encrypted to it.
   */
  secretKeys: () => Promise<Uint8Array[]>;
}

/** The data key (base64) out of the person's copy, or null when none of the keys opens it. */
export function openOwnCopy(copy: OwnCopy | null, secretKeys: Uint8Array[]): string | null {
  if (!copy) return null;
  const cut = copy.wrap.indexOf(':');
  if (cut !== 64) return null;
  for (const secret of secretKeys) {
    if (getPublicKeyHex(secret) !== copy.pubkey) continue;
    try {
      const key = nip44Decrypt(copy.wrap.slice(cut + 1), getConversationKey(secret, copy.wrap.slice(0, cut)));
      if (/^[A-Za-z0-9+/]{43}=$/.test(key)) return key;
    } catch {
      // Damaged copy: the caller makes a new one or says so.
    }
  }
  return null;
}

/** Makes sure the person can open their copy, then has the server delete its own. */
export async function withdrawAccess(deps: DataAccessDeps): Promise<DataAccess> {
  let access = await deps.fetch();
  if (access.state === 'withdrawn') return access;
  const secrets = await deps.secretKeys();
  let key = openOwnCopy(access.ownCopy, secrets);
  if (!key && secrets.length) {
    access = await deps.post({ action: 'own_copy', pubkey: getPublicKeyHex(secrets[0]) });
    key = openOwnCopy(access.ownCopy, secrets);
  }
  if (!key) throw new DataAccessError('Dein Gerät konnte deinen Schlüssel nicht öffnen. Es wurde nichts geändert.');
  return deps.post({ action: 'withdraw', key });
}

export async function restoreAccess(deps: DataAccessDeps): Promise<DataAccess> {
  const access = await deps.fetch();
  if (access.state === 'active') return access;
  const key = openOwnCopy(access.ownCopy, await deps.secretKeys());
  if (!key) {
    throw new DataAccessError(
      'Der Schlüssel auf diesem Gerät passt nicht zu deinen Chats. Öffne die App auf dem Gerät, auf dem du den Zugriff entzogen hast.',
    );
  }
  return deps.post({ action: 'restore', key });
}
