// Wires agent-key.ts to the chat API, the node's relay and the account's Nostr key.
import { getPublicKeyHex } from '@ortis-protocol/nostr';
import { loadGrants, stopGrant } from '@/lib/nostr/app-keys/grants';
import { deriveAndStoreIdentity, loadStoredIdentity, registerIdentity } from '@/lib/nostr/identity';
import { roebelRelayPort } from '@/lib/nostr/publish';
import type { SigningAccount } from '@/lib/signed-request';
import { allowAgent, type AgentKey } from './agent-key';
import { fetchAgentKey, postAgentKey, prepareAgentKey } from './api';
import { secretKeys } from './data-access-runtime';

const now = () => Math.floor(Date.now() / 1000);

export function allowAgentPublishing(account: SigningAccount, botId: string): Promise<AgentKey> {
  return allowAgent({
    prepare: () => prepareAgentKey(account, botId),
    confirm: (event) => postAgentKey(account, botId, { action: 'grant', event }),
    end: () => postAgentKey(account, botId, { action: 'end' }),
    publish: (event) => roebelRelayPort().publish(event),
    secretKeys: () => secretKeys(account),
    register: async (secret) => {
      const identity = await deriveAndStoreIdentity(account);
      if (identity.publicKey !== getPublicKeyHex(secret)) return 'Auf diesem Gerät liegt der Schlüssel eines anderen Kontos. Es wurde nichts erlaubt.';
      const result = await registerIdentity(account, identity);
      return result.ok ? null : result.message;
    },
    now,
  });
}

/** Marks the public permission as ended. Quiet: uses only the key on this phone, never asks for a signature. */
async function stopPublicGrant(appKey: string): Promise<void> {
  try {
    const identity = await loadStoredIdentity();
    if (!identity) return;
    const relay = roebelRelayPort();
    const grant = (await loadGrants(identity.publicKey, relay, now())).find((g) => g.appKey === appKey && g.running);
    if (grant) await stopGrant(identity.secretKey, grant, relay, now());
  } catch {
    // The server has already destroyed the agent's key, so nothing can be written with it.
  }
}

/** The server destroys the agent's key first: that alone stops it for good. */
export async function endAgentPublishing(account: SigningAccount, botId: string, appKey: string | null): Promise<AgentKey> {
  const next = await postAgentKey(account, botId, { action: 'end' });
  if (appKey) await stopPublicGrant(appKey);
  return next;
}

/** Before an agent is removed. Never throws. */
export async function withdrawAgentGrant(account: SigningAccount, botId: string): Promise<void> {
  try {
    const key = await fetchAgentKey(account, botId);
    if (key.state === 'active' && key.appKey) await stopPublicGrant(key.appKey);
  } catch {
    // Removing the agent destroys its key anyway.
  }
}
