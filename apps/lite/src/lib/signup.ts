import { buildAppKeyGrantEvent, buildProfileEvent, buildVanishEvent, getPublicKeyHex } from "@ortis-protocol/nostr";
import { manifest } from "./data";
import { GRANT_SECONDS, REQUESTED_KINDS } from "./grant";
import { publishEvent } from "./relay";
import { APP_NAME, APP_URL, disconnect, startOwn, townRelay } from "./session";
import type { WordsAccount } from "./words";

/**
 * Signing up with an account made in this browser (OSP-4 section 3.2).
 *
 * The member's own key is used once: it registers with the node and signs the same
 * 90-day permission the Ortis app would give us. Only the key for that permission
 * stays in the browser. Whoever gets at this browser's storage can post until the
 * permission ends, but cannot take the account.
 */

/** Where this node takes sign-ups, or null when it does not. Never on a different host than the node says. */
export async function signupUrl(): Promise<string | null> {
  const m = (await manifest()) as { services?: { signup?: { url?: string } } };
  const url = m.services?.signup?.url;
  return typeof url === "string" && url.startsWith("https://") ? url : null;
}

export type SignupResult = { ok: true; status: "registered" | "exists" } | { ok: false; error: string };

async function post(url: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  return { status: res.status, body: ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown> };
}

/** `name` creates an account, without it only an existing one is opened. */
export async function enter(account: WordsAccount, options: { name?: string; create: boolean }): Promise<SignupResult> {
  try {
    const url = await signupUrl();
    if (!url) return { ok: false, error: "no-signup" };
    const answer = await post(url, { ...(await account.registration()), existing_only: !options.create });
    const status = answer.body.status;
    if (answer.status !== 200 || (status !== "registered" && status !== "exists")) {
      return { ok: false, error: typeof answer.body.error === "string" ? answer.body.error : "failed" };
    }
    const appSecret = crypto.getRandomValues(new Uint8Array(32));
    // A minute of tolerance: the relay's clock decides whether the permission has begun.
    const from = Math.floor(Date.now() / 1000) - 60;
    const grant = buildAppKeyGrantEvent(account.secretKey, {
      appKey: getPublicKeyHex(appSecret), kinds: REQUESTED_KINDS, from, until: from + GRANT_SECONDS, name: APP_NAME, url: APP_URL,
    });
    // An existing account has a profile already; writing one here would replace it.
    const profile = options.name && status === "registered" ? [buildProfileEvent(account.secretKey, { name: options.name })] : [];
    startOwn(appSecret, grant, options.name ?? null, [grant, ...profile]);
    return { ok: true, status };
  } catch {
    return { ok: false, error: "unreachable" };
  }
}

export function signupError(error: string): string {
  switch (error) {
    case "no-signup": return "Dieser Knoten nimmt keine neuen Konten an.";
    case "account-has-another-key": return "Dieses Konto schreibt schon mit einem anderen Schlüssel. Verbinde Ortis Lite stattdessen mit der Ortis App.";
    case "revoked": return "Dieses Konto wurde auf diesem Knoten gesperrt.";
    case "connection-limit": return "Über deinen Internetanschluss wurden heute schon mehrere Konten erstellt. Versuche es morgen noch einmal.";
    case "node-limit": return "Heute wurden schon sehr viele Konten erstellt. Versuche es morgen noch einmal.";
    case "too-many-requests": return "Zu viele Versuche. Warte eine Stunde und versuche es noch einmal.";
    case "stale": return "Die Uhr dieses Geräts geht falsch. Stelle sie und versuche es erneut.";
    case "unreachable": case "try-again": return "Der Knoten antwortet gerade nicht. Versuche es gleich noch einmal.";
    default: return "Das hat nicht geklappt. Versuche es noch einmal.";
  }
}

/** Delete the account on this node: everything it wrote, then the entry that lists it as a member. */
export async function deleteAccount(account: WordsAccount): Promise<string | null> {
  try {
    const [url, relay] = [await signupUrl(), await townRelay()];
    if (!url || !relay) return "Dieser Knoten nimmt gerade keine Löschung an.";
    const event = buildVanishEvent(account.secretKey, [relay]);
    const answer = await publishEvent(relay, event);
    // Not on the member list means the node holds nothing this key could have written.
    if (!answer.ok && !/members may publish/i.test(answer.message)) return "Das Relay der Stadt hat die Löschung nicht angenommen. Versuche es gleich noch einmal.";
    const { status } = await post(`${url}/forget`, { vanish_event: event });
    if (status === 403) return "Deine Beiträge werden gelöscht. Dein Eintrag bleibt, weil dieses Konto gesperrt wurde.";
    if (status !== 200) return "Deine Beiträge werden gelöscht, dein Eintrag als Mitglied aber noch nicht. Versuche es gleich noch einmal.";
    disconnect();
    return null;
  } catch {
    return signupError("unreachable");
  }
}
