// The verified mark of a claimed entry (OSP-19 section 7). All four checks must hold at the time of
// reading; anything missing or unreachable means "no mark", never an error on screen.
import { verifyEvent, type NostrEvent } from '@ortis-protocol/nostr';

const INDEX_URL = 'https://index.roebel.app';
const KIND_PROFILE = 0;
const KIND_CONFIRMATION = 32140;

const tagOf = (e: NostrEvent, name: string) => e.tags.find((t) => t[0] === name);

export type VerificationInput = {
  listingUrl: string;
  /** OSP-14 id of the organisation the entry is linked to. */
  orgId: string;
  townPubkey: string;
  confirmations: NostrEvent[];
  profiles: NostrEvent[];
  isKeyAuthorized: (pubkey: string) => Promise<boolean>;
};

/** Newest wins; on a tie the lower id (NIP-01). */
function newest(events: NostrEvent[]): NostrEvent | null {
  return events.reduce<NostrEvent | null>(
    (best, e) => (!best || e.created_at > best.created_at || (e.created_at === best.created_at && e.id < best.id) ? e : best),
    null,
  );
}

export async function isListingVerified(i: VerificationInput): Promise<boolean> {
  // 4. The node confirms this organisation for this listing.
  const confirmation = newest(
    i.confirmations.filter((e) => e.kind === KIND_CONFIRMATION && e.pubkey === i.townPubkey && tagOf(e, 'd')?.[1] === i.listingUrl && verifyEvent(e)),
  );
  if (!confirmation || tagOf(confirmation, 'status')?.[1] !== 'claimed' || tagOf(confirmation, 'netizen_org')?.[1] !== i.orgId) return false;

  // 1. Signature, and the profile names this organisation.
  const candidates = i.profiles.filter((e) => e.kind === KIND_PROFILE && tagOf(e, 'netizen_org')?.[1] === i.orgId && verifyEvent(e));
  // 2. The key is authorised by the organisation's Safe now.
  const authorized: NostrEvent[] = [];
  for (const key of new Set(candidates.map((e) => e.pubkey))) {
    if (await i.isKeyAuthorized(key)) authorized.push(...candidates.filter((e) => e.pubkey === key));
  }
  // 3. The current profile names the listing.
  const profile = newest(authorized);
  return !!profile?.tags.some((t) => t[0] === 'r' && t[1] === i.listingUrl && t[2] === 'listing');
}

async function fetchIndex(query: string): Promise<NostrEvent[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${INDEX_URL}/events?${query}`, { signal: controller.signal });
    if (!res.ok) return [];
    const json = (await res.json()) as { events?: NostrEvent[] };
    return Array.isArray(json.events) ? json.events : [];
  } finally {
    clearTimeout(timer);
  }
}

export async function checkListingVerified(listingUrl: string, accountId: string): Promise<boolean> {
  try {
    const [{ getTownPubkey }, { orgIdFromUuid }, { isOrgKeyAuthorized, readOrgNodeNostrKey }] = await Promise.all([
      import('./nostr/vorhaben-events'), import('./org-safe/ops'), import('./org-safe/chain'),
    ]);
    const [townPubkey, orgKey] = await Promise.all([getTownPubkey(), readOrgNodeNostrKey(accountId)]);
    if (!townPubkey || !orgKey) return false;
    const [confirmations, profiles] = await Promise.all([
      fetchIndex(`kinds=${KIND_CONFIRMATION}&authors=${townPubkey}&d=${encodeURIComponent(listingUrl)}&limit=5`),
      fetchIndex(`kinds=${KIND_PROFILE}&authors=${orgKey}&limit=5`),
    ]);
    const orgId = orgIdFromUuid(accountId);
    return await isListingVerified({ listingUrl, orgId, townPubkey, confirmations, profiles, isKeyAuthorized: (k) => isOrgKeyAuthorized(orgId, k) });
  } catch {
    return false;
  }
}
