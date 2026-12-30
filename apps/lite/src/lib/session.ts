import { buildDelegatedEvent, connectLink, getPublicKeyHex, randomHex, type NostrEvent, type RequestResult } from "@ortis-protocol/nostr";
import { manifest } from "./data";
import { grantStatus, type GrantStatus } from "./grantStatus";
import { outbox } from "./outbox";
import { client } from "./record";
import { askForGrant, usableGrant } from "./grant";
import { publishEvent, subscribe, type RelayAnswer } from "./relay";

/**
 * The key this installation writes with, and the member's permission for it.
 *
 * The key is ours, not the member's: it can sign posts, replies and reactions
 * until the grant ends, and nothing else. It lives in this browser's storage,
 * so anything that can run script on this origin could use it. That is the
 * reason the grant is narrow and short, and the reason this app loads no
 * third-party script.
 */

const KEY_STORE = "ortis-lite:appkey";
const GRANT_STORE = "ortis-lite:grant";
/** Set when the account was opened here with 12 words, not connected through the Ortis app. */
const OWN_STORE = "ortis-lite:own";
/** Signed events the town's relay has not taken yet: it has to list a new member first. */
const PENDING_STORE = "ortis-lite:pending";

export const APP_NAME = "Ortis Lite";
export const APP_URL = import.meta.env.VITE_APP_URL ?? "https://ortis-lite.vercel.app";
/**
 * Where the one-time approval exchange happens. The town's relay refuses our key
 * until a grant exists, so this has to be a relay anyone may write to. It sees
 * sealed messages and who talks to whom, once. Nothing is posted there afterwards.
 */
export const HANDSHAKE_RELAY = import.meta.env.VITE_HANDSHAKE_RELAY ?? "wss://relay.primal.net";

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string) => new Uint8Array((hex.match(/.{2}/g) ?? []).map((h) => parseInt(h, 16)));
const nowSeconds = () => Math.floor(Date.now() / 1000);

export type Connection = {
  member: string;
  appKey: string;
  until: number;
  grant: NostrEvent;
  /** Present for an account opened here with 12 words. `name` until the index has the profile. */
  own?: { name: string | null };
};

let current: Connection | null = read();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

function read(): Connection | null {
  try {
    const secret = localStorage.getItem(KEY_STORE);
    const raw = localStorage.getItem(GRANT_STORE);
    if (!secret || !raw) return null;
    const grant = JSON.parse(raw) as NostrEvent;
    const appKey = getPublicKeyHex(fromHex(secret));
    // Stored data is checked like data from the network: a grant for another key or a past date is no grant.
    const usable = usableGrant(grant, appKey, nowSeconds());
    if ("problem" in usable) return null;
    const own = JSON.parse(localStorage.getItem(OWN_STORE) ?? "null") as { name?: unknown } | null;
    return {
      member: usable.member, appKey, until: usable.until, grant,
      ...(own ? { own: { name: typeof own.name === "string" ? own.name : null } } : {}),
    };
  } catch {
    return null;
  }
}

export const connectionStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  get: () => current,
};

/** Why the last connection ended without the person ending it here. Shown once on "Konto". */
let endedBy: "stopped" | "removed" | null = null;
export const endedReason = () => endedBy;

let status: GrantStatus | null = null;
let checkedAt = 0;
export const grantStatusStore = { subscribe: connectionStore.subscribe, get: () => status };

/** Ask the record whether the permission still stands, and let go of the key when it does not. */
export async function refreshStatus(force = false): Promise<void> {
  const conn = current;
  if (!conn || (!force && Date.now() - checkedAt < 30_000)) return;
  checkedAt = Date.now();
  let next: GrantStatus;
  try {
    next = await grantStatus((f) => client.events(f), conn.member, conn.appKey, conn.grant.created_at, nowSeconds());
  } catch {
    return; // An unreachable node says nothing about the permission.
  }
  if (current?.appKey !== conn.appKey) return;
  if (next === "stopped" || next === "removed") {
    disconnect();
    endedBy = next;
  } else {
    status = next;
  }
  emit();
}

/** Forget the key on this device. The grant itself is ended in the Ortis app. */
export function disconnect(): void {
  endedBy = null;
  status = null;
  outbox.clear();
  localStorage.removeItem(KEY_STORE);
  localStorage.removeItem(GRANT_STORE);
  localStorage.removeItem(OWN_STORE);
  localStorage.removeItem(PENDING_STORE);
  current = null;
  emit();
}

export type Pairing = { uri: string; done: Promise<RequestResult>; cancel: () => void };

/** Start asking for a grant. A fresh key every time, so an abandoned attempt leaves nothing usable behind. */
export function startPairing(onMemberSeen: () => void): Pairing {
  const secretKey = new Uint8Array(32);
  crypto.getRandomValues(secretKey);
  const appKey = getPublicKeyHex(secretKey);
  const secret = randomHex(16);
  const signal = { cancelled: false };
  const done = askForGrant({
    appSecretKey: secretKey,
    secret,
    name: APP_NAME,
    url: APP_URL,
    relay: {
      publish: (event) => publishEvent(HANDSHAKE_RELAY, event),
      subscribe: (filter, onEvent) => subscribe(HANDSHAKE_RELAY, filter, onEvent),
    },
    onMember: onMemberSeen,
    signal,
  }).then((outcome) => {
    if (outcome.status === "granted") {
      localStorage.setItem(KEY_STORE, toHex(secretKey));
      localStorage.setItem(GRANT_STORE, JSON.stringify(outcome.event));
      localStorage.removeItem(OWN_STORE);
      localStorage.removeItem(PENDING_STORE);
      current = read();
      endedBy = null;
      status = "pending";
      emit();
    }
    return outcome;
  });
  return {
    uri: connectLink({ appKey, relay: HANDSHAKE_RELAY, secret, name: APP_NAME, url: APP_URL }),
    done,
    cancel: () => {
      signal.cancelled = true;
    },
  };
}

/** Begin writing for an account opened here. `events` go to the relay as soon as it lists the member. */
export function startOwn(appSecret: Uint8Array, grant: NostrEvent, name: string | null, events: NostrEvent[]): void {
  localStorage.setItem(KEY_STORE, toHex(appSecret));
  localStorage.setItem(GRANT_STORE, JSON.stringify(grant));
  localStorage.setItem(OWN_STORE, JSON.stringify({ name }));
  localStorage.setItem(PENDING_STORE, JSON.stringify(events));
  current = read();
  endedBy = null;
  status = "pending";
  emit();
  void deliverPending();
}

const pendingEvents = (): NostrEvent[] => {
  try {
    return JSON.parse(localStorage.getItem(PENDING_STORE) ?? "[]") as NostrEvent[];
  } catch {
    return [];
  }
};

let delivering = false;
/** Hand over what the relay has not taken yet, and keep trying while this page is open. */
export async function deliverPending(): Promise<void> {
  if (delivering) return;
  delivering = true;
  try {
    while (current?.own && pendingEvents().length) {
      const relay = await townRelay().catch(() => null);
      for (const event of relay ? pendingEvents() : []) {
        const answer = await publishEvent(relay!, event);
        if (!answer.ok) break;
        // Read again: the person may have signed out while we waited.
        const rest = pendingEvents().filter((e) => e.id !== event.id);
        if (rest.length) localStorage.setItem(PENDING_STORE, JSON.stringify(rest));
        else localStorage.removeItem(PENDING_STORE);
      }
      if (pendingEvents().length) await new Promise((done) => setTimeout(done, 15_000));
    }
  } finally {
    delivering = false;
  }
}

export async function townRelay(): Promise<string | null> {
  const m = (await manifest()) as { services?: { chat?: { nostr?: { relay?: string } } } };
  const url = m.services?.chat?.nostr?.relay;
  return url && /^wss:\/\//.test(url) ? url : null;
}

export type Published = RelayAnswer & { event?: NostrEvent };

/** Sign with the app key, name the member we speak for, and hand it to the town's relay. */
export async function publishAs(kind: number, content: string, tags: string[][] = []): Promise<Published> {
  const conn = read();
  const secret = localStorage.getItem(KEY_STORE);
  if (!conn || !secret) {
    if (current) {
      current = null;
      emit();
    }
    return { ok: false, message: "not-connected" };
  }
  const relay = await townRelay().catch(() => null);
  if (!relay) return { ok: false, message: "no-relay" };
  const event = buildDelegatedEvent(fromHex(secret), conn.member, kind, content, { tags });
  const answer = await publishEvent(relay, event);
  return { ...answer, event };
}

/** A sentence a person can act on, for each way publishing can fail. */
export function publishError(message: string): string {
  if (message === "not-connected") return "Die Verbindung ist abgelaufen. Verbinde Ortis Lite erneut.";
  if (message === "no-relay") return "Dieser Knoten nennt kein Relay, an das geschrieben werden kann.";
  if (message === "timeout" || message === "unreachable" || message === "closed") return "Das Relay der Stadt antwortet nicht. Versuche es gleich noch einmal.";
  if (/permission has ended/i.test(message)) return "Die Erlaubnis wurde beendet. Verbinde Ortis Lite erneut.";
  if (/members may publish/i.test(message)) {
    // The node reads new grants every few minutes; until then it does not know our key.
    const age = current ? nowSeconds() - current.grant.created_at : Infinity;
    return age < 15 * 60
      ? "Deine Erlaubnis ist noch nicht beim Knoten angekommen. Das dauert bis zu sechs Minuten. Dein Text bleibt hier stehen."
      : "Der Knoten kennt diese Erlaubnis nicht. Vielleicht wurde sie entfernt. Verbinde Ortis Lite erneut.";
  }
  if (/event time/i.test(message)) return "Die Uhr dieses Geräts geht falsch. Stelle sie und versuche es erneut.";
  if (/rate/i.test(message)) return "Zu viele Beiträge in kurzer Zeit. Warte einen Moment.";
  return "Das Relay hat den Beitrag abgelehnt.";
}
