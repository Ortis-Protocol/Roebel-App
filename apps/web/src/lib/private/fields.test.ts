import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readAllPrivateFields, readPrivateFields, writeEmail } from "./fields";

type Row = Record<string, unknown>;
const W = "0x" + "a".repeat(40);

/** Just enough of the client: `null` stands for a table that does not exist. */
function db(tables: Record<string, Row[] | null>, written: [string, Row][] = []) {
  return {
    from(table: string) {
      const rows = tables[table];
      const res = rows ? { data: rows, error: null } : { data: null, error: { code: "PGRST205", message: "no table" } };
      const q: Record<string, unknown> = { then: (f: (r: unknown) => unknown) => Promise.resolve(res).then(f) };
      for (const m of ["select", "ilike", "limit", "order", "range", "eq"]) q[m] = () => q;
      for (const m of ["upsert", "update"]) q[m] = (row: Row) => { if (rows) written.push([table, row]); return q; };
      return q;
    },
  } as unknown as SupabaseClient;
}

test("reads the private table, and the old columns while it is missing", async () => {
  const old = [{ wallet_address: W, email: "alt@x.de", phone_number: null }];
  assert.equal((await readPrivateFields(db({ users_private: [{ email: " neu@x.de " }], users: old }), W)).email, "neu@x.de");
  assert.equal((await readPrivateFields(db({ users_private: null, users: old }), W)).email, "alt@x.de");
  assert.deepEqual(await readPrivateFields(db({ users_private: [], users: old }), W), { email: null, phone_number: null });
  assert.deepEqual(await readPrivateFields(db({}), "%"), { email: null, phone_number: null });
});

test("the full list is keyed by lowercased wallet", async () => {
  const map = await readAllPrivateFields(db({ users_private: null, users: [{ wallet_address: W.toUpperCase().replace("0X", "0x"), email: "a@x.de" }] }));
  assert.equal(map.get(W)?.email, "a@x.de");
});

test("the email is written to one place only", async () => {
  const written: [string, Row][] = [];
  await writeEmail(db({ users_private: [], users: [{ wallet_address: W }] }, written), W, "a@x.de");
  assert.deepEqual(written, [["users_private", { wallet_address: W, email: "a@x.de" }]]);
  written.length = 0;
  await writeEmail(db({ users_private: null, users: [{ wallet_address: W }] }, written), W, "a@x.de");
  assert.deepEqual(written, [["users", { email: "a@x.de" }]]);
});
