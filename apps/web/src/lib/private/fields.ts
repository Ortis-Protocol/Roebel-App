// A person's contact data (email, phone number) lives in `users_private`, which only the server reads.
// Until that table exists the same columns of `users` are used, so code and migration can ship in any order.
import type { SupabaseClient } from "@supabase/supabase-js";

export interface PrivateFields {
  email: string | null;
  phone_number: string | null;
}

const COLUMNS = "wallet_address, email, phone_number";
const WALLET_RE = /^0x[0-9a-f]{40}$/;
const PAGE = 1000;

/** PostgREST / Postgres: the table is not there (yet). */
export function isMissingTable(error: { code?: string } | null | undefined): boolean {
  return error?.code === "PGRST205" || error?.code === "42P01";
}

function clean(row: Partial<PrivateFields> | null | undefined): PrivateFields {
  return { email: row?.email?.trim() || null, phone_number: row?.phone_number?.trim() || null };
}

/** Contact data of one wallet. Throws when it cannot be read; an unknown wallet gives nulls. */
export async function readPrivateFields(admin: SupabaseClient, wallet: string): Promise<PrivateFields> {
  const w = wallet.toLowerCase();
  if (!WALLET_RE.test(w)) return clean(null);
  // ilike: a few old rows store the wallet with capital letters.
  let res = await admin.from("users_private").select(COLUMNS).ilike("wallet_address", w).limit(1);
  if (isMissingTable(res.error)) res = await admin.from("users").select(COLUMNS).ilike("wallet_address", w).limit(1);
  if (res.error) throw new Error(`private fields: ${res.error.message}`);
  return clean(res.data?.[0]);
}

/** Contact data of everyone, by lowercased wallet (admin lists). */
export async function readAllPrivateFields(admin: SupabaseClient): Promise<Map<string, PrivateFields>> {
  const out = new Map<string, PrivateFields>();
  let table = "users_private";
  for (let from = 0; ; ) {
    const { data, error } = await admin.from(table).select(COLUMNS).order("wallet_address").range(from, from + PAGE - 1);
    if (isMissingTable(error) && table === "users_private") {
      table = "users";
      continue;
    }
    if (error) throw new Error(`private fields: ${error.message}`);
    for (const row of data ?? []) out.set(String(row.wallet_address).toLowerCase(), clean(row));
    if ((data ?? []).length < PAGE) return out;
    from += PAGE;
  }
}

/** Stores the email of an existing user. */
export async function writeEmail(admin: SupabaseClient, wallet: string, email: string): Promise<void> {
  const found = await admin.from("users").select("wallet_address").ilike("wallet_address", wallet.toLowerCase()).limit(1);
  if (found.error) throw new Error(`users: ${found.error.message}`);
  const stored = found.data?.[0]?.wallet_address as string | undefined;
  if (!stored) return;
  const res = await admin.from("users_private").upsert({ wallet_address: stored, email }, { onConflict: "wallet_address" });
  if (!res.error) return;
  if (!isMissingTable(res.error)) throw new Error(`users_private: ${res.error.message}`);
  const old = await admin.from("users").update({ email }).eq("wallet_address", stored);
  if (old.error) throw new Error(`users: ${old.error.message}`);
}
