import type { EventFilters, RecordEvent } from "@ortis-protocol/record-client";

/**
 * Is the member's permission still there? Both ways to end one leave a trace the
 * member signed (OSP-16 section 4): "stop" is a new version of the grant with an
 * `ended` tag, "remove" is a deletion request for its address. So a node can hide
 * the end of a grant from us, but it cannot make one up.
 */
export type GrantStatus = "active" | "pending" | "stopped" | "removed" | "unknown";

/** Relay sync runs every five minutes, the relay rereads its list every minute. */
export const PICKUP_SECONDS = 6 * 60;

type Query = (filters: EventFilters) => Promise<RecordEvent[]>;

export async function grantStatus(query: Query, member: string, appKey: string, grantedAt: number, now: number): Promise<GrantStatus> {
  const address = `32120:${member}:${appKey}`;
  const [grants, deletions] = await Promise.all([
    query({ kinds: [32120], authors: [member], d: [appKey], limit: 10 }),
    query({ kinds: [5], authors: [member], a: [address], limit: 10 }),
  ]);
  // Filters are a hint to the node, so check what came back. A removal is final.
  if (deletions.some((ev) => ev.kind === 5 && ev.pubkey === member && ev.tags.some((t) => t[0] === "a" && t[1] === address))) return "removed";
  const newest = grants
    .filter((ev) => ev.kind === 32120 && ev.pubkey === member && ev.tags.some((t) => t[0] === "d" && t[1] === appKey))
    .sort((a, b) => b.created_at - a.created_at)[0];
  const ended = newest?.tags.find((t) => t[0] === "ended")?.[1];
  if (ended !== undefined && Number(ended) <= now) return "stopped";
  if (now - grantedAt < PICKUP_SECONDS) return "pending";
  return newest ? "active" : "unknown";
}
