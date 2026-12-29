/**
 * Crash reports must not name an account (OSP-20, section 7).
 *
 * Request URLs, breadcrumbs and error texts often carry a wallet address or a
 * transaction hash, and either one leads to the member's account on the chain.
 * Everything from 20 bytes of hex upwards is cut; short values such as contract
 * error selectors stay, because they are needed to read a crash.
 */
const LONG_HEX = /0x[0-9a-fA-F]{40,}/g;
const MAX_DEPTH = 10;

export function scrubText(text: string): string {
  return text.replace(LONG_HEX, '[hex]');
}

export function scrubAddresses<T>(value: T, depth = 0): T {
  if (typeof value === 'string') return scrubText(value) as T;
  if (!value || typeof value !== 'object') return value;
  // Too deep or circular: drop it rather than let something through unseen.
  if (depth >= MAX_DEPTH) return '[cut]' as T;
  if (Array.isArray(value)) return value.map((v) => scrubAddresses(v, depth + 1)) as T;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [scrubText(k), scrubAddresses(v, depth + 1)]),
  ) as T;
}

/** The parts of a Sentry event that hold app data. The rest is the SDK's own. */
const EVENT_FIELDS = ['message', 'logentry', 'exception', 'breadcrumbs', 'extra', 'contexts', 'tags', 'request', 'transaction', 'fingerprint'] as const;

export function scrubEvent<E extends object>(event: E): E {
  const out = { ...event } as Record<string, unknown>;
  for (const field of EVENT_FIELDS) if (field in out) out[field] = scrubAddresses(out[field]);
  return out as E;
}
