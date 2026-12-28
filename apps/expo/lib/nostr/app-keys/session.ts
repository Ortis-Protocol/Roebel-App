import {
  KIND_APP_KEY_GRANT,
  type NostrEvent,
  buildEvent,
  getConversationKey,
  nip44Decrypt,
  nip44Encrypt,
  parseAppKeyGrant,
  signEvent,
  verifyEvent,
} from '@ortis-protocol/nostr';
import type { ConnectRequest } from './connect';

/**
 * Answering an app that asks for its own key (OSP-16 §7).
 *
 * The app and this phone talk over a relay with Nostr remote signing (NIP-46):
 * the app sends sealed requests, we send sealed answers. This is the SIGNER
 * side, cut down to the one thing we agree to sign here — a grant for the very
 * key that is asking. Anything else is answered with an error.
 *
 * The member's key never leaves this function's caller, and nothing is signed
 * before `approve` resolves true.
 */

const KIND_REMOTE_SIGNING = 24133;
/** A grant may run at most this long (OSP-16 §8). */
export const MAX_GRANT_SECONDS = 366 * 24 * 3600;
/** How far ahead of now a grant may start. */
const MAX_START_AHEAD_SECONDS = 600;

export interface RelayPort {
  publish: (event: NostrEvent) => Promise<{ ok: boolean; message: string }>;
  query: (filters: Record<string, unknown>[]) => Promise<NostrEvent[]>;
}

export interface GrantProposal {
  appKey: string;
  name?: string;
  url?: string;
  kinds: number[];
  from: number;
  until: number;
}

export type SessionResult =
  | { status: 'granted'; grant: NostrEvent }
  | { status: 'declined' }
  | { status: 'timeout' }
  | { status: 'cancelled' }
  | { status: 'invalid'; reason: string }
  | { status: 'relay-error'; message: string };

export interface SessionOptions {
  request: ConnectRequest;
  identity: { secretKey: Uint8Array; publicKey: string };
  relay: RelayPort;
  /** Show the member what the app asks for. Resolve true only on an explicit yes. */
  approve: (proposal: GrantProposal) => Promise<boolean>;
  /** Set `cancelled` to stop waiting. */
  signal?: { cancelled: boolean };
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  pollMs?: number;
}

interface RpcRequest {
  id: string;
  method: string;
  params: string[];
}

function randomId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Why a requested grant is not one we would show, or null when it is fine. */
function checkRequestedGrant(
  raw: unknown,
  me: string,
  appKey: string,
  now: number,
  secretKey: Uint8Array,
): { proposal: GrantProposal; signed: NostrEvent } | { reason: string } {
  if (!raw || typeof raw !== 'object') return { reason: 'not-an-event' };
  const template = raw as { kind?: unknown; pubkey?: unknown; tags?: unknown; content?: unknown };
  if (template.kind !== KIND_APP_KEY_GRANT) return { reason: 'not-a-grant' };
  if (template.pubkey !== undefined && String(template.pubkey).toLowerCase() !== me) return { reason: 'wrong-member' };
  if (!Array.isArray(template.tags) || !template.tags.every((t) => Array.isArray(t) && t.every((v) => typeof v === 'string'))) {
    return { reason: 'bad-tags' };
  }
  // Signed here so the shared check can run on it; it leaves this function
  // only inside the result, and the caller releases it only after approval.
  // created_at is OURS: the app does not get to date the member's signature.
  const signed = signEvent(
    { pubkey: me, created_at: now, kind: KIND_APP_KEY_GRANT, tags: template.tags as string[][], content: '' },
    secretKey,
  );
  const parsed = parseAppKeyGrant(signed);
  if (!parsed.valid) return { reason: parsed.reason };
  const grant = parsed.grant;
  // The asking key and the granted key must be the same key (OSP-16 §7 step 3):
  // otherwise app A could talk the member into a grant for someone else's key.
  if (grant.appKey !== appKey) return { reason: 'other-key' };
  if (grant.ended !== undefined) return { reason: 'already-ended' };
  if (grant.from > now + MAX_START_AHEAD_SECONDS) return { reason: 'starts-later' };
  if (grant.until <= now) return { reason: 'already-over' };
  if (grant.until - now > MAX_GRANT_SECONDS) return { reason: 'too-long' };
  return {
    proposal: { appKey, kinds: grant.kinds, from: grant.from, until: grant.until, name: grant.name, url: grant.url },
    signed,
  };
}

export async function runGrantSession(options: SessionOptions): Promise<SessionResult> {
  const { request, identity, relay, approve } = options;
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const timeoutMs = options.timeoutMs ?? 90_000;
  const pollMs = options.pollMs ?? 1500;
  const me = identity.publicKey.toLowerCase();
  const appKey = request.appKey;
  if (appKey === me) return { status: 'invalid', reason: 'self-grant' };

  const sealKey = getConversationKey(identity.secretKey, appKey);
  const send = async (payload: Record<string, unknown>) =>
    relay.publish(
      buildEvent(identity.secretKey, KIND_REMOTE_SIGNING, nip44Encrypt(JSON.stringify(payload), sealKey), {
        createdAt: now(),
        tags: [['p', appKey]],
      }),
    );

  // Tell the app we are here. The secret proves the answer belongs to its link.
  const startedAt = now();
  let hello: { ok: boolean; message: string };
  try {
    hello = await send({ id: randomId(), result: request.secret });
  } catch (error) {
    return { status: 'relay-error', message: String((error as Error)?.message ?? error) };
  }
  if (!hello.ok) return { status: 'relay-error', message: hello.message };

  const seen = new Set<string>();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (options.signal?.cancelled) return { status: 'cancelled' };
    let events: NostrEvent[];
    try {
      events = await relay.query([{ kinds: [KIND_REMOTE_SIGNING], authors: [appKey], '#p': [me], since: startedAt - 30 }]);
    } catch {
      events = []; // a dropped connection is retried on the next round
    }
    events.sort((a, b) => a.created_at - b.created_at);
    for (const event of events) {
      if (seen.has(event.id)) continue;
      seen.add(event.id);
      // The relay's filter is a hint, not a guarantee: check it is really the app, really for us.
      if (event.pubkey !== appKey || !verifyEvent(event)) continue;
      if (!event.tags.some((t) => t[0] === 'p' && t[1] === me)) continue;
      let rpc: RpcRequest;
      try {
        const parsed = JSON.parse(nip44Decrypt(event.content, sealKey));
        if (typeof parsed?.id !== 'string' || typeof parsed?.method !== 'string') continue;
        rpc = { id: parsed.id, method: parsed.method, params: Array.isArray(parsed.params) ? parsed.params.map(String) : [] };
      } catch {
        continue;
      }

      if (rpc.method === 'ping') {
        await send({ id: rpc.id, result: 'pong' });
      } else if (rpc.method === 'connect') {
        await send({ id: rpc.id, result: 'ack' });
      } else if (rpc.method === 'get_public_key') {
        await send({ id: rpc.id, result: me });
      } else if (rpc.method === 'sign_event') {
        let template: unknown = null;
        try {
          template = JSON.parse(rpc.params[0] ?? '');
        } catch {
          template = null;
        }
        const checked = checkRequestedGrant(template, me, appKey, now(), identity.secretKey);
        if ('reason' in checked) {
          await send({ id: rpc.id, error: `refused: ${checked.reason}` });
          return { status: 'invalid', reason: checked.reason };
        }
        const yes = await approve(checked.proposal);
        if (options.signal?.cancelled) return { status: 'cancelled' };
        if (!yes) {
          await send({ id: rpc.id, error: 'declined' });
          return { status: 'declined' };
        }
        await send({ id: rpc.id, result: JSON.stringify(checked.signed) });
        return { status: 'granted', grant: checked.signed };
      } else {
        // Remote signing can ask for much more (sign anything, decrypt
        // messages). None of that is on offer here.
        await send({ id: rpc.id, error: 'not supported' });
      }
    }
    await sleep(pollMs);
  }
  return { status: 'timeout' };
}
