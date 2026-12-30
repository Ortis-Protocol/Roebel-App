// Sealed user data: chats, files, agent memory and the personal wiki are stored encrypted, each
// person under their own data key (AES-256-GCM, 32 random bytes).
//
// Who holds a person's data key (table user_data_keys):
//   user_wrap    the key encrypted to the person's own Nostr key (NIP-44 v2, from a one-time key).
//                Only their device can open it. This copy is theirs and is never deleted by us.
//   server_wrap  the same key encrypted with the server's master key. This is the DELEGATION that
//                lets routines, the mail agent and chat turns run while the person is away.
//                Deleting it cuts the server off; the person's copy still opens everything.
//
// What this protects: a copy of the database (leak, backup, SQL console) shows ciphertext only,
// because the master key is not in the database. What it does not protect: the running server can
// read a person's data for as long as their delegation exists. That is the chosen trade-off.
//
// Old rows stay readable: every open* function passes plain values through unchanged, and
// sealed-backfill.ts seals them once their owner's sealing is on.
//
// Still readable in the database, on purpose: who owns a row, when it was written, which bot and
// tool, statuses and schedules (the queues and daily limits filter on them), the names of chat
// files, wiki page slugs (the key pages are found by) and the list of removed wiki entries.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getConversationKey, getPublicKeyHex, nip44Encrypt } from "@ortis-protocol/nostr";
import { createAdminClient } from "../supabase/admin";

const TEXT_PREFIX = "sealed:v1:";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
// Short on purpose: it is how long another server instance may still open data after a withdrawal.
const KEY_TTL_MS = 10_000;
const FLAG_TTL_MS = 60_000;
const FLAG_KEY = "user_data_sealing";
const WALLET_RE = /^0x[0-9a-f]{40}$/;

export class SealedDataError extends Error {}

/** The person has withdrawn the server's access (data-access.ts). The message is shown in the app. */
export class AccessWithdrawnError extends SealedDataError {
  constructor() {
    super("Dein Assistent ist pausiert, weil du ihm den Zugriff auf deine Daten entzogen hast. In der Ortis-App kannst du ihn im Chat unter „Datenzugriff“ wieder erlauben.");
  }
}

let client: SupabaseClient | null = null;
const db = (): SupabaseClient => (client ??= createAdminClient());

// ---- master key ---------------------------------------------------------------------------

/**
 * USER_DATA_MASTER_KEY: base64 of exactly 32 bytes, its own secret. It is deliberately not derived
 * from another key: rotating that other key would make every person's sealed data unreadable.
 * Without it nothing is sealed. Losing it loses the data of everyone who has no copy of their own.
 */
export function masterKey(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const raw = env.USER_DATA_MASTER_KEY?.trim();
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  if (key.length !== KEY_BYTES) throw new SealedDataError("USER_DATA_MASTER_KEY muss 32 Bytes (base64) lang sein.");
  return key;
}

// ---- primitives (pure) --------------------------------------------------------------------

export function encryptBytes(key: Buffer, plain: Buffer, aad: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

export function decryptBytes(key: Buffer, blob: string, aad: string): Buffer {
  const raw = Buffer.from(blob, "base64");
  if (raw.length < IV_BYTES + TAG_BYTES) throw new SealedDataError("Versiegelte Daten sind beschädigt.");
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, IV_BYTES));
  decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  try {
    return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]);
  } catch {
    throw new SealedDataError("Versiegelte Daten konnten nicht geöffnet werden.");
  }
}

/** The data key for the person's own Nostr key: "<one-time pubkey>:<NIP-44 payload>". */
export function wrapForUser(dataKey: Buffer, userPubkeyHex: string): string {
  for (;;) {
    const secret = new Uint8Array(randomBytes(KEY_BYTES));
    let pub: string;
    try {
      pub = getPublicKeyHex(secret);
    } catch {
      continue; // not a valid scalar (practically never)
    }
    const payload = nip44Encrypt(dataKey.toString("base64"), getConversationKey(secret, userPubkeyHex));
    secret.fill(0);
    return `${pub}:${payload}`;
  }
}

export const isSealedText = (v: unknown): v is string => typeof v === "string" && v.startsWith(TEXT_PREFIX);

function splitText(v: string): { wallet: string; blob: string } {
  const rest = v.slice(TEXT_PREFIX.length);
  const cut = rest.indexOf(":");
  const wallet = rest.slice(0, cut);
  if (cut < 0 || !WALLET_RE.test(wallet)) throw new SealedDataError("Unbekanntes Format versiegelter Daten.");
  return { wallet, blob: rest.slice(cut + 1) };
}

export function sealTextWith(key: Buffer, wallet: string, text: string): string {
  return `${TEXT_PREFIX}${wallet}:${encryptBytes(key, Buffer.from(text, "utf8"), wallet)}`;
}

export function openTextWith(key: Buffer, sealed: string): string {
  const { wallet, blob } = splitText(sealed);
  return decryptBytes(key, blob, wallet).toString("utf8");
}

// ---- data keys ----------------------------------------------------------------------------

const keyCache = new Map<string, { key: Buffer; at: number }>();
/** When we last saw that a person has no key yet. */
const noKeyAt = new Map<string, number>();

function cached(wallet: string): Buffer | null {
  const hit = keyCache.get(wallet);
  if (!hit) return null;
  if (Date.now() - hit.at > KEY_TTL_MS) {
    keyCache.delete(wallet);
    return null;
  }
  return hit.key;
}

function remember(wallet: string, key: Buffer): Buffer {
  if (keyCache.size > 2000) keyCache.clear();
  keyCache.set(wallet, { key, at: Date.now() });
  return key;
}

interface KeyRow { wallet: string; server_wrap: string | null; user_wrap: string | null }

async function userPubkey(wallet: string): Promise<string | null> {
  const { data } = await db().from("nostr_identities").select("pubkey_hex").eq("wallet_address", wallet).is("revoked_at", null).maybeSingle();
  return typeof data?.pubkey_hex === "string" && /^[0-9a-f]{64}$/.test(data.pubkey_hex) ? data.pubkey_hex : null;
}

/** Gives the person their own copy of the key once they have a Nostr key. Never fatal. */
async function addUserWrap(wallet: string, key: Buffer): Promise<void> {
  try {
    const pubkey = await userPubkey(wallet);
    if (!pubkey) return;
    await db().from("user_data_keys").update({ user_wrap: wrapForUser(key, pubkey), user_pubkey: pubkey })
      .eq("wallet", wallet).is("user_wrap", null);
  } catch (err) {
    console.error("[chat/sealed] user wrap failed (non-fatal)", err instanceof Error ? err.message : err);
  }
}

async function readKeyRow(wallet: string): Promise<KeyRow | null> {
  const res = await db().from("user_data_keys").select("wallet, server_wrap, user_wrap").eq("wallet", wallet).maybeSingle();
  if (res.error) throw new SealedDataError(`user_data_keys: ${res.error.message}`);
  return res.data as KeyRow | null;
}

/**
 * The person's data key. `create` makes one on first use. Returns null when there is none (and
 * `create` is off); throws AccessWithdrawnError when the person took the server's copy away.
 */
export async function dataKey(wallet: string, create: boolean): Promise<Buffer | null> {
  const hit = cached(wallet);
  if (hit) return hit;
  if (!create && Date.now() - (noKeyAt.get(wallet) ?? 0) < KEY_TTL_MS) return null;
  let row = await readKeyRow(wallet);
  if (row && !row.server_wrap) throw new AccessWithdrawnError();
  if (!row && !create) {
    if (noKeyAt.size > 5000) noKeyAt.clear();
    noKeyAt.set(wallet, Date.now());
    return null;
  }
  const master = masterKey();
  if (!master) {
    if (!row) return null;
    throw new SealedDataError("Der Schlüssel für versiegelte Daten fehlt auf dem Server.");
  }
  if (!row) {
    const fresh = randomBytes(KEY_BYTES);
    // Two requests at once: the primary key keeps one row, the loser reads the winner's key.
    const ins = await db().from("user_data_keys")
      .upsert({ wallet, server_wrap: encryptBytes(master, fresh, wallet) }, { onConflict: "wallet", ignoreDuplicates: true });
    if (ins.error) throw new SealedDataError(`user_data_keys: ${ins.error.message}`);
    row = await readKeyRow(wallet);
    if (!row) throw new SealedDataError("Datenschlüssel konnte nicht angelegt werden.");
    if (!row.server_wrap) throw new AccessWithdrawnError();
  }
  const key = decryptBytes(master, row.server_wrap!, wallet);
  if (!row.user_wrap) await addUserWrap(wallet, key);
  noKeyAt.delete(wallet);
  return remember(wallet, key);
}

/** Drops this server instance's copy of a key; other instances drop theirs after KEY_TTL_MS. */
export function forgetKey(wallet: string): void {
  keyCache.delete(wallet);
  noKeyAt.delete(wallet);
}

/** Throws AccessWithdrawnError when the person has taken the server's access away. */
export async function assertDataAccess(wallet: string): Promise<void> {
  if (!WALLET_RE.test(wallet)) return;
  try {
    await dataKey(wallet, false);
  } catch (err) {
    // Anything else (missing master key, database hiccup) surfaces where data is opened.
    if (err instanceof AccessWithdrawnError) throw err;
  }
}

/** People whose data the server may not open. Background jobs leave them out. */
export async function withdrawnWallets(): Promise<string[]> {
  const res = await db().from("user_data_keys").select("wallet").is("server_wrap", null).limit(1000);
  if (res.error) throw new SealedDataError(`user_data_keys: ${res.error.message}`);
  return (res.data as { wallet: string }[]).map((r) => r.wallet);
}

// ---- switch -------------------------------------------------------------------------------

let flag: { value: string; at: number } | null = null;

/** app_settings.user_data_sealing: 'true' = everyone, a comma list = those wallets, else off. */
export async function sealingOn(wallet: string): Promise<boolean> {
  if (!flag || Date.now() - flag.at > FLAG_TTL_MS) {
    const { data, error } = await db().from("app_settings").select("value").eq("key", FLAG_KEY).maybeSingle();
    flag = { value: !error && typeof data?.value === "string" ? data.value.trim().toLowerCase() : "", at: Date.now() };
  }
  if (flag.value === "true") return true;
  return flag.value !== "" && flag.value.split(",").some((w) => w.trim() === wallet);
}

/** The key to write with, or null = write plain (switch off, no master key, or not a wallet). */
async function writeKey(wallet: string): Promise<Buffer | null> {
  if (!WALLET_RE.test(wallet)) return null;
  try {
    // Before the switch: a person who withdrew the server's access must never get plain rows
    // written behind their back, not even after sealing was switched off for everyone.
    const existing = await dataKey(wallet, false);
    if (!(await sealingOn(wallet))) return null;
    return existing ?? (await dataKey(wallet, true));
  } catch (err) {
    if (err instanceof AccessWithdrawnError) throw err;
    console.error("[chat/sealed] sealing unavailable, writing plain", err instanceof Error ? err.message : err);
    return null;
  }
}

async function readKey(wallet: string): Promise<Buffer> {
  const key = await dataKey(wallet, false);
  if (!key) throw new SealedDataError("Zu diesen Daten gibt es keinen Schlüssel.");
  return key;
}

// ---- text ---------------------------------------------------------------------------------

export async function sealText(wallet: string, text: string): Promise<string> {
  if (!text) return text;
  const key = await writeKey(wallet);
  return key ? sealTextWith(key, wallet, text) : text;
}

export async function openText(value: string): Promise<string>;
export async function openText(value: string | null | undefined): Promise<string | null>;
export async function openText(value: string | null | undefined): Promise<string | null> {
  if (!isSealedText(value)) return value ?? null;
  return openTextWith(await readKey(splitText(value).wallet), value);
}

// ---- json columns -------------------------------------------------------------------------
// A jsonb column keeps its shape: an array column holds [{ sealed }], an object column { sealed }.

interface SealedCell { sealed: string; kinds?: string[] }

function sealedCell(raw: unknown): SealedCell | null {
  const cell = Array.isArray(raw) ? (raw.length === 1 ? raw[0] : null) : raw;
  return cell && typeof cell === "object" && isSealedText((cell as SealedCell).sealed) ? (cell as SealedCell) : null;
}

export async function sealJson<T>(wallet: string, value: T, extra: { kinds?: string[] } = {}): Promise<T | SealedCell | SealedCell[]> {
  const empty = Array.isArray(value) ? value.length === 0 : !value || Object.keys(value as object).length === 0;
  if (empty) return value;
  const key = await writeKey(wallet);
  if (!key) return value;
  const cell: SealedCell = { sealed: sealTextWith(key, wallet, JSON.stringify(value)), ...extra };
  return Array.isArray(value) ? [cell] : cell;
}

export async function openJson<T>(raw: T): Promise<T> {
  const cell = sealedCell(raw);
  if (!cell) return raw;
  return JSON.parse(openTextWith(await readKey(splitText(cell.sealed).wallet), cell.sealed)) as T;
}

/**
 * Message parts. The kinds of the parts stay visible beside the ciphertext, because the library
 * finds generated images by kind; nothing else about a message is readable.
 */
export async function sealParts<T extends { type: string }>(wallet: string, parts: T[]): Promise<unknown> {
  return sealJson(wallet, parts, { kinds: [...new Set(parts.map((p) => p.type))] });
}

/** Opens the given field of every row in place (one key lookup per person, not per row). */
export async function openRows<R extends object>(rows: R[], jsonFields: (keyof R)[], textFields: (keyof R)[] = []): Promise<R[]> {
  for (const row of rows) {
    for (const f of jsonFields) if (sealedCell(row[f])) row[f] = (await openJson(row[f])) as R[keyof R];
    for (const f of textFields) if (isSealedText(row[f])) row[f] = (await openText(row[f] as string)) as R[keyof R];
  }
  return rows;
}

/** True for a value this module wrote sealed (text or json column). */
export const isSealedValue = (v: unknown): boolean => isSealedText(v) || sealedCell(v) !== null;

/** sealText for a column that may be null. */
export async function sealTextOrNull(wallet: string, text: string | null | undefined): Promise<string | null> {
  return text == null ? null : sealText(wallet, text);
}

/** sealJson for a column that may be null. */
export async function sealJsonOrNull(wallet: string, value: unknown): Promise<unknown> {
  return value == null ? null : sealJson(wallet, value);
}

/** Tests only. */
export function resetSealedCaches(): void {
  keyCache.clear();
  noKeyAt.clear();
  flag = null;
}
