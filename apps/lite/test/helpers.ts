import { buildEvent, getPublicKeyHex, type NostrEvent } from "@ortis-protocol/nostr";
import type { RecordEvent } from "@ortis-protocol/record-client";

export function newKey(): { secret: Uint8Array; pub: string } {
  const secret = new Uint8Array(32);
  crypto.getRandomValues(secret);
  return { secret, pub: getPublicKeyHex(secret) };
}

/** An event the way the index serves it. */
export const served = (ev: NostrEvent) => ({ ...ev, node_id: "test", source: "test" }) as RecordEvent;

export const event = (secret: Uint8Array, kind: number, createdAt: number, tags: string[][] = [], content = "x") =>
  served(buildEvent(secret, kind, content, { createdAt, tags }));

export function grant(
  member: Uint8Array,
  appKey: string,
  o: { from: number; until: number; createdAt: number; kinds?: number[]; ended?: number },
): RecordEvent {
  const tags = [
    ["d", appKey],
    ["p", appKey],
    ...(o.kinds ?? [1, 7]).map((k) => ["k", String(k)]),
    ["from", String(o.from)],
    ["until", String(o.until)],
    ["name", "Ortis Lite"],
  ];
  if (o.ended !== undefined) tags.push(["ended", String(o.ended)]);
  return event(member, 32120, o.createdAt, tags, "");
}
