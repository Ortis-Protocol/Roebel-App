import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifySignedRequest, failResponse, jsonOk, jsonFail } from "@/lib/signed-request/verify";
import { ORG_FUND_SCOPE, type OrgFundAction } from "@/lib/signed-request/message";
import { roleInAccount, canManage } from "@/lib/tickets/authz";
import { assertTicketsEnabled } from "@/lib/tickets/flags";
import {
  berlinDate, parseEntry, sortEntries, summarize,
  EXPENSE_CATEGORIES, INCOME_CATEGORIES, type FundEntry,
} from "@/lib/org-fund";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS: readonly OrgFundAction[] = ["fund_overview", "fund_add", "fund_remove"];
type Admin = ReturnType<typeof createAdminClient>;

/** Years that have any entry or sale, newest first, always including the current year. */
function yearsOf(dates: string[], current: number): number[] {
  return [...new Set([current, ...dates.map((d) => Number(d.slice(0, 4)))])].filter(Number.isFinite).sort((a, b) => b - a);
}

/** All entries of one org: paid live ticket and shop sales plus the hand-made entries. */
async function loadEntries(admin: Admin, orgId: string): Promise<FundEntry[]> {
  const [tickets, shop, dues, campaigns, manual] = await Promise.all([
    admin.from("ticket_orders")
      .select("id, quantity, amount_cents, application_fee_cents, paid_at, events(title)")
      .eq("account_id", orgId).eq("status", "paid").eq("livemode", true).not("paid_at", "is", null).limit(5000),
    admin.from("shop_orders")
      .select("id, title, quantity, amount_cents, fee_cents, paid_at")
      .eq("account_id", orgId).in("status", ["paid", "shipped"]).eq("livemode", true).not("paid_at", "is", null).limit(5000),
    admin.from("org_dues_payments")
      .select("stripe_invoice_id, wallet_address, amount_cents, fee_cents, paid_at")
      .eq("account_id", orgId).eq("livemode", true).limit(5000),
    admin.from("org_campaign_supports")
      .select("id, amount_cents, fee_cents, paid_at, display_name, org_campaigns(title)")
      .eq("account_id", orgId).eq("status", "paid").eq("livemode", true).limit(5000),
    admin.from("org_ledger_entries")
      .select("id, kind, amount_cents, category, title, occurred_on, note")
      .eq("account_id", orgId).is("deleted_at", null).limit(5000),
  ]);
  if (tickets.error || shop.error || dues.error || campaigns.error || manual.error) throw new Error("load failed");

  const out: FundEntry[] = [];
  for (const t of tickets.data ?? []) {
    const fee = Number(t.application_fee_cents ?? 0);
    const event = t.events as unknown as { title?: string } | null;
    out.push({
      id: `ticket:${t.id}`, source: "tickets", kind: "income",
      amount_cents: Number(t.amount_cents) - fee, gross_cents: Number(t.amount_cents), fee_cents: fee,
      category: "Tickets", title: `${t.quantity}× Ticket${event?.title ? ` · ${event.title}` : ""}`,
      date: berlinDate(String(t.paid_at)), note: null, editable: false,
    });
  }
  for (const s of shop.data ?? []) {
    const fee = Number(s.fee_cents ?? 0);
    out.push({
      id: `shop:${s.id}`, source: "shop", kind: "income",
      amount_cents: Number(s.amount_cents) - fee, gross_cents: Number(s.amount_cents), fee_cents: fee,
      category: "Shop", title: `${s.quantity}× ${s.title}`,
      date: berlinDate(String(s.paid_at)), note: null, editable: false,
    });
  }
  // Member names are personal data: the Kasse shows the payer only to owners/admins (route already checks).
  const payers = [...new Set((dues.data ?? []).map((d) => String(d.wallet_address)))];
  const { data: users } = payers.length
    ? await admin.from("users").select("wallet_address, display_name, username").in("wallet_address", payers)
    : { data: [] };
  const nameOf = new Map((users ?? []).map((u) => [String(u.wallet_address).toLowerCase(),
    (u.display_name as string | null)?.trim() || (u.username ? `@${u.username}` : null)]));
  for (const d of dues.data ?? []) {
    const fee = Number(d.fee_cents ?? 0);
    const who = nameOf.get(String(d.wallet_address));
    out.push({
      id: `dues:${d.stripe_invoice_id}`, source: "dues", kind: "income",
      amount_cents: Number(d.amount_cents) - fee, gross_cents: Number(d.amount_cents), fee_cents: fee,
      category: "Mitgliedsbeiträge", title: `Mitgliedsbeitrag${who ? ` · ${who}` : ""}`,
      date: berlinDate(String(d.paid_at)), note: null, editable: false,
    });
  }
  for (const c of campaigns.data ?? []) {
    const fee = Number(c.fee_cents ?? 0);
    const campaign = c.org_campaigns as unknown as { title?: string } | null;
    out.push({
      id: `campaign:${c.id}`, source: "campaigns", kind: "income",
      amount_cents: Number(c.amount_cents) - fee, gross_cents: Number(c.amount_cents), fee_cents: fee,
      category: "Unterstützungen", title: `Unterstützung${campaign?.title ? ` · ${campaign.title}` : ""}${c.display_name ? ` · ${c.display_name}` : ""}`,
      date: berlinDate(String(c.paid_at)), note: null, editable: false,
    });
  }
  for (const m of manual.data ?? []) {
    out.push({
      id: String(m.id), source: "manual", kind: m.kind as FundEntry["kind"],
      amount_cents: Number(m.amount_cents), gross_cents: null, fee_cents: null,
      category: String(m.category), title: String(m.title), date: String(m.occurred_on), note: m.note ?? null, editable: true,
    });
  }
  return out;
}

// POST signed (scope roebel-orgfund-v1), org owners/admins only; every action names { org_account_id }:
//   fund_overview { year? }                                     → { year, years, summary, entries, categories }
//   fund_add      { kind, amount_cents, category, title, occurred_on, note? } → { entry_id }
//   fund_remove   { entry_id }   (hand-made entries only; kept as deleted for the audit) → { removed: true }
export async function POST(request: NextRequest) {
  const v = await verifySignedRequest<OrgFundAction>(await request.json().catch(() => null), {
    scope: ORG_FUND_SCOPE, actions: ACTIONS, headers: request.headers,
  });
  if (!v.ok) return failResponse(v);

  const admin = createAdminClient();
  if (!(await assertTicketsEnabled(admin, "org_fund_enabled", v.wallet))) {
    return jsonFail(403, "NOT_ENABLED", "Die Kasse ist noch nicht freigeschaltet.");
  }
  const orgId = String(v.payload.org_account_id ?? "");
  if (!UUID_RE.test(orgId)) return jsonFail(400, "BAD_REQUEST", "org_account_id fehlt");
  const { data: org } = await admin.from("accounts").select("id, account_type").eq("id", orgId).maybeSingle();
  if (!org || org.account_type !== "organisation") return jsonFail(404, "NOT_FOUND", "Organisation nicht gefunden");
  const wallet = v.wallet.toLowerCase();
  if (!canManage(await roleInAccount(admin, orgId, wallet))) {
    return jsonFail(403, "FORBIDDEN", "Nur Inhaber oder Admins sehen die Kasse.");
  }

  if (v.action === "fund_add") {
    const parsed = parseEntry(v.payload, berlinDate(new Date().toISOString()));
    if (!parsed.ok) return jsonFail(400, "BAD_ENTRY", parsed.message);
    const { data, error } = await admin.from("org_ledger_entries")
      .insert({ account_id: orgId, ...parsed.value, created_by: wallet }).select("id").single();
    if (error || !data) return jsonFail(500, "DB_ERROR", "Der Eintrag konnte nicht gespeichert werden.");
    return jsonOk({ entry_id: data.id });
  }

  if (v.action === "fund_remove") {
    const entryId = String(v.payload.entry_id ?? "");
    if (!UUID_RE.test(entryId)) return jsonFail(400, "BAD_REQUEST", "entry_id fehlt");
    const { data, error } = await admin.from("org_ledger_entries")
      .update({ deleted_at: new Date().toISOString(), deleted_by: wallet })
      .eq("id", entryId).eq("account_id", orgId).is("deleted_at", null).select("id");
    if (error) return jsonFail(500, "DB_ERROR", "Der Eintrag konnte nicht entfernt werden.");
    if (!data?.length) return jsonFail(404, "NOT_FOUND", "Eintrag nicht gefunden");
    return jsonOk({ removed: true });
  }

  // fund_overview
  let all: FundEntry[];
  try {
    all = await loadEntries(admin, orgId);
  } catch {
    return jsonFail(500, "DB_ERROR", "Die Kasse konnte nicht geladen werden.");
  }
  const currentYear = Number(berlinDate(new Date().toISOString()).slice(0, 4));
  const requested = Number(v.payload.year);
  const year = Number.isInteger(requested) && requested >= 2000 && requested <= currentYear ? requested : currentYear;
  const entries = sortEntries(all.filter((e) => e.date.startsWith(`${year}-`)));
  return jsonOk({
    year,
    years: yearsOf(all.map((e) => e.date), currentYear),
    summary: summarize(entries),
    entries,
    categories: { income: INCOME_CATEGORIES, expense: EXPENSE_CATEGORIES },
  });
}
