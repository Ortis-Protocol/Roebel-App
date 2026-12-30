// Seals rows that were written before sealing was switched on (or while the key was missing).
// One pass reads every table in sealed.ts's scope and rewrites the plain fields of people whose
// sealing is on. Safe to run again at any time: sealed fields are skipped, and a row that changed
// between reading and writing is left for the next run.
import { AccessWithdrawnError, isSealedValue, sealJson, sealParts, sealText } from "./sealed";
import { db, threadOwner } from "./store";

interface Spec {
  table: string;
  /** Primary key columns; the scan is ordered by them. */
  key: string[];
  /** Column that names the owner, or "thread" = the owner of thread_id. */
  owner: "wallet" | "owner_wallet" | "thread";
  text?: string[];
  json?: string[];
  /** Message parts keep the kinds of their parts readable (sealParts). */
  parts?: string;
  /** A column every writer changes; the update only lands when it still has the value we read. */
  guard?: string;
}

export const BACKFILL_SPECS: Spec[] = [
  { table: "chat_messages", key: ["id"], owner: "thread", parts: "parts" },
  { table: "chat_threads", key: ["id"], owner: "owner_wallet", text: ["last_message_preview", "topic"], guard: "last_message_at" },
  { table: "chat_files", key: ["id"], owner: "owner_wallet", text: ["content"], guard: "updated_at" },
  { table: "chat_routines", key: ["id"], owner: "owner_wallet", text: ["title", "prompt"] },
  { table: "chat_skills", key: ["id"], owner: "wallet", text: ["name", "description", "body"], guard: "updated_at" },
  { table: "agent_memory", key: ["id"], owner: "wallet", text: ["fact"] },
  { table: "agent_actions", key: ["id"], owner: "wallet", text: ["summary", "error"], json: ["input", "result"], guard: "status" },
  { table: "agent_tasks", key: ["id"], owner: "wallet", text: ["title", "goal", "result", "error"], json: ["steps", "checkpoint"], guard: "updated_at" },
  { table: "persona_pages", key: ["wallet", "slug"], owner: "wallet", text: ["title", "summary", "body"], json: ["facts", "sources", "meta"], guard: "updated_at" },
  { table: "persona_imports", key: ["id"], owner: "wallet", text: ["content"], guard: "updated_at" },
  { table: "persona_updates", key: ["id"], owner: "wallet", text: ["text"] },
  { table: "persona_suggestions", key: ["id"], owner: "wallet", text: ["group_title", "title", "reason", "prompt", "section_title"], json: ["people"] },
  { table: "persona_jobs", key: ["wallet"], owner: "wallet", json: ["checkpoint"], guard: "updated_at" },
];

const PAGE = 500;

const hasContent = (v: unknown): boolean =>
  typeof v === "string" ? v !== "" : Array.isArray(v) ? v.length > 0 : !!v && typeof v === "object" ? Object.keys(v).length > 0 : v != null;

/** The fields of a row that still need sealing, already sealed for `wallet`. Pure but for the key lookup. */
export async function sealedPatch(spec: Spec, row: Record<string, unknown>, wallet: string): Promise<Record<string, unknown>> {
  const patch: Record<string, unknown> = {};
  const put = async (field: string, seal: (v: never) => Promise<unknown>) => {
    const value = row[field];
    if (!hasContent(value) || isSealedValue(value)) return;
    const sealed = await seal(value as never);
    if (isSealedValue(sealed)) patch[field] = sealed;
  };
  for (const f of spec.text ?? []) if (typeof row[f] === "string") await put(f, (v: string) => sealText(wallet, v));
  for (const f of spec.json ?? []) await put(f, (v: unknown) => sealJson(wallet, v));
  if (spec.parts && Array.isArray(row[spec.parts])) await put(spec.parts, (v: { type: string }[]) => sealParts(wallet, v));
  return patch;
}

export interface BackfillResult {
  done: boolean;
  tables: Record<string, { rows: number; sealed: number; left: number; changed: number }>;
}

/**
 * `left` = rows that still hold plain content after this run: their owner has sealing off, or the
 * server has no key or no access. `wallet` limits the run to one person. `changed` = rows somebody wrote to while we were sealing; the next run takes them.
 */
export async function sealBacklog(opts: { budgetMs?: number; dryRun?: boolean; wallet?: string } = {}): Promise<BackfillResult> {
  const deadline = Date.now() + (opts.budgetMs ?? 45_000);
  const result: BackfillResult = { done: true, tables: {} };
  for (const spec of BACKFILL_SPECS) {
    const stat = { rows: 0, sealed: 0, left: 0, changed: 0 };
    result.tables[spec.table] = stat;
    const fields = [...(spec.text ?? []), ...(spec.json ?? []), ...(spec.parts ? [spec.parts] : [])];
    const cols = [...new Set([...spec.key, spec.owner === "thread" ? "thread_id" : spec.owner, ...fields, ...(spec.guard ? [spec.guard] : [])])].join(", ");
    for (let from = 0; ; from += PAGE) {
      if (Date.now() > deadline) {
        result.done = false;
        return result;
      }
      const scoped = opts.wallet && spec.owner === "thread" ? `${cols}, chat_threads!inner(owner_wallet)` : cols;
      let q = db().from(spec.table).select(scoped);
      if (opts.wallet) q = q.eq(spec.owner === "thread" ? "chat_threads.owner_wallet" : spec.owner, opts.wallet);
      for (const k of spec.key) q = q.order(k);
      const res = await q.range(from, from + PAGE - 1);
      if (res.error) throw new Error(`[sealed-backfill] ${spec.table}: ${res.error.message}`);
      const rows = (res.data ?? []) as unknown as Record<string, unknown>[];
      for (const row of rows) {
        stat.rows += 1;
        if (!fields.some((f) => hasContent(row[f]) && !isSealedValue(row[f]))) continue;
        const wallet = spec.owner === "thread" ? await threadOwner(String(row.thread_id)) : String(row[spec.owner]);
        const patch = await sealedPatch(spec, row, wallet).catch((err): Record<string, unknown> => {
          if (err instanceof AccessWithdrawnError) return {};
          throw err;
        });
        // Nothing sealable: sealing is off for this person, or the server has no key.
        if (Object.keys(patch).length === 0) {
          stat.left += 1;
          continue;
        }
        if (opts.dryRun) {
          stat.sealed += 1;
          continue;
        }
        let u = db().from(spec.table).update(patch);
        for (const k of spec.key) u = u.eq(k, row[k] as string);
        if (spec.guard) u = row[spec.guard] === null ? u.is(spec.guard, null) : u.eq(spec.guard, row[spec.guard] as string);
        const done = await u.select(spec.key[0]);
        if (done.error) throw new Error(`[sealed-backfill] ${spec.table} update: ${done.error.message}`);
        if ((done.data ?? []).length > 0) stat.sealed += 1;
        else stat.changed += 1;
      }
      if (rows.length < PAGE) break;
    }
  }
  return result;
}
