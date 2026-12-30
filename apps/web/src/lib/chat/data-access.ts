// A person's control over the server's access to their sealed data (sealed.ts).
//
//   withdraw   the app proves that it can open the person's own copy of the key, everything still
//              plain is sealed, then the server's copy is deleted. The assistant is paused: chats,
//              routines, tasks, the wiki and mail stop until access is given back.
//   restore    the app opens the person's copy on the device and hands the key back.
//
// The proof is what makes withdrawing safe: without a working copy on the person's side, deleting
// the server's would destroy their chats.
import { createHash, timingSafeEqual } from "node:crypto";
import { sealBacklog } from "./sealed-backfill";
import { dataKey, encryptBytes, forgetKey, masterKey, sealingOn, wrapForUser } from "./sealed";
import { nextRunAt, validateSchedule } from "./schedule";
import { db } from "./store";

export class DataAccessError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export interface DataAccess {
  /** Whether there is anything to control: this person's data is stored sealed. */
  available: boolean;
  state: "active" | "withdrawn";
  withdrawnAt: string | null;
  /** The key encrypted to the person's Nostr key; useless to anyone else. */
  ownCopy: { pubkey: string; wrap: string } | null;
}

interface Row {
  server_wrap: string | null; user_wrap: string | null; user_pubkey: string | null; revoked_at: string | null; key_check: string | null;
}

async function readRow(wallet: string): Promise<Row | null> {
  const res = await db().from("user_data_keys").select("server_wrap, user_wrap, user_pubkey, revoked_at, key_check").eq("wallet", wallet).maybeSingle();
  if (res.error) throw new Error(`[chat/data-access] read: ${res.error.message}`);
  return res.data as Row | null;
}

export const keyCheck = (key: Buffer): string => createHash("sha256").update("ortis-user-data-key-check:v1:").update(key).digest("hex");

/** base64 of exactly 32 bytes, or null. */
export function parseKey(v: unknown): Buffer | null {
  if (typeof v !== "string" || !/^[A-Za-z0-9+/]{43}=$/.test(v)) return null;
  const key = Buffer.from(v, "base64");
  return key.length === 32 ? key : null;
}

export async function getDataAccess(wallet: string): Promise<DataAccess> {
  const row = await readRow(wallet);
  const withdrawn = !!row && !row.server_wrap;
  return {
    available: withdrawn || (masterKey() !== null && (await sealingOn(wallet))),
    state: withdrawn ? "withdrawn" : "active",
    withdrawnAt: withdrawn ? row.revoked_at : null,
    ownCopy: row?.user_wrap && row.user_pubkey ? { pubkey: row.user_pubkey, wrap: row.user_wrap } : null,
  };
}

const unavailable = () => new DataAccessError(409, "not_available", "Diese Einstellung ist für dein Konto noch nicht verfügbar.");

/** Locks the person's copy to the key their device holds. Only possible while the server has access. */
export async function setOwnCopy(wallet: string, pubkey: string): Promise<DataAccess> {
  const before = await getDataAccess(wallet);
  if (!before.available) throw unavailable();
  if (before.state === "withdrawn") throw new DataAccessError(409, "withdrawn", "Der Zugriff ist gerade entzogen.");
  // A phone keeps its Nostr key when somebody else signs in. Never lock data to another person's key.
  const other = await db().from("nostr_identities").select("wallet_address").eq("pubkey_hex", pubkey).neq("wallet_address", wallet).limit(1);
  if (other.error) throw new Error(`[chat/data-access] identity: ${other.error.message}`);
  if ((other.data ?? []).length) throw new DataAccessError(409, "other_key", "Auf diesem Gerät liegt der Schlüssel eines anderen Kontos. Es wurde nichts geändert.");
  const key = await dataKey(wallet, true);
  if (!key) throw unavailable();
  let wrap: string;
  try {
    wrap = wrapForUser(key, pubkey);
  } catch {
    throw new DataAccessError(400, "bad_request", "Der Schlüssel deines Geräts ist ungültig.");
  }
  const res = await db().from("user_data_keys").update({ user_wrap: wrap, user_pubkey: pubkey })
    .eq("wallet", wallet).not("server_wrap", "is", null);
  if (res.error) throw new Error(`[chat/data-access] own copy: ${res.error.message}`);
  return getDataAccess(wallet);
}

export async function withdrawAccess(wallet: string, proof: Buffer): Promise<DataAccess> {
  const before = await getDataAccess(wallet);
  if (before.state === "withdrawn") return before;
  if (!before.available) throw unavailable();
  const key = await dataKey(wallet, false);
  if (!key || !before.ownCopy || !timingSafeEqual(key, proof)) {
    throw new DataAccessError(409, "no_own_copy", "Dein Gerät konnte deine Kopie des Schlüssels nicht öffnen. Es wurde nichts geändert.");
  }
  // Everything must be sealed first, otherwise "no access" would not be true. A second pass takes
  // rows that changed during the first.
  let clean = false;
  for (let i = 0; i < 3 && !clean; i++) {
    const run = await sealBacklog({ wallet, budgetMs: 15_000 });
    const open = Object.values(run.tables).reduce((n, t) => n + t.left + t.changed, 0);
    clean = run.done && open === 0;
  }
  if (!clean) throw new DataAccessError(409, "still_sealing", "Deine älteren Chats werden noch verschlüsselt. Bitte versuche es in ein paar Minuten noch einmal.");
  const res = await db().from("user_data_keys")
    .update({ server_wrap: null, revoked_at: new Date().toISOString(), key_check: keyCheck(key) })
    .eq("wallet", wallet).eq("user_wrap", before.ownCopy.wrap).select("wallet");
  if (res.error) throw new Error(`[chat/data-access] withdraw: ${res.error.message}`);
  if ((res.data ?? []).length === 0) throw new DataAccessError(409, "changed", "Dein Schlüssel wurde gerade geändert. Bitte versuche es noch einmal.");
  forgetKey(wallet);
  return getDataAccess(wallet);
}

export async function restoreAccess(wallet: string, key: Buffer): Promise<DataAccess> {
  const row = await readRow(wallet);
  if (!row || row.server_wrap) return getDataAccess(wallet);
  const expected = Buffer.from(row.key_check ?? "", "hex");
  const given = Buffer.from(keyCheck(key), "hex");
  // A wrong key would make every old chat unreadable and seal new ones under a key nobody has.
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new DataAccessError(409, "wrong_key", "Dieser Schlüssel passt nicht zu deinen Daten. Es wurde nichts geändert.");
  }
  const master = masterKey();
  if (!master) throw new DataAccessError(503, "unavailable", "Das geht gerade nicht. Bitte versuche es später noch einmal.");
  await skipMissedRoutines(wallet, new Date());
  const res = await db().from("user_data_keys").update({ server_wrap: encryptBytes(master, key, wallet), revoked_at: null })
    .eq("wallet", wallet).is("server_wrap", null);
  if (res.error) throw new Error(`[chat/data-access] restore: ${res.error.message}`);
  forgetKey(wallet);
  return getDataAccess(wallet);
}

/** Routines that came due while the assistant was paused run at their next time, not all at once now. */
async function skipMissedRoutines(wallet: string, now: Date): Promise<void> {
  const res = await db().from("chat_routines").select("id, schedule").eq("owner_wallet", wallet).eq("enabled", true).lte("next_run_at", now.toISOString());
  if (res.error) throw new Error(`[chat/data-access] routines: ${res.error.message}`);
  for (const r of res.data as { id: string; schedule: unknown }[]) {
    const schedule = validateSchedule(r.schedule);
    if (!schedule) continue;
    const upd = await db().from("chat_routines").update({ next_run_at: nextRunAt(schedule, now).toISOString() }).eq("id", r.id);
    if (upd.error) throw new Error(`[chat/data-access] routine: ${upd.error.message}`);
  }
}
