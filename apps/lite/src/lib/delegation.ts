import type { RecordEvent } from "@ortis-protocol/record-client";

/**
 * Reading delegated events (OSP-16 section 3): signed by an app key, written for
 * a member. The event names the member and the member's grant names the key; an
 * event without a matching grant is nobody's statement and is dropped.
 *
 * Ids and signatures of both are already checked by the caller. A removed grant
 * is not served by the index, so it is simply missing here.
 */

const KIND_GRANT = 32120;
const KIND_DELETION = 5;
const HEX64 = /^[0-9a-f]{64}$/;

const one = (ev: RecordEvent, name: string) => ev.tags.find((t) => t[0] === name)?.[1];
const pair = (member: string, appKey: string) => `${member}:${appKey}`;

/** Regular kinds only, and never profile, contacts, deletion or vanish: one bad kind spoils the grant. */
const grantable = (kind: number) => Number.isInteger(kind) && kind > 0 && kind < 10000 && ![3, 5, 62].includes(kind);

function covers(grant: RecordEvent, ev: RecordEvent): boolean {
  if (grant.kind !== KIND_GRANT || one(grant, "p") !== ev.pubkey || grant.pubkey === ev.pubkey) return false;
  const kinds = grant.tags.filter((t) => t[0] === "k").map((t) => Number(t[1]));
  if (kinds.length === 0 || !kinds.every(grantable)) return false;
  if (ev.kind !== KIND_DELETION && !kinds.includes(ev.kind)) return false;
  const from = Number(one(grant, "from") ?? NaN);
  const until = Number(one(grant, "until") ?? NaN);
  const endedTag = one(grant, "ended");
  const ended = endedTag === undefined ? Infinity : Number(endedTag);
  return ev.created_at >= from && ev.created_at < until && ev.created_at < ended;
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
    const tags = ev.tags.filter((t) => t[0] === "onbehalf");
    if (tags.length === 0) continue;
    const ok = tags.length === 1 && tags[0].length === 2 && HEX64.test(tags[0][1] ?? "");
    claims.set(ev.id, ok ? tags[0][1] : null);
  }
  if (claims.size === 0) return events;

  const members = [...new Set([...claims.values()].filter((m): m is string => m !== null))];
  const appKeys = [...new Set(events.filter((ev) => claims.get(ev.id)).map((ev) => ev.pubkey))];
  const newest = new Map<string, RecordEvent>();
  for (const grant of members.length ? await loadGrants(members, appKeys) : []) {
    const key = pair(grant.pubkey, one(grant, "d") ?? "");
    const known = newest.get(key);
    if (!known || grant.created_at > known.created_at) newest.set(key, grant);
  }

  const out: RecordEvent[] = [];
  for (const ev of events) {
    const member = claims.get(ev.id);
    if (member === undefined) {
      out.push(ev);
      continue;
    }
    const grant = member ? newest.get(pair(member, ev.pubkey)) : undefined;
    if (!member || !grant || !covers(grant, ev)) continue;
    const name = one(grant, "name");
    if (name) appNames.set(ev.id, name.slice(0, 80));
    signers.set(ev.id, ev.pubkey);
    out.push({ ...ev, pubkey: member });
  }
  return out;
}
