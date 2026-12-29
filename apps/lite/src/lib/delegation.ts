import { delegationOf, isGrantActive, KIND, parseAppKeyGrant, type AppKeyGrant } from "@ortis-protocol/nostr";
import type { RecordEvent } from "@ortis-protocol/record-client";

/**
 * Reading delegated events (OSP-16 section 3): signed by an app key, written for
 * a member. The event names the member and the member's grant names the key; an
 * event without a matching grant is nobody's statement and is dropped.
 *
 * Ids and signatures of the events are already checked by the caller. A removed grant
 * is not served by the index, so it is simply missing here.
 */

const pair = (member: string, appKey: string) => `${member}:${appKey}`;

/** `ev` is already known to be signed by its key; the grant's own signature is checked when it is parsed. */
function covers(grant: AppKeyGrant, ev: RecordEvent): boolean {
  // An app key may always delete what it wrote (OSP-16 section 5).
  return isGrantActive(grant, ev.created_at) && (ev.kind === KIND.deletion || grant.kinds.includes(ev.kind));
}

const appNames = new Map<string, string>();
/** The app a delegated event was written with, for display next to the author. */
export const appNameOf = (eventId: string): string | null => appNames.get(eventId) ?? null;

const signers = new Map<string, string>();
/** The app key that signed a delegated event. Only that key, or the member, can delete it. */
export const signerOf = (eventId: string): string | null => signers.get(eventId) ?? null;

/** Show each valid delegated event as the member's own; drop the invalid ones. */
export async function resolveDelegated(
  events: RecordEvent[],
  loadGrants: (members: string[], appKeys: string[]) => Promise<RecordEvent[]>,
): Promise<RecordEvent[]> {
  const claims = new Map<string, string | null>();
  for (const ev of events) {
    const claim = delegationOf(ev);
    if (claim.type !== "none") claims.set(ev.id, claim.type === "delegated" ? claim.member : null);
  }
  if (claims.size === 0) return events;

  const members = [...new Set([...claims.values()].filter((m): m is string => m !== null))];
  const appKeys = [...new Set(events.filter((ev) => claims.get(ev.id)).map((ev) => ev.pubkey))];
  const newest = new Map<string, RecordEvent>();
  for (const grant of members.length ? await loadGrants(members, appKeys) : []) {
    const key = pair(grant.pubkey, grant.tags.find((t) => t[0] === "d")?.[1] ?? "");
    const known = newest.get(key);
    if (!known || grant.created_at > known.created_at) newest.set(key, grant);
  }
  // Only the newest version counts, also when it is invalid: an older one must not take its place.
  const grants = new Map<string, AppKeyGrant>();
  for (const [key, event] of newest) {
    const parsed = parseAppKeyGrant(event);
    if (parsed.valid) grants.set(key, parsed.grant);
  }

  const out: RecordEvent[] = [];
  for (const ev of events) {
    const member = claims.get(ev.id);
    if (member === undefined) {
      out.push(ev);
      continue;
    }
    const grant = member ? grants.get(pair(member, ev.pubkey)) : undefined;
    if (!member || !grant || !covers(grant, ev)) continue;
    if (grant.name) appNames.set(ev.id, grant.name.slice(0, 80));
    signers.set(ev.id, ev.pubkey);
    out.push({ ...ev, pubkey: member });
  }
  return out;
}
