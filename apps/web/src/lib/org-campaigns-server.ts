// Unterstützen-Aktionen: database + Stripe side. One-off payments by Stripe Checkout on the org's
// connected account (direct charge, our fee as application_fee_amount). Settled by the return page
// (asks Stripe itself) and by the Connect webhook, whichever comes first; both run the same checks.
import type Stripe from "stripe";
import type { createAdminClient } from "@/lib/supabase/admin";
import { stripeConnect, isConnectLivemode, webBaseUrl } from "@/lib/stripe-connect";
import { platformFeeCents } from "@/lib/payments/fees";
import { connectedAccountRow } from "@/lib/tickets/connect-status";
import { pushToWallets } from "@/lib/live/server";
import { berlinDate } from "@/lib/org-fund";
import { daysLeft, isCampaignOpen, progressPercent, publicSupporterName, type CampaignMedia, type SupportInput } from "@/lib/org-campaigns";

type Admin = ReturnType<typeof createAdminClient>;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CampaignRow = {
  id: string; account_id: string; title: string; description: string; goal_cents: number;
  ends_on: string | null; status: "active" | "closed"; created_at: string; closed_at: string | null;
  media: CampaignMedia[];
};

export type CampaignView = CampaignRow & {
  org_name: string; raised_cents: number; supporter_count: number; percent: number;
  open: boolean; days_left: number | null; payments_ready: boolean;
};

export type SupporterView = { name: string; message: string | null; at: string };

export class CampaignError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const todayBerlin = () => berlinDate(new Date().toISOString());

async function totals(admin: Admin, ids: string[]): Promise<Map<string, { raised: number; count: number }>> {
  const out = new Map<string, { raised: number; count: number }>();
  if (!ids.length) return out;
  const { data } = await admin.from("org_campaign_supports").select("campaign_id, amount_cents")
    .in("campaign_id", ids).eq("status", "paid").eq("livemode", isConnectLivemode()).limit(20000);
  for (const r of data ?? []) {
    const t = out.get(r.campaign_id as string) ?? { raised: 0, count: 0 };
    t.raised += Number(r.amount_cents);
    t.count += 1;
    out.set(r.campaign_id as string, t);
  }
  return out;
}

async function views(admin: Admin, rows: CampaignRow[]): Promise<CampaignView[]> {
  if (!rows.length) return [];
  const today = todayBerlin();
  const orgIds = [...new Set(rows.map((r) => r.account_id))];
  const [t, orgs, accts] = await Promise.all([
    totals(admin, rows.map((r) => r.id)),
    admin.from("accounts").select("id, name").in("id", orgIds),
    admin.from("stripe_connected_accounts").select("account_id, charges_enabled, livemode").in("account_id", orgIds),
  ]);
  const nameOf = new Map((orgs.data ?? []).map((o) => [o.id as string, o.name as string]));
  const live = isConnectLivemode();
  const ready = new Set((accts.data ?? []).filter((a) => a.charges_enabled && a.livemode === live).map((a) => a.account_id as string));
  return rows.map((r) => {
    const tt = t.get(r.id) ?? { raised: 0, count: 0 };
    return {
      ...r, org_name: nameOf.get(r.account_id) ?? "", raised_cents: tt.raised, supporter_count: tt.count,
      percent: progressPercent(tt.raised, r.goal_cents), open: isCampaignOpen(r, today),
      days_left: daysLeft(r.ends_on, today), payments_ready: ready.has(r.account_id),
    };
  });
}

const CAMPAIGN_COLS = "id, account_id, title, description, goal_cents, ends_on, status, created_at, closed_at, media";

/** Public: the org's open Aktionen (newest first) for the profile card. */
export async function openCampaignsOf(admin: Admin, orgId: string): Promise<CampaignView[]> {
  const { data } = await admin.from("org_campaigns").select(CAMPAIGN_COLS)
    .eq("account_id", orgId).eq("status", "active").order("created_at", { ascending: false }).limit(5);
  return (await views(admin, (data ?? []) as CampaignRow[])).filter((c) => c.open);
}

/** Admin: every Aktion of the org, open and ended. */
export async function allCampaignsOf(admin: Admin, orgId: string): Promise<CampaignView[]> {
  const { data } = await admin.from("org_campaigns").select(CAMPAIGN_COLS)
    .eq("account_id", orgId).order("created_at", { ascending: false }).limit(100);
  return views(admin, (data ?? []) as CampaignRow[]);
}

/** Public: one Aktion with the latest supporters (names only when shown, never amounts). */
export async function campaignWithSupporters(admin: Admin, id: string): Promise<{ campaign: CampaignView; supporters: SupporterView[] } | null> {
  if (!UUID_RE.test(id)) return null;
  const { data } = await admin.from("org_campaigns").select(CAMPAIGN_COLS).eq("id", id).maybeSingle();
  if (!data) return null;
  const [campaign] = await views(admin, [data as CampaignRow]);
  const { data: rows } = await admin.from("org_campaign_supports")
    .select("display_name, show_name, message, paid_at")
    .eq("campaign_id", id).eq("status", "paid").eq("livemode", isConnectLivemode())
    .order("paid_at", { ascending: false }).limit(30);
  const supporters = (rows ?? []).map((r) => ({
    name: publicSupporterName({ display_name: r.display_name as string | null, show_name: !!r.show_name }),
    // A hidden name hides the message too: it could give the person away.
    message: r.show_name ? (r.message as string | null) : null,
    at: String(r.paid_at),
  }));
  return { campaign, supporters };
}

/** Start Checkout for one support. Amount and receiver come from our rows, never from the client alone. */
export async function startSupportCheckout(
  admin: Admin, campaignId: string, input: SupportInput, opts: { app: boolean; wallet: string | null },
): Promise<{ url: string; support_id: string }> {
  const found = UUID_RE.test(campaignId)
    ? (await admin.from("org_campaigns").select(CAMPAIGN_COLS).eq("id", campaignId).maybeSingle()).data as CampaignRow | null
    : null;
  if (!found) throw new CampaignError(404, "NOT_FOUND", "Diese Aktion gibt es nicht.");
  if (!isCampaignOpen(found, todayBerlin())) throw new CampaignError(409, "CLOSED", "Diese Aktion ist beendet.");
  const connected = await connectedAccountRow(admin, found.account_id);
  if (!connected?.charges_enabled) throw new CampaignError(409, "PAYMENTS_UNAVAILABLE", "Die Organisation kann gerade noch keine Zahlungen annehmen.");
  const { data: org } = await admin.from("accounts").select("name").eq("id", found.account_id).maybeSingle();

  const fee = platformFeeCents(input.amount_cents);
  const { data: row, error } = await admin.from("org_campaign_supports").insert({
    campaign_id: found.id, account_id: found.account_id, amount_cents: input.amount_cents, fee_cents: fee,
    display_name: input.display_name, show_name: input.show_name, message: input.message,
    wallet_address: opts.wallet, livemode: isConnectLivemode(), stripe_account_id: connected.stripe_account_id,
  }).select("id").single();
  if (error || !row) throw new CampaignError(500, "DB_ERROR", "Das hat nicht geklappt. Bitte versuche es erneut.");

  const ret = (cancelled: boolean) =>
    `${webBaseUrl()}/aktion/danke?id=${row.id}${opts.app ? "&app=1" : ""}${cancelled ? "&cancelled=1" : ""}`;
  try {
    const session = await stripeConnect.checkout.sessions.create(
      {
        mode: "payment", locale: "de", submit_type: "pay",
        line_items: [{
          quantity: 1,
          price_data: {
            currency: "eur", unit_amount: input.amount_cents,
            product_data: { name: `Unterstützung: ${found.title}`, description: `Für ${org?.name ?? "die Organisation"}` },
          },
        }],
        payment_intent_data: { application_fee_amount: fee, description: `Unterstützung: ${found.title}` },
        client_reference_id: row.id,
        metadata: { kind: "campaign_support", support_id: row.id, campaign_id: found.id },
        success_url: ret(false),
        cancel_url: ret(true),
      },
      { stripeAccount: connected.stripe_account_id },
    );
    await admin.from("org_campaign_supports").update({ stripe_checkout_session_id: session.id }).eq("id", row.id);
    if (!session.url) throw new Error("no checkout url");
    return { url: session.url, support_id: row.id };
  } catch (err) {
    await admin.from("org_campaign_supports").update({ status: "expired" }).eq("id", row.id);
    console.error("[org-campaigns] checkout", err);
    throw new CampaignError(502, "STRIPE_ERROR", "Die Zahlung konnte nicht gestartet werden. Bitte versuche es erneut.");
  }
}

const euro = (cents: number) => (cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });

/**
 * Settle one support from a Checkout Session. The metadata only names our row: session id, connected
 * account and amount must be the ones stored on it. Only the call that flips the row sends the push.
 */
export async function settleCampaignSession(admin: Admin, s: Stripe.Checkout.Session, account: string | null | undefined): Promise<boolean> {
  const id = s.metadata?.support_id ?? s.client_reference_id ?? "";
  if (!UUID_RE.test(id)) return false;
  const { data: row } = await admin.from("org_campaign_supports")
    .select("id, status, amount_cents, stripe_checkout_session_id, stripe_account_id, campaign_id, account_id").eq("id", id).maybeSingle();
  if (!row) return false;
  if (row.status === "paid") return true;
  if (row.stripe_checkout_session_id !== s.id || row.stripe_account_id !== account || s.amount_total !== row.amount_cents) return false;
  if (s.payment_status !== "paid") return false;
  const pi = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id ?? null;
  const { data: flipped } = await admin.from("org_campaign_supports")
    .update({ status: "paid", paid_at: new Date().toISOString(), stripe_payment_intent_id: pi })
    .eq("id", id).eq("status", "pending").select("amount_cents, display_name, message");
  const r = flipped?.[0];
  if (r) {
    const [{ data: c }, { data: team }] = await Promise.all([
      admin.from("org_campaigns").select("title").eq("id", row.campaign_id).maybeSingle(),
      admin.from("account_owners").select("wallet_address").eq("account_id", row.account_id).in("role", ["owner", "admin"]),
    ]);
    await pushToWallets(
      (team ?? []).map((t) => String(t.wallet_address).toLowerCase()),
      `Neue Unterstützung: ${c?.title ?? "eure Aktion"}`,
      `${r.display_name ?? "Jemand"} unterstützt mit ${euro(Number(r.amount_cents))}${r.message ? ` – „${r.message}“` : ""}`,
      { type: "org_campaign_support", orgId: String(row.account_id), campaignId: String(row.campaign_id) },
    ).catch((err) => console.error("[org-campaigns] push", err));
  }
  return true;
}

/** Return page: ask Stripe ourselves (the webhook may come later or never). */
export async function confirmCampaignSupport(admin: Admin, supportId: string): Promise<{ status: string; campaign_id: string } | null> {
  if (!UUID_RE.test(supportId)) return null;
  const { data: row } = await admin.from("org_campaign_supports")
    .select("id, status, campaign_id, stripe_checkout_session_id, stripe_account_id").eq("id", supportId).maybeSingle();
  if (!row) return null;
  if (row.status === "pending" && row.stripe_checkout_session_id && row.stripe_account_id) {
    try {
      const s = await stripeConnect.checkout.sessions.retrieve(row.stripe_checkout_session_id, {}, { stripeAccount: row.stripe_account_id });
      if (await settleCampaignSession(admin, s, row.stripe_account_id)) return { status: "paid", campaign_id: row.campaign_id as string };
    } catch (err) {
      console.error("[org-campaigns] confirm", err);
    }
  }
  return { status: row.status as string, campaign_id: row.campaign_id as string };
}
