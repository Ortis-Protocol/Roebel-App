import {
  grantEnd,
  parseAppKeyGrant,
  requestGrant,
  type AppKeyGrant,
  type NostrEvent,
  type RelayPort,
  type RequestOptions,
  type RequestResult,
} from "@ortis-protocol/nostr";
import type { RelayAnswer } from "./relay";

/**
 * Asking a member for a key of our own (OSP-16 section 7). The exchange itself is
 * the library's; this file says what we ask for, how we listen, and which answers
 * are good enough for us.
 */

/** Posts and replies (1) and reactions (7). */
export const REQUESTED_KINDS = [1, 7];
/** OSP-16 section 8 asks for an end date no more than 90 days ahead. */
export const GRANT_SECONDS = 90 * 24 * 3600;

export interface HandshakeRelay {
  publish: (event: NostrEvent) => Promise<RelayAnswer>;
  subscribe: (filter: Record<string, unknown>, onEvent: (event: NostrEvent) => void) => () => void;
}

/**
 * The library asks the relay again and again. Remote-signing messages are of an
 * ephemeral kind, which a relay need not store, so an answer sent between two
 * questions could be lost. We keep one subscription open and answer from it.
 */
function listening(relay: HandshakeRelay): RelayPort & { stop: () => void } {
  const heard: NostrEvent[] = [];
  let stop: (() => void) | undefined;
  return {
    publish: relay.publish,
    query: async ([filter]) => {
      stop ??= relay.subscribe(filter as Record<string, unknown>, (event) => void heard.push(event));
      return [...heard];
    },
    stop: () => stop?.(),
  };
}

/** Does this grant let `appKey` write everything we need, now? The library checks its form and signature. */
export function usableGrant(event: NostrEvent, appKey: string, now: number): AppKeyGrant | { problem: string } {
  const parsed = parseAppKeyGrant(event);
  if (!parsed.valid) return { problem: parsed.reason };
  const { grant } = parsed;
  if (grant.appKey !== appKey) return { problem: "other-key" };
  if (!REQUESTED_KINDS.every((k) => grant.kinds.includes(k))) return { problem: "kinds-missing" };
  if (grantEnd(grant) <= now) return { problem: "already-over" };
  return grant;
}

export type GrantRequest = Omit<RequestOptions, "relay" | "wish"> & { relay: HandshakeRelay; name: string; url: string };

export async function askForGrant({ relay, name, url, ...rest }: GrantRequest): Promise<RequestResult> {
  const port = listening(relay);
  try {
    const result = await requestGrant({
      pollMs: 250, // reads our own list, not the relay
      ...rest,
      relay: port,
      wish: { kinds: REQUESTED_KINDS, seconds: GRANT_SECONDS, name, url },
    });
    if (rest.signal?.cancelled) return { status: "cancelled" };
    if (result.status !== "granted") return result;
    const now = rest.now?.() ?? Math.floor(Date.now() / 1000);
    const usable = usableGrant(result.event, result.grant.appKey, now);
    return "problem" in usable ? { status: "bad-answer", reason: usable.problem } : result;
  } finally {
    port.stop();
  }
}
