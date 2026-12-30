// The signed-in person's own private data (contact data, direct messages, notifications) through
// POST /api/me. Carries the 30-day chat session, so there is no signature per request.
import { getApiBaseUrl, type SigningAccount } from '@/lib/signed-request';
import { canSignSilently } from '@/lib/passkey/api-session-runtime';
import { clearChatSession, ensureChatSession, getStoredChatSession } from '@/lib/chat/session';

const REQUEST_TIMEOUT_MS = 20_000;
/** How long a call waits for the wallet to reconnect after a cold start. */
const IDENTITY_TIMEOUT_MS = 30_000;

export class PrivateApiError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'PrivateApiError';
  }
}

export interface PrivateCallOptions {
  /** The person just opened or tapped something: a passkey account may be asked to confirm once. */
  interactive?: boolean;
  /** Background work that knows its wallet (home-screen widget): never waits for a login. */
  wallet?: string;
  /** Another session route than /api/me with the same answer format, e.g. '/api/town-council'. */
  path?: string;
}

interface Identity {
  /** Known early from the cached user, before the wallet has reconnected. */
  wallet: string | null;
  account: SigningAccount | null;
}

let identity: Identity = { wallet: null, account: null };
const waiting = new Set<() => void>();
const identityListeners = new Set<(wallet: string | null) => void>();

/** Called by UserProvider whenever the signed-in wallet or its account object changes. */
export function bindPrivateIdentity(next: { wallet?: string | null; account?: SigningAccount | null }): void {
  const account = next.account ?? null;
  const wallet = (account?.address ?? next.wallet ?? null)?.toLowerCase() ?? null;
  const changed = wallet !== identity.wallet;
  identity = { wallet, account };
  [...waiting].forEach((check) => check());
  if (changed) identityListeners.forEach((fn) => fn(wallet));
}

export function onPrivateIdentity(fn: (wallet: string | null) => void): () => void {
  identityListeners.add(fn);
  return () => void identityListeners.delete(fn);
}

export function privateWallet(): string | null {
  return identity.wallet;
}

/** A passkey account without a stored session: private lists stay empty until one interactive call. */
export async function needsPrivateSignIn(): Promise<boolean> {
  const { wallet, account } = identity;
  if (!wallet || !account || (await getStoredChatSession(wallet))) return false;
  return !(await canSignSilently(account));
}

function waitFor<T>(read: () => T | null): Promise<T> {
  const now = read();
  if (now) return Promise.resolve(now);
  return new Promise((resolve, reject) => {
    const check = () => {
      const value = read();
      if (!value) return;
      clearTimeout(timer);
      waiting.delete(check);
      resolve(value);
    };
    const timer = setTimeout(() => {
      waiting.delete(check);
      reject(new PrivateApiError('not_signed_in', 'Bitte melde dich zuerst an.'));
    }, IDENTITY_TIMEOUT_MS);
    waiting.add(check);
  });
}

async function tokenFor(wallet: string, opts: PrivateCallOptions, force: boolean): Promise<string> {
  if (!force) {
    const stored = await getStoredChatSession(wallet);
    if (stored) return stored.token;
  }
  const read = () => (identity.account && identity.wallet === wallet ? identity.account : null);
  const account = opts.wallet ? read() : await waitFor(read);
  if (!account) throw new PrivateApiError('not_signed_in', 'Bitte melde dich zuerst an.');
  return ensureChatSession(account, { force, background: !opts.interactive });
}

async function post(path: string, token: string, body: string): Promise<{ status: number; json: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${getApiBaseUrl()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body,
      signal: controller.signal,
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  } catch {
    throw new PrivateApiError('network', 'Keine Verbindung. Bitte prüfe dein Internet.');
  } finally {
    clearTimeout(timer);
  }
}

/** Runs one action of /api/me (or `opts.path`); throws when it did not succeed. */
export async function callPrivate<T = null>(
  action: string,
  payload: Record<string, unknown> = {},
  opts: PrivateCallOptions = {},
): Promise<T> {
  const wallet = opts.wallet?.toLowerCase() ?? (await waitFor(() => identity.wallet));
  const path = opts.path ?? '/api/me';
  const body = JSON.stringify({ ...payload, action });
  let res = await post(path, await tokenFor(wallet, opts, false), body);
  if (res.status === 401) {
    await clearChatSession(wallet);
    res = await post(path, await tokenFor(wallet, opts, true), body);
  }
  if (!res.json?.ok) {
    throw new PrivateApiError(res.json?.code ?? `http_${res.status}`, res.json?.message ?? 'Da ist etwas schiefgelaufen.');
  }
  return res.json.data as T;
}
