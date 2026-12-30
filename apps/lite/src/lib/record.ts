import { RecordClient, type EventFilters, type RecordEvent } from "@ortis-protocol/record-client";
import { resolveDelegated } from "./delegation";
import { getNodeUrl } from "./node";
import { getPlace, inPlace } from "./place";
import { idMatches, signatureMatches } from "./verify";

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

/** Everything the node has, whatever place it belongs to. */
const allPlaces = new VerifiedRecordClient(getNodeUrl(), browserFetch);
const place = getPlace();

/** What pages read from: verified, and only for the place the person chose. */
class PlaceClient extends VerifiedRecordClient {
  override async events(filters: EventFilters): Promise<RecordEvent[]> {
    return (await super.events(filters)).filter((ev) => inPlace(ev, place));
  }
}
export const client = new PlaceClient(getNodeUrl(), browserFetch);

/** The index caps a page at 200; walk backwards with `until` to get a whole dataset. */
export async function fetchAll(filters: EventFilters, maxPages = 6): Promise<RecordEvent[]> {
  const seen = new Map<string, RecordEvent>();
  let until = filters.until;
  for (let page = 0; page < maxPages; page += 1) {
    // Unfiltered: a page made shorter by the place filter would look like the last one.
    const batch = await allPlaces.events({ ...filters, limit: 200, until });
    for (const ev of batch) seen.set(ev.id, ev);
    if (batch.length < 200) break;
    const oldest = Math.min(...batch.map((ev) => ev.created_at));
    // Same second can hold more events than one page shows; step back by one.
    until = oldest - 1;
  }
  return [...seen.values()].filter((ev) => inPlace(ev, place));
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
