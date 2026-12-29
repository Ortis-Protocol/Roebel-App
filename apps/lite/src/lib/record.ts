import { RecordClient, type EventFilters, type RecordEvent } from "@ortis-protocol/record-client";
import { resolveDelegated } from "./delegation";
import { idMatches, signatureMatches } from "./verify";

const STORAGE_KEY = "ortis-lite:node";
export const DEFAULT_NODE_URL = import.meta.env.VITE_NODE_INDEX_URL ?? "https://index.roebel.app";

export function getNodeUrl(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) || DEFAULT_NODE_URL;
  } catch {
    return DEFAULT_NODE_URL;
  }
}

/** Point the client at another community's node. Reloads so no cached data survives. */
export function setNodeUrl(url: string | null): void {
  if (url) localStorage.setItem(STORAGE_KEY, url.replace(/\/+$/, ""));
  else localStorage.removeItem(STORAGE_KEY);
  location.reload();
}

// --- verification bookkeeping, shown in the header and on the node page ---

type Stats = { verified: number; rejected: number };
let stats: Stats = { verified: 0, rejected: 0 };
const verdicts = new Map<string, boolean>();
const listeners = new Set<() => void>();

export const verificationStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  get: () => stats,
};

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

async function keepVerified(events: RecordEvent[]): Promise<RecordEvent[]> {
  const kept: RecordEvent[] = [];
  let fresh = 0;
  for (const ev of events) {
    // Only the signature verdict is remembered. The content is checked every time:
    // otherwise a known id and signature would vouch for any text put next to them.
    const intact = idMatches(ev);
    const key = ev.id + ev.sig;
    let ok = intact ? verdicts.get(key) : false;
    if (ok === undefined || !intact) {
      ok = intact && signatureMatches(ev);
      if (intact) verdicts.set(key, ok);
      // Several requests verify at once, so count on the shared object, never on a copy.
      stats = ok ? { ...stats, verified: stats.verified + 1 } : { ...stats, rejected: stats.rejected + 1 };
      // Signature checks are CPU work; yield so a long list does not freeze the page.
      if (++fresh % 25 === 0) {
        listeners.forEach((fn) => fn());
        await tick();
      }
    }
    if (ok) kept.push(ev);
  }
  if (fresh > 0) listeners.forEach((fn) => fn());
  return kept;
}

/**
 * The record client, with one rule added: an event whose signature does not
 * check out never reaches the UI. The node is a convenience, not an authority.
 */
class VerifiedRecordClient extends RecordClient {
  override async events(filters: EventFilters): Promise<RecordEvent[]> {
    const verified = await keepVerified(await super.events(filters));
    // Events an app wrote for a member (OSP-16) come back as the member's, or not at all.
    return resolveDelegated(verified, async (authors, d) =>
      keepVerified(await super.events({ kinds: [32120], authors, d, limit: 200 })),
    );
  }
}

// The library stores the fetch function and calls it as a method of the client.
// Browsers reject a `fetch` that is not called on `window` ("Illegal invocation"),
// so hand it a wrapper. Node does not care, which is why a Node test cannot catch this.
const browserFetch: typeof fetch = (input, init) => fetch(input, init);

export const client = new VerifiedRecordClient(getNodeUrl(), browserFetch);

/** The index caps a page at 200; walk backwards with `until` to get a whole dataset. */
export async function fetchAll(filters: EventFilters, maxPages = 6): Promise<RecordEvent[]> {
  const seen = new Map<string, RecordEvent>();
  let until = filters.until;
  for (let page = 0; page < maxPages; page += 1) {
    const batch = await client.events({ ...filters, limit: 200, until });
    for (const ev of batch) seen.set(ev.id, ev);
    if (batch.length < 200) break;
    const oldest = Math.min(...batch.map((ev) => ev.created_at));
    // Same second can hold more events than one page shows; step back by one.
    until = oldest - 1;
  }
  return [...seen.values()];
}

/**
 * The library's dataset readers only ever call `client.events()`. Handing them
 * events we already fetched (and verified) lets one download feed several views.
 */
export function fromEvents(events: RecordEvent[]): RecordClient {
  return { events: async () => events } as unknown as RecordClient;
}

export async function nodeStats(): Promise<{ kind: number; count: number; newest: number }[]> {
  const res = await fetch(`${getNodeUrl()}/stats`);
  if (!res.ok) throw new Error(`stats ${res.status}`);
  const body = (await res.json()) as { sources?: { kind: number; count: number; newest: number }[] };
  return body.sources ?? [];
}
