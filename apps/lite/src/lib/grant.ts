import { buildEvent, getConversationKey, nip44Decrypt, nip44Encrypt, verifyEvent, type NostrEvent } from "@ortis-protocol/nostr";
import type { RelayAnswer } from "./relay";

/**
 * Asking a member for a key of our own (OSP-16 section 7). This is the APP side
 * of Nostr remote signing (NIP-46): we show a link, the member's client answers
 * over a relay, we ask it to sign one grant for our key, and it does so only
 * after the member said yes.
 *
 * No network code here: the relay is passed in, so the whole exchange can be
 * tested against the signer the Ortis app ships.
 */

export const KIND_GRANT = 32120;
const KIND_REMOTE_SIGNING = 24133;
/** Posts and replies (1) and reactions (7). */
export const REQUESTED_KINDS = [1, 7];
/** OSP-16 section 8 asks for an end date no more than 90 days ahead. */
export const GRANT_SECONDS = 90 * 24 * 3600;

export interface HandshakeRelay {
  publish: (event: NostrEvent) => Promise<RelayAnswer>;
  subscribe: (filter: Record<string, unknown>, onEvent: (event: NostrEvent) => void) => () => void;
}

export type GrantOutcome =
  | { status: "granted"; member: string; grant: NostrEvent }
  | { status: "declined" }
  | { status: "refused"; reason: string }
  | { status: "invalid"; reason: string }
  | { status: "timeout" }
  | { status: "cancelled" }
  | { status: "relay-error"; message: string };

export interface GrantRequest {
  appSecretKey: Uint8Array;
  appKey: string;
  /** The random value from the link; the member's client echoes it back. */
  secret: string;
  name: string;
  url: string;
  relay: HandshakeRelay;
  /** Called when the member's client has answered and the approval screen is open. */
  onMemberSeen?: (member: string) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
  now?: () => number;
}

export function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The link the member scans, pastes or taps. */
export function connectUri(appKey: string, relayUrl: string, secret: string, name: string, url: string): string {
  const q = [
    ["relay", relayUrl],
    ["secret", secret],
    ["perms", `sign_event:${KIND_GRANT}`],
    ["name", name],
    ["url", url],
  ].map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
  return `nostrconnect://${appKey}?${q.join("&")}`;
}

/** What we ask the member to sign. The member's client sets the date and the signature. */
export function grantTemplate(appKey: string, name: string, url: string, now: number) {
  return {
    kind: KIND_GRANT,
    content: "",
    tags: [
      ["d", appKey],
      ["p", appKey],
      ...REQUESTED_KINDS.map((k) => ["k", String(k)]),
      // A minute of slack, so a post written right after approval is not "before the grant" on a slow clock.
      ["from", String(now - 60)],
      ["until", String(now + GRANT_SECONDS)],
      ["name", name],
      ["r", url],
    ],
  };
}

const tag = (ev: NostrEvent, name: string) => ev.tags.find((t) => t[0] === name)?.[1];

/** Is this the grant we asked for, signed by the member we talked to? Null when it is. */
export function grantProblem(grant: NostrEvent, member: string, appKey: string, now: number): string | null {
  if (!verifyEvent(grant)) return "bad-signature";
  if (grant.kind !== KIND_GRANT) return "wrong-kind";
  if (grant.pubkey !== member) return "wrong-member";
  if (tag(grant, "d") !== appKey || tag(grant, "p") !== appKey) return "other-key";
  const kinds = grant.tags.filter((t) => t[0] === "k").map((t) => Number(t[1]));
  if (!REQUESTED_KINDS.every((k) => kinds.includes(k))) return "kinds-missing";
  const until = Number(tag(grant, "until"));
  const ended = tag(grant, "ended");
  if (!Number.isFinite(until) || until <= now) return "already-over";
  if (ended !== undefined && Number(ended) <= now) return "already-over";
  return null;
}

export function requestGrant(req: GrantRequest): Promise<GrantOutcome> {
  const now = req.now ?? (() => Math.floor(Date.now() / 1000));
  const { appSecretKey, appKey, relay } = req;

  return new Promise<GrantOutcome>((resolve) => {
    let member: string | null = null;
    let requestId: string | null = null;
    const seen = new Set<string>();
    let settled = false;

    const finish = (outcome: GrantOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stop();
      req.signal?.removeEventListener("abort", onAbort);
      resolve(outcome);
    };
    const onAbort = () => finish({ status: "cancelled" });
    const timer = setTimeout(() => finish({ status: "timeout" }), req.timeoutMs ?? 5 * 60_000);
    req.signal?.addEventListener("abort", onAbort);

    const onEvent = async (event: NostrEvent) => {
      if (settled || seen.has(event.id)) return;
      seen.add(event.id);
      // The relay's filter is a hint: check the event is real and addressed to our key.
      if (event.kind !== KIND_REMOTE_SIGNING || !verifyEvent(event)) return;
      if (!event.tags.some((t) => t[0] === "p" && t[1] === appKey)) return;
      if (member && event.pubkey !== member) return;

      let payload: { id?: unknown; result?: unknown; error?: unknown };
      try {
        payload = JSON.parse(nip44Decrypt(event.content, getConversationKey(appSecretKey, event.pubkey)));
      } catch {
        return;
      }

      if (!member) {
        // Only someone who saw our link knows the secret.
        if (payload.result !== req.secret) return;
        member = event.pubkey;
        req.onMemberSeen?.(member);
        requestId = randomHex(8);
        const body = JSON.stringify({
          id: requestId,
          method: "sign_event",
          params: [JSON.stringify(grantTemplate(appKey, req.name, req.url, now()))],
        });
        const sealed = nip44Encrypt(body, getConversationKey(appSecretKey, member));
        const sent = await relay
          .publish(buildEvent(appSecretKey, KIND_REMOTE_SIGNING, sealed, { createdAt: now(), tags: [["p", member]] }))
          .catch((error: Error) => ({ ok: false, message: error.message }));
        if (!sent.ok) finish({ status: "relay-error", message: sent.message });
        return;
      }

      if (payload.id !== requestId) return;
      if (typeof payload.error === "string") {
        if (payload.error === "declined") return finish({ status: "declined" });
        return finish({ status: "refused", reason: payload.error });
      }
      let grant: NostrEvent;
      try {
        grant = JSON.parse(String(payload.result)) as NostrEvent;
      } catch {
        return finish({ status: "invalid", reason: "unreadable" });
      }
      const problem = grantProblem(grant, member, appKey, now());
      finish(problem ? { status: "invalid", reason: problem } : { status: "granted", member, grant });
    };

    const stop = relay.subscribe({ kinds: [KIND_REMOTE_SIGNING], "#p": [appKey], since: now() - 30 }, (event) => void onEvent(event));
  });
}
