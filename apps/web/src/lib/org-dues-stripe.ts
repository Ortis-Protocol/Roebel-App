// Mitgliedsbeiträge on Stripe: a subscription on the org's connected account (direct charge, our
// fee as application_fee_percent), hosted Checkout, no card data here.
//
// Like the chat plans, nothing waits for the webhook. State is read from Stripe when it matters:
// after Checkout (return page), when the member opens their membership, and when an admin opens the
// member list. Every paid invoice is copied into org_dues_payments, which the Kasse reads.
import type Stripe from "stripe";
import type { createAdminClient } from "@/lib/supabase/admin";
import { stripeConnect, isConnectLivemode, webBaseUrl } from "@/lib/stripe-connect";
import { platformFeeCents } from "@/lib/payments/fees";
import { connectedAccountRow } from "@/lib/tickets/connect-status";
import {
  currentDuesRow, duesFeePercent, duesRowStatus, duesStanding,
  type DuesInterval, type DuesSettings, type DuesStanding,
} from "@/lib/org-dues";

type Admin = ReturnType<typeof createAdminClient>;

export type DuesRow = {
  id: string; account_id: string; wallet_address: string; amount_cents: number; interval: DuesInterval;
  status: string; stripe_account_id: string | null; stripe_checkout_session_id: string | null;
  stripe_subscription_id: string | null; stripe_customer_id: string | null;
  current_period_end: string | null; cancel_at_period_end: boolean; livemode: boolean; created_at: string;
};

export class DuesError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function periodEndOf(sub: Stripe.Subscription): Date | null {
  // Newer API versions carry the period on the item, older ones on the subscription.
  const legacy = (sub as unknown as { current_period_end?: number }).current_period_end;
  const item = (sub.items?.data?.[0] as unknown as { current_period_end?: number } | undefined)?.current_period_end;
  const ts = item ?? legacy;
  return typeof ts === "number" ? new Date(ts * 1000) : null;
}

async function patch(admin: Admin, row: DuesRow, fields: Partial<DuesRow>): Promise<DuesRow> {
  const { data } = await admin.from("org_dues_subscriptions")
    .update({ ...fields, updated_at: new Date().toISOString() }).eq("id", row.id).select("*").maybeSingle();
  return (data as DuesRow | null) ?? { ...row, ...fields };
}

/** Copy the subscription's paid invoices into org_dues_payments (idempotent by invoice id). */
async function recordPaidInvoices(admin: Admin, row: DuesRow, subId: string) {
  if (!row.stripe_account_id) return;
  const list = await stripeConnect.invoices.list(
    { subscription: subId, status: "paid", limit: 24 }, { stripeAccount: row.stripe_account_id },
  );
  const payments = list.data
    .filter((inv) => (inv.amount_paid ?? 0) > 0 && inv.id)
    .map((inv) => {
      const paidTs = inv.status_transitions?.paid_at ?? inv.created;
      const fee = (inv as unknown as { application_fee_amount?: number | null }).application_fee_amount ?? 0;
      return {
        stripe_invoice_id: inv.id as string, subscription_row_id: row.id, account_id: row.account_id,
        wallet_address: row.wallet_address, amount_cents: inv.amount_paid, fee_cents: fee ?? 0,
        paid_at: new Date(paidTs * 1000).toISOString(), livemode: inv.livemode,
      };
    });
  if (payments.length) {
    await admin.from("org_dues_payments").upsert(payments, { onConflict: "stripe_invoice_id", ignoreDuplicates: true });
  }
}

/**
 * Bring one row in line with Stripe. Session and subscription are fetched by the ids stored on OUR
 * row, on the account stored on our row, and the price must be the row's price: metadata is never
 * trusted on its own.
 */
export async function syncDuesRow(admin: Admin, row: DuesRow): Promise<DuesRow> {
  if (!row.stripe_account_id || !row.stripe_checkout_session_id) return row;
  const opts = { stripeAccount: row.stripe_account_id };
  let subId = row.stripe_subscription_id;
  let customerId = row.stripe_customer_id;

  if (!subId) {
    const session = await stripeConnect.checkout.sessions.retrieve(row.stripe_checkout_session_id, {}, opts);
    if ((session.metadata?.dues_row_id ?? session.client_reference_id) !== row.id) {
      console.error("[org-dues] checkout does not match the row", { row: row.id, session: session.id });
      return row;
    }
    if (session.status === "expired") return patch(admin, row, { status: "expired" });
    if (!session.subscription) return row;
    subId = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
    customerId = typeof session.customer === "string" ? session.customer : session.customer?.id ?? null;
  }

  const sub = await stripeConnect.subscriptions.retrieve(subId, {}, opts);
  const unit = sub.items?.data?.[0]?.price?.unit_amount ?? null;
  if (unit !== row.amount_cents) {
    console.error("[org-dues] subscription price does not match the row", { row: row.id, sub: sub.id, unit });
    return row;
  }
  const next = await patch(admin, row, {
    status: duesRowStatus(sub.status), stripe_subscription_id: sub.id, stripe_customer_id: customerId,
    current_period_end: periodEndOf(sub)?.toISOString() ?? null, cancel_at_period_end: !!sub.cancel_at_period_end,
  });
  await recordPaidInvoices(admin, next, sub.id).catch((err) => console.error("[org-dues] invoices", err));
  return next;
}

export async function syncDuesById(id: string, admin: Admin): Promise<DuesRow | null> {
  if (!UUID_RE.test(id)) return null;
  const { data } = await admin.from("org_dues_subscriptions").select("*").eq("id", id).maybeSingle();
  return data ? syncDuesRow(admin, data as DuesRow) : null;
}

export async function syncDuesBySubscriptionId(subId: string, admin: Admin): Promise<void> {
  const { data } = await admin.from("org_dues_subscriptions").select("*").eq("stripe_subscription_id", subId).maybeSingle();
  if (data) await syncDuesRow(admin, data as DuesRow);
}

/** A row needs Stripe when it waits for Checkout or its paid period has run out (renewal or lapse). */
function needsSync(row: DuesRow, now: Date): boolean {
  if (row.status === "pending") return true;
  if (row.status !== "active" && row.status !== "past_due") return false;
  return !row.current_period_end || new Date(row.current_period_end) < now || row.status === "past_due";
}

async function rowsFor(admin: Admin, orgId: string, wallets?: string[]): Promise<DuesRow[]> {
  let q = admin.from("org_dues_subscriptions").select("*")
    .eq("account_id", orgId).eq("livemode", isConnectLivemode()).order("created_at", { ascending: false }).limit(2000);
  if (wallets) q = q.in("wallet_address", wallets);
  const { data } = await q;
  return (data ?? []) as DuesRow[];
}

export type MemberDues = { standing: DuesStanding; paid_until: string | null; cancel_at_period_end: boolean; amount_cents: number | null; interval: DuesInterval | null };

function memberDues(row: DuesRow | null, now: Date): MemberDues {
  return {
    standing: duesStanding(row, now),
    paid_until: row?.current_period_end ?? null,
    cancel_at_period_end: !!row?.cancel_at_period_end,
    amount_cents: row?.amount_cents ?? null,
    interval: row?.interval ?? null,
  };
}

/** Dues per wallet for the member list. Syncs at most `maxSyncs` stale rows with Stripe. */
export async function duesForMembers(admin: Admin, orgId: string, wallets: string[], maxSyncs = 15): Promise<Map<string, MemberDues>> {
  const now = new Date();
  const out = new Map<string, MemberDues>();
  if (!wallets.length) return out;
  const rows = await rowsFor(admin, orgId, wallets);
  const byWallet = new Map<string, DuesRow[]>();
  for (const r of rows) byWallet.set(r.wallet_address, [...(byWallet.get(r.wallet_address) ?? []), r]);
  let syncs = 0;
  for (const w of wallets) {
    let cur = currentDuesRow(byWallet.get(w) ?? [], now);
    if (cur && needsSync(cur, now) && syncs < maxSyncs) {
      syncs++;
      cur = await syncDuesRow(admin, cur).catch(() => cur);
    }
    out.set(w, memberDues(cur && cur.status !== "pending" && cur.status !== "expired" ? cur : null, now));
  }
  return out;
}

/** The member's own dues, synced with Stripe when stale. */
export async function ownDues(admin: Admin, orgId: string, wallet: string): Promise<MemberDues> {
  const map = await duesForMembers(admin, orgId, [wallet], 1);
  return map.get(wallet) ?? memberDues(null, new Date());
}

/** Start Checkout for the org's current dues. One running subscription per member and org. */
export async function startDuesCheckout(
  admin: Admin, org: { id: string; name: string }, wallet: string, dues: DuesSettings,
): Promise<{ url: string; id: string }> {
  if (!dues.dues_enabled || !dues.dues_amount_cents) throw new DuesError(409, "NO_DUES", "Diese Organisation erhebt keinen Beitrag über die App.");
  const now = new Date();
  let cur = currentDuesRow(await rowsFor(admin, org.id, [wallet]), now);
  if (cur) cur = await syncDuesRow(admin, cur).catch(() => cur);
  if (cur && (cur.status === "active" || cur.status === "past_due")) {
    throw new DuesError(409, "ALREADY_PAYING", "Du zahlst deinen Beitrag schon über die App.");
  }

  const connected = await connectedAccountRow(admin, org.id);
  if (!connected?.charges_enabled) throw new DuesError(409, "PAYMENTS_UNAVAILABLE", "Die Organisation kann gerade noch keine Zahlungen annehmen.");

  const amount = dues.dues_amount_cents;
  const { data: row, error } = await admin.from("org_dues_subscriptions").insert({
    account_id: org.id, wallet_address: wallet, amount_cents: amount, interval: dues.dues_interval,
    livemode: isConnectLivemode(), stripe_account_id: connected.stripe_account_id,
  }).select("*").single();
  if (error || !row) throw new DuesError(500, "DB_ERROR", "Der Beitrag konnte nicht gestartet werden. Bitte erneut versuchen.");

  const name = `Mitgliedsbeitrag – ${org.name}`;
  const description = dues.dues_interval === "month" ? "Monatlicher Mitgliedsbeitrag" : "Jährlicher Mitgliedsbeitrag";
  const metadata = { kind: "org_dues", dues_row_id: row.id, org_account_id: org.id };
  const ret = (cancelled: boolean) => `${webBaseUrl()}/mitglied/danke?id=${row.id}${cancelled ? "&cancelled=1" : ""}`;
  try {
    const session = await stripeConnect.checkout.sessions.create(
      {
        mode: "subscription", locale: "de",
        // No payment_method_types: the org's own Stripe settings decide (card, Apple/Google Pay, SEPA if enabled).
        line_items: [{
          quantity: 1,
          price_data: { currency: "eur", unit_amount: amount, recurring: { interval: dues.dues_interval }, product_data: { name, description } },
        }],
        subscription_data: {
          description: name, metadata,
          application_fee_percent: duesFeePercent(amount, platformFeeCents(amount)) || undefined,
        },
        metadata,
        client_reference_id: row.id,
        success_url: ret(false),
        cancel_url: ret(true),
      },
      { stripeAccount: connected.stripe_account_id },
    );
    await admin.from("org_dues_subscriptions").update({ stripe_checkout_session_id: session.id }).eq("id", row.id);
    if (!session.url) throw new Error("no checkout url");
    return { url: session.url, id: row.id };
  } catch (err) {
    await admin.from("org_dues_subscriptions").update({ status: "expired" }).eq("id", row.id);
    console.error("[org-dues] checkout", err);
    throw new DuesError(502, "STRIPE_ERROR", "Die Zahlung konnte nicht gestartet werden. Bitte versuche es erneut.");
  }
}

/** Member cancels: the subscription runs to the end of the paid period, then stops. */
export async function cancelDues(admin: Admin, orgId: string, wallet: string): Promise<MemberDues> {
  const cur = currentDuesRow(await rowsFor(admin, orgId, [wallet]));
  if (!cur || !cur.stripe_subscription_id || !cur.stripe_account_id || (cur.status !== "active" && cur.status !== "past_due")) {
    throw new DuesError(409, "NOT_PAYING", "Du zahlst gerade keinen Beitrag über die App.");
  }
  await stripeConnect.subscriptions.update(cur.stripe_subscription_id, { cancel_at_period_end: true }, { stripeAccount: cur.stripe_account_id });
  const next = await syncDuesRow(admin, cur);
  return memberDues(next, new Date());
}

/** Called when a member leaves or is removed: the dues end with the paid period. Never throws. */
export async function endDuesQuietly(admin: Admin, orgId: string, wallet: string): Promise<void> {
  try {
    await cancelDues(admin, orgId, wallet);
  } catch {
    // Not paying, or Stripe unreachable: nothing more to do here.
  }
}
