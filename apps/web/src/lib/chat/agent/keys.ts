// An agent's own key for publishing in the person's name (OSP-16).
//
//   prepare   the server makes a key for this person and this agent and says what the grant may contain
//   confirm   the person's phone has signed the grant; it is checked here before the key is used
//   end       the secret is destroyed. From then on this agent publishes nothing for the person until
//             they allow it again, which makes a new key
//
// An agent that never had a key works as before: the person approves each post and it is their own.
// Every post is still approved one by one; the key only says who wrote it down and lets the person
// end that in one place. A grant can also be ended under "Verbundene Apps" on the phone, without this
// server being asked, so the public record is checked before each use.
import { buildDelegatedEvent, getPublicKeyHex, parseAppKeyGrant } from "@ortis-protocol/nostr";
import type { NostrEvent } from "@ortis-protocol/nostr";
import { randomBytes } from "node:crypto";
import { ToolInputError } from "../harness/errors";
import { dataKey, masterKey, openTextWith, sealTextWith } from "../sealed";
import * as store from "../store";
import { agentBot, findProfile } from "./profile";

/** Posts in the feed. Feed comments are the same kind on the record. */
export const GRANT_KINDS = [1];
export const GRANT_DAYS = 90;
const GRANT_URL = "https://ortis.app";
const MAX_GRANT_SECONDS = 366 * 24 * 3600;
const CLOCK_SLACK = 600;
/** How long a fresh grant may be missing in the index before "missing" means "removed". */
const INDEX_LAG_MS = 15 * 60_000;
const INDEX_URL = process.env.NOSTR_INDEX_URL ?? "https://index.roebel.app";
const FLAG_KEY = "agent_keys_enabled";

export class AgentKeyError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export type AgentKeyState = "none" | "active" | "expired" | "ended";

export interface AgentKeyView {
  available: boolean;
  state: AgentKeyState;
  appKey: string | null;
  /** Unix seconds. */
  until: number | null;
}

/** Everything the phone needs to build the grant. */
export interface GrantRequest { appKey: string; name: string; url: string; kinds: number[]; from: number; until: number }

export interface KeyRow {
  id: string; wallet: string; bot_id: string; pubkey: string; secret_sealed: string | null; name: string;
  status: "pending" | "active" | "ended"; granted_from: string | null; granted_until: string | null; granted_at: string | null;
}

const unix = (iso: string) => Math.floor(Date.parse(iso) / 1000);

function check<T>(res: { data: unknown; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`[chat/agent/keys] ${what}: ${res.error.message}`);
  return res.data as T;
}

// ---- pure rules ---------------------------------------------------------------------------

/** "Mecky (KI)": readers must see that a machine wrote it, whatever the person called their agent. */
export function grantName(agentName: string): string {
  const clean = agentName.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim();
  return `${[...(clean || "Assistent")].slice(0, 30).join("").trim()} (KI)`;
}

/** What the public record says about a grant. */
export type Recorded = "running" | "ended" | "missing" | "unknown";

export function recordedState(events: NostrEvent[], member: string, appKey: string): Recorded {
  const own = events.filter((e) => e.pubkey === member && e.tags.some((t) => t[0] === "d" && t[1] === appKey));
  if (!own.length) return "missing";
  const newest = own.reduce((a, b) => (b.created_at > a.created_at ? b : a));
  const parsed = parseAppKeyGrant(newest);
  return parsed.valid && parsed.grant.ended === undefined ? "running" : "ended";
}

export function effectiveState(row: Pick<KeyRow, "status" | "granted_until" | "granted_at"> | null, recorded: Recorded, now: number): AgentKeyState {
  if (!row || row.status === "pending") return "none";
  if (row.status === "ended" || recorded === "ended") return "ended";
  if (row.granted_until && Date.parse(row.granted_until) <= now) return "expired";
  if (recorded === "missing" && now - Date.parse(row.granted_at ?? "") > INDEX_LAG_MS) return "ended";
  return "active";
}

/** Null when the grant is exactly what was asked for, otherwise why not. */
export function grantProblem(event: unknown, want: { member: string; appKey: string }, now: number): string | null {
  const e = event as NostrEvent | null;
  const strings = e && [e.id, e.pubkey, e.sig, e.content].every((v) => typeof v === "string");
  if (!strings || typeof e.created_at !== "number" || typeof e.kind !== "number") return "shape";
  if (!Array.isArray(e.tags) || !e.tags.every((t) => Array.isArray(t) && t.every((v) => typeof v === "string"))) return "shape";
  const parsed = parseAppKeyGrant(e);
  if (!parsed.valid) return parsed.reason;
  const g = parsed.grant;
  if (g.member !== want.member) return "other-member";
  if (g.appKey !== want.appKey) return "other-key";
  if (g.kinds.join() !== GRANT_KINDS.join()) return "kinds";
  if (g.ended !== undefined || g.until <= now) return "over";
  if (g.until > now + MAX_GRANT_SECONDS) return "too-long";
  if (g.from > now + CLOCK_SLACK || e.created_at > now + CLOCK_SLACK) return "not-yet";
  return null;
}

/** The event for an approved post: signed by the agent, in the person's name, marked as machine-written. */
export function signAgentPost(secret: Uint8Array, member: string, post: { content: string; media: string[]; placeAgs: string }, now: number): NostrEvent {
  const content = post.media.length ? `${post.content}\n\n${post.media.join("\n")}` : post.content;
  return buildDelegatedEvent(secret, member, 1, content, {
    createdAt: now,
    tags: [["netizen_agent", "personal", "roebel"], ["L", "de.ags"], ["l", post.placeAgs, "de.ags"]],
  });
}

// ---- reads --------------------------------------------------------------------------------

/** Whether "In deinem Namen veröffentlichen" is offered to this person. */
export async function agentKeysEnabled(wallet: string): Promise<boolean> {
  if (!masterKey()) return false;
  const { data } = await store.db().from("app_settings").select("value").eq("key", FLAG_KEY).maybeSingle();
  const value = typeof data?.value === "string" ? data.value.trim().toLowerCase() : "";
  return value === "true" || value.split(",").some((w) => w.trim() === wallet);
}

/** The key that counts: a running or prepared one, else the last one that ended. */
async function currentRow(wallet: string, botId: string): Promise<KeyRow | null> {
  const rows = check<KeyRow[]>(
    await store.db().from("agent_keys").select("*").eq("wallet", wallet).eq("bot_id", botId).order("created_at", { ascending: false }).limit(20), "read");
  const live = rows.find((r) => r.status !== "ended") ?? null;
  // Prepared but never allowed must not hide that the person ended the last one.
  if (live?.status === "active") return live;
  return rows.find((r) => r.status === "ended") ?? live;
}

async function liveRow(wallet: string, botId: string): Promise<KeyRow | null> {
  return check<KeyRow | null>(
    await store.db().from("agent_keys").select("*").eq("wallet", wallet).eq("bot_id", botId).neq("status", "ended").maybeSingle(), "read live");
}

async function memberKey(wallet: string): Promise<string | null> {
  const row = check<{ pubkey_hex: string } | null>(
    await store.db().from("nostr_identities").select("pubkey_hex").eq("wallet_address", wallet).is("revoked_at", null).maybeSingle(), "identity");
  return row?.pubkey_hex?.toLowerCase() ?? null;
}

/** An unreachable index is "unknown", never "ended": the relay checks the grant once more anyway. */
async function readRecord(member: string, appKey: string): Promise<Recorded> {
  try {
    const query = new URLSearchParams({ kinds: "32120", authors: member, d: appKey, limit: "10" });
    const res = await fetch(`${INDEX_URL}/events?${query}`, { signal: AbortSignal.timeout(4000), cache: "no-store" });
    if (!res.ok) return "unknown";
    const body = (await res.json()) as { events?: NostrEvent[]; source?: string };
    if (!Array.isArray(body.events)) return "unknown";
    return recordedState(body.events, member, appKey);
  } catch {
    return "unknown";
  }
}

async function resolveState(row: KeyRow | null, member: string | null): Promise<AgentKeyState> {
  const recorded = row?.status === "active" && member ? await readRecord(member, row.pubkey) : "unknown";
  if (row?.status === "active" && recorded === "ended") await retire(row.wallet, row.bot_id);
  return effectiveState(row, recorded, Date.now());
}

export async function getAgentKey(wallet: string, botId: string): Promise<AgentKeyView> {
  const [available, row, member] = await Promise.all([agentKeysEnabled(wallet), currentRow(wallet, botId), memberKey(wallet)]);
  const state = await resolveState(row, member);
  const known = row && state !== "none";
  return { available, state, appKey: known ? row.pubkey : null, until: known && row.granted_until ? unix(row.granted_until) : null };
}

// ---- changes ------------------------------------------------------------------------------

/** Ends the live key: the secret is gone, a key that was never allowed disappears completely. */
async function retire(wallet: string, botId: string): Promise<void> {
  const d = store.db();
  check(await d.from("agent_keys").delete().eq("wallet", wallet).eq("bot_id", botId).eq("status", "pending"), "drop pending");
  check(await d.from("agent_keys").update({ status: "ended", secret_sealed: null, ended_at: new Date().toISOString() })
    .eq("wallet", wallet).eq("bot_id", botId).eq("status", "active"), "end");
}

async function ownBot(wallet: string, botId: string): Promise<store.BotRow> {
  const bot = store.isUuid(botId) ? await store.getBotRow(botId) : null;
  if (!bot || !(bot.is_preset || bot.owner_wallet === wallet)) throw new AgentKeyError(404, "not_found", "Diesen Agenten gibt es nicht mehr.");
  return bot;
}

export async function prepareAgentKey(wallet: string, botId: string): Promise<GrantRequest> {
  const bot = await ownBot(wallet, botId);
  if (!(await agentKeysEnabled(wallet))) throw new AgentKeyError(409, "not_available", "Diese Einstellung ist für dein Konto noch nicht verfügbar.");
  const key = await dataKey(wallet, true);
  if (!key) throw new AgentKeyError(409, "not_available", "Diese Einstellung ist für dein Konto noch nicht verfügbar.");

  // A running or expired permission is renewed on the same key. A removed one can never come back
  // (OSP-16 section 4), so an ended key is always replaced.
  let row = await liveRow(wallet, botId);
  if (row?.status === "active" && (await resolveState(row, await memberKey(wallet))) === "ended") {
    await retire(wallet, botId);
    row = null;
  }
  const profile = await findProfile(wallet);
  const isMain = profile ? (await agentBot(profile)).id === bot.id : false;
  const name = grantName((isMain && profile?.name) || bot.name);
  if (!row) {
    const secret = new Uint8Array(randomBytes(32));
    const ins = await store.db().from("agent_keys").insert({
      wallet, bot_id: botId, pubkey: getPublicKeyHex(secret), secret_sealed: sealTextWith(key, wallet, Buffer.from(secret).toString("hex")), name,
    });
    // 23505: a second tap was faster; its key is as good.
    if (ins.error && ins.error.code !== "23505") throw new Error(`[chat/agent/keys] create: ${ins.error.message}`);
    row = await liveRow(wallet, botId);
    if (!row) throw new Error("[chat/agent/keys] key was not stored");
  }
  const now = Math.floor(Date.now() / 1000);
  // Keeping the first start date keeps everything the agent wrote before the renewal valid.
  return { appKey: row.pubkey, name, url: GRANT_URL, kinds: GRANT_KINDS, from: row.granted_from ? unix(row.granted_from) : now - 60, until: now + GRANT_DAYS * 24 * 3600 };
}

export async function confirmAgentKey(wallet: string, botId: string, event: unknown): Promise<AgentKeyView> {
  await ownBot(wallet, botId);
  const [row, member] = await Promise.all([liveRow(wallet, botId), memberKey(wallet)]);
  if (!row) throw new AgentKeyError(409, "no_key", "Die Anfrage ist abgelaufen. Bitte versuche es noch einmal.");
  if (!member) throw new AgentKeyError(409, "no_identity", "Dein Konto hat noch keine öffentliche Identität. Bitte richte sie zuerst ein.");
  const problem = grantProblem(event, { member, appKey: row.pubkey }, Math.floor(Date.now() / 1000));
  if (problem === "other-member") throw new AgentKeyError(409, "other_key", "Auf diesem Gerät liegt der Schlüssel eines anderen Kontos. Es wurde nichts erlaubt.");
  if (problem) throw new AgentKeyError(400, "bad_grant", "Die Erlaubnis war nicht gültig. Bitte versuche es noch einmal.");
  const parsed = parseAppKeyGrant(event as NostrEvent);
  if (!parsed.valid) throw new AgentKeyError(400, "bad_grant", "Die Erlaubnis war nicht gültig. Bitte versuche es noch einmal.");
  const iso = (s: number) => new Date(s * 1000).toISOString();
  check(await store.db().from("agent_keys").update({
    status: "active", name: parsed.grant.name ?? row.name, granted_at: new Date().toISOString(),
    granted_from: iso(parsed.grant.from), granted_until: iso(parsed.grant.until),
  }).eq("id", row.id).neq("status", "ended"), "confirm");
  return getAgentKey(wallet, botId);
}

export async function endAgentKey(wallet: string, botId: string): Promise<AgentKeyView> {
  await ownBot(wallet, botId);
  await retire(wallet, botId);
  return getAgentKey(wallet, botId);
}

// ---- use ----------------------------------------------------------------------------------

export interface AgentSigner {
  name: string;
  sign(post: { content: string; media: string[]; placeAgs: string }): NostrEvent;
}

/**
 * How this agent publishes for the person: with its own key, or null = as the person's own post, as
 * before there were agent keys. Throws when the person has ended the agent's permission.
 */
export async function agentSigner(wallet: string, botId: string): Promise<AgentSigner | null> {
  if (!store.isUuid(botId)) return null;
  const row = await currentRow(wallet, botId);
  if (!row || row.status === "pending") return null;
  const member = await memberKey(wallet);
  const state = await resolveState(row, member);
  if (state === "ended") {
    throw new ToolInputError(
      "Der Mensch hat dir die Erlaubnis entzogen, in seinem Namen zu veröffentlichen. Biete ihm den Text zum Selbst-Posten an. " +
      "Wieder erlauben kann er es in Ortis auf deiner Agenten-Seite unter „In deinem Namen veröffentlichen“.",
    );
  }
  if (state !== "active" || !member || !row.secret_sealed || !(await agentKeysEnabled(wallet))) return null;
  const key = await dataKey(wallet, false);
  if (!key) return null;
  const secret = new Uint8Array(Buffer.from(openTextWith(key, row.secret_sealed), "hex"));
  return { name: row.name, sign: (post) => signAgentPost(secret, member, post, Math.floor(Date.now() / 1000)) };
}
