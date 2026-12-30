// "In deinem Namen veröffentlichen": an agent gets a key of its own (OSP-16). The server makes and
// keeps that key; only this phone can sign the permission for it, and the person's own key never
// leaves the phone. Pure logic, wired in agent-key-runtime.ts.
import { buildAppKeyGrantEvent, type NostrEvent } from '@ortis-protocol/nostr';

export type AgentKeyState = 'none' | 'active' | 'expired' | 'ended';

export interface AgentKey {
  available: boolean;
  state: AgentKeyState;
  appKey: string | null;
  /** Unix seconds. */
  until: number | null;
}

/** What the server asks this phone to sign. */
export interface GrantRequest {
  appKey: string;
  name: string;
  url: string;
  kinds: number[];
  from: number;
  until: number;
}

export type AgentKeyRequest = { action: 'grant'; event: NostrEvent } | { action: 'end' };

/** What the screen promises: feed posts and comments (kind 1), for 90 days. */
export const AGENT_KINDS = [1];
export const AGENT_GRANT_DAYS = 90;

export class AgentKeyError extends Error {}

export interface AllowDeps {
  prepare: () => Promise<GrantRequest>;
  confirm: (event: NostrEvent) => Promise<AgentKey>;
  end: () => Promise<AgentKey>;
  publish: (event: NostrEvent) => Promise<{ ok: boolean; message: string }>;
  /** Keys this account can sign with, best first. */
  secretKeys: () => Promise<Uint8Array[]>;
  /** Gives the account its public identity. Returns a German message when that did not work. */
  register: (secretKey: Uint8Array) => Promise<string | null>;
  now: () => number;
}

const codeOf = (err: unknown) => (err as { code?: unknown } | null)?.code;

/** The server names the key, but never more rights or a longer time than the person was shown. */
export function matchesPromise(ask: GrantRequest, now: number): boolean {
  return (
    ask.kinds.join() === AGENT_KINDS.join() &&
    ask.until > now &&
    ask.until <= now + (AGENT_GRANT_DAYS + 1) * 86_400
  );
}

/** Call only after the person tapped "Erlauben" on a screen that says what, for whom and until when. */
export async function allowAgent(deps: AllowDeps): Promise<AgentKey> {
  const ask = await deps.prepare();
  if (!matchesPromise(ask, deps.now())) throw new AgentKeyError('Die Anfrage war nicht gültig. Es wurde nichts erlaubt.');
  const keys = await deps.secretKeys();
  const sign = (secret: Uint8Array) => buildAppKeyGrantEvent(secret, ask, { createdAt: deps.now() });

  let done: { key: AgentKey; event: NostrEvent } | null = null;
  let lastError: unknown = new AgentKeyError('Auf diesem Gerät fehlt der Schlüssel deines Kontos. Es wurde nichts erlaubt.');
  let registered = false;
  for (const secret of keys) {
    const event = sign(secret);
    try {
      done = { key: await deps.confirm(event), event };
    } catch (err) {
      lastError = err;
      if (codeOf(err) === 'no_identity' && !registered) {
        registered = true;
        const problem = await deps.register(secret);
        if (problem) throw new AgentKeyError(problem);
        done = { key: await deps.confirm(event), event };
      } else if (codeOf(err) !== 'other_key') throw err;
    }
    if (done) break;
  }
  if (!done) throw lastError;

  // Without the public permission nothing the agent signs is valid, so undo rather than pretend.
  const sent = await deps.publish(done.event).catch(() => ({ ok: false, message: '' }));
  if (!sent.ok) {
    await deps.end().catch(() => {});
    throw new AgentKeyError(
      registered
        ? 'Deine öffentliche Identität wird gerade eingerichtet. Bitte versuche es in ein paar Minuten noch einmal.'
        : 'Die Erlaubnis konnte nicht gespeichert werden. Bitte versuche es später noch einmal.',
    );
  }
  return done.key;
}
