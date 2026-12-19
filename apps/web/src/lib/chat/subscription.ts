// Stripe subscriptions for the chat's AI plans (lib/chat/plans.ts). Same money shape as
// "Röbel App unterstützen": a direct charge on the platform's own connected account, hosted
// Checkout, no card data here.
//
// Nothing depends on a webhook. Every state change is read from Stripe when it matters: after
// Checkout (return page / app), when the plans screen opens, and when a paid entitlement has run
// out (tierWithRenewal) — that last one is how a monthly renewal extends the plan.
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripeConnect, isConnectLivemode, webBaseUrl } from "@/lib/stripe-connect";
import { connectedAccountRow } from "@/lib/tickets/connect-status";
import { assertTicketsEnabled } from "@/lib/tickets/flags";
import { CHAT_PLANS, chatPlan, entitledUntil, rowStatusFor, type ChatPlanId } from "./plans";
import { effectiveTier } from "./quota";
import type { ChatTier } from "./types";

// The connected account that sells the plans: the same one as "Röbel App unterstützen"
// (MüritzPhone). Override with app_settings.chat_plans_account_id without a deploy.
const DEFAULT_ACCOUNT_ID = "0d50edc5-8db4-4831-8364-9c88026fc8f0";

type Admin = ReturnType<typeof createAdminClient>;

export type SubscriptionRow = {
  id: string; wallet: string; plan: ChatPlanId; amount_cents: number; status: string;
  stripe_account_id: string | null; stripe_checkout_session_id: string | null;
  stripe_subscription_id: string | null; stripe_customer_id: string | null;
  current_period_end: string | null; cancel_at_period_end: boolean; livemode: boolean; created_at: string;
};

export type SubscriptionView = {
  plan: ChatPlanId; status: "active" | "past_due"; renewsAt: string | null; cancelAtPeriodEnd: boolean;
};

export class SubscriptionError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export async function plansEnabledFor(admin: Admin, wallet: string): Promise<boolean> {
  return assertTicketsEnabled(admin, "chat_plans_enabled", wallet);
}

async function setting(admin: Admin, key: string): Promise<string | null> {
  const { data } = await admin.from("app_settings").select("value").eq("key", key).maybeSingle();
  return ((data as { value: string | null } | null)?.value ?? null) || null;
}

/** The row that counts for a wallet: a running subscription, else the newest open Checkout. */
async function currentRow(admin: Admin, wallet: string): Promise<SubscriptionRow | null> {
  const { data } = await admin.from("chat_subscriptions").select("*")
    .eq("wallet", wallet).eq("livemode", isConnectLivemode()).in("status", ["active", "past_due", "pending"])
    .order("created_at", { ascending: false }).limit(10);
  const rows = (data ?? []) as SubscriptionRow[];
  return rows.find((r) => r.status !== "pending") ?? rows[0] ?? null;
}

function periodEndOf(sub: Stripe.Subscription): Date | null {
  // Newer API versions carry the period on the item, older ones on the subscription.
  const legacy = (sub as unknown as { current_period_end?: number }).current_period_end;
  const item = (sub.items?.data?.[0] as unknown as { current_period_end?: number } | undefined)?.current_period_end;
  const ts = item ?? legacy;
  return typeof ts === "number" ? new Date(ts * 1000) : null;
}

async function writeEntitlement(admin: Admin, row: SubscriptionRow, status: string, periodEnd: Date | null) {
  const plan = chatPlan(row.plan);
  if (!plan) return;
  const until = entitledUntil(status, periodEnd);
  if (until) {
    await admin.from("chat_entitlements").upsert(
      { wallet: row.wallet, tier: plan.tier, source: "stripe", expires_at: until.toISOString() }, { onConflict: "wallet" },
    );
    return;
  }
  // Ended: close only an entitlement this rail granted (never one set by hand).
  await admin.from("chat_entitlements").update({ expires_at: new Date().toISOString() })
    .eq("wallet", row.wallet).eq("source", "stripe").gt("expires_at", new Date().toISOString());
}

/**
 * Bring one row in line with Stripe and write the entitlement. The session and the subscription
 * are fetched by the ids stored on OUR row, on the account stored on our row, and the price must
 * be the plan's price — the metadata is never trusted on its own.
 */
export async function syncSubscriptionRow(admin: Admin, row: SubscriptionRow): Promise<SubscriptionRow> {
  if (!row.stripe_account_id || !row.stripe_checkout_session_id) return row;
  const opts = { stripeAccount: row.stripe_account_id };
  let subId = row.stripe_subscription_id;
  let customerId = row.stripe_customer_id;

  if (!subId) {
    const session = await stripeConnect.checkout.sessions.retrieve(row.stripe_checkout_session_id, {}, opts);
    const names = session.metadata?.subscription_row_id ?? session.client_reference_id;
    if (names !== row.id || (session.amount_total ?? 0) !== row.amount_cents) {
      console.error("[chat/subscription] checkout does not match the row", { row: row.id, session: session.id });
      return row;
    }
    if (session.status === "expired") return patch(admin, row, { status: "expired" });
    if (session.payment_status !== "paid" || !session.subscription) return row;
    subId = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
    customerId = typeof session.customer === "string" ? session.customer : session.customer?.id ?? null;
  }

  const sub = await stripeConnect.subscriptions.retrieve(subId, {}, opts);
  const unit = sub.items?.data?.[0]?.price?.unit_amount ?? null;
  if (unit !== row.amount_cents) {
    console.error("[chat/subscription] subscription price does not match the plan", { row: row.id, sub: sub.id, unit });
    return row;
  }
  const status = rowStatusFor(sub.status);
  const periodEnd = periodEndOf(sub);
  const next = await patch(admin, row, {
    status, stripe_subscription_id: sub.id, stripe_customer_id: customerId,
    current_period_end: periodEnd?.toISOString() ?? null, cancel_at_period_end: !!sub.cancel_at_period_end,
  });
  if (status !== "pending") await writeEntitlement(admin, next, status, periodEnd);
  return next;
}

async function patch(admin: Admin, row: SubscriptionRow, fields: Partial<SubscriptionRow>): Promise<SubscriptionRow> {
  const { data } = await admin.from("chat_subscriptions")
    .update({ ...fields, updated_at: new Date().toISOString() }).eq("id", row.id).select("*").maybeSingle();
  return (data as SubscriptionRow | null) ?? { ...row, ...fields };
}

/** Sync by row id (return page after Checkout, webhook). Unknown ids are ignored. */
export async function syncSubscriptionById(id: string): Promise<SubscriptionRow | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const admin = createAdminClient();
  const { data } = await admin.from("chat_subscriptions").select("*").eq("id", id).maybeSingle();
  return data ? syncSubscriptionRow(admin, data as SubscriptionRow) : null;
}

function view(row: SubscriptionRow | null): SubscriptionView | null {
  if (!row || (row.status !== "active" && row.status !== "past_due")) return null;
  return { plan: row.plan, status: row.status, renewsAt: row.current_period_end, cancelAtPeriodEnd: row.cancel_at_period_end };
}

async function readTier(admin: Admin, wallet: string): Promise<{ tier: ChatTier; lapsedStripe: boolean }> {
  const { data } = await admin.from("chat_entitlements").select("tier, expires_at, source").eq("wallet", wallet).maybeSingle();
  const row = data as { tier: string; expires_at: string | null; source: string | null } | null;
  const tier = effectiveTier(row);
  return { tier, lapsedStripe: tier === "free" && row?.source === "stripe" && row.tier !== "free" };
}

/**
 * The wallet's tier for the quota. When a Stripe-paid entitlement has run out, Stripe is asked
 * once whether the subscription renewed; a renewed one is extended on the spot. A wallet without a
 * running subscription costs no Stripe call.
 */
export async function tierWithRenewal(wallet: string): Promise<ChatTier> {
  const admin = createAdminClient();
  const first = await readTier(admin, wallet);
  if (!first.lapsedStripe) return first.tier;
  try {
    const row = await currentRow(admin, wallet);
    if (!row || row.status === "pending") return first.tier;
    await syncSubscriptionRow(admin, row);
    return (await readTier(admin, wallet)).tier;
  } catch (err) {
    console.error("[chat/subscription] renewal check failed", err);
    return first.tier;
  }
}

/** State for the plans screen. Syncs with Stripe first, so it is right after Checkout and after a renewal. */
export async function subscriptionState(wallet: string) {
  const admin = createAdminClient();
  const enabled = await plansEnabledFor(admin, wallet);
  let row = await currentRow(admin, wallet);
  if (row) row = await syncSubscriptionRow(admin, row).catch((err) => { console.error("[chat/subscription] sync", err); return row; });
  const { tier } = await readTier(admin, wallet);
  return {
    enabled, tier, subscription: view(row),
    plans: CHAT_PLANS.map((p) => ({ id: p.id, name: p.name, priceCents: p.priceCents })),
  };
}

/** Start Checkout for a plan. One running subscription per wallet: switching means cancelling first. */
export async function startSubscriptionCheckout(wallet: string, planId: unknown): Promise<{ url: string; id: string }> {
  const plan = chatPlan(planId);
  if (!plan) throw new SubscriptionError(400, "bad_plan", "Dieses Abo gibt es nicht.");
  const admin = createAdminClient();
  if (!(await plansEnabledFor(admin, wallet))) throw new SubscriptionError(409, "not_available", "Abos sind noch nicht verfügbar.");

  let existing = await currentRow(admin, wallet);
  if (existing) existing = await syncSubscriptionRow(admin, existing).catch(() => existing);
  if (existing && (existing.status === "active" || existing.status === "past_due")) {
    throw new SubscriptionError(409, "already_subscribed", "Du hast schon ein Abo. Kündige es zuerst, um zu wechseln.");
  }

  const accountId = (await setting(admin, "chat_plans_account_id")) ?? DEFAULT_ACCOUNT_ID;
  const connected = await connectedAccountRow(admin, accountId);
  if (!connected?.charges_enabled) throw new SubscriptionError(503, "payments_unavailable", "Zahlungen sind gerade nicht möglich. Bitte versuche es später erneut.");

  const { data: row, error } = await admin.from("chat_subscriptions")
    .insert({ wallet, plan: plan.id, amount_cents: plan.priceCents, livemode: isConnectLivemode() }).select("id").single();
  if (error || !row) throw new SubscriptionError(500, "db_error", "Das Abo konnte nicht gestartet werden. Bitte erneut versuchen.");

  const name = `Röbel App KI ${plan.name}`;
  const description = "Monatliches Abo für die KI-Assistenten der Röbel App. Jederzeit zum Monatsende kündbar.";
  const metadata = { kind: "chat_plan", subscription_row_id: row.id, plan: plan.id };
  const ret = (cancelled: boolean) => `${webBaseUrl()}/chat/abo/return?id=${row.id}${cancelled ? "&cancelled=true" : ""}`;
  try {
    const session = await stripeConnect.checkout.sessions.create(
      {
        mode: "subscription", locale: "de",
        payment_method_types: ["card"],
        line_items: [{
          quantity: 1,
          price_data: { currency: "eur", unit_amount: plan.priceCents, recurring: { interval: "month" }, product_data: { name, description } },
        }],
        subscription_data: { description: name, metadata },
        metadata,
        client_reference_id: row.id,
        success_url: ret(false),
        cancel_url: ret(true),
      },
      { stripeAccount: connected.stripe_account_id },
    );
    if (!session.url) throw new Error("no checkout url");
    await admin.from("chat_subscriptions")
      .update({ stripe_checkout_session_id: session.id, stripe_account_id: connected.stripe_account_id }).eq("id", row.id);
    return { url: session.url, id: row.id };
  } catch (err) {
    await admin.from("chat_subscriptions").update({ status: "expired" }).eq("id", row.id);
    console.error("[chat/subscription] stripe checkout", err);
    throw new SubscriptionError(502, "stripe_error", "Die Zahlung konnte nicht gestartet werden. Bitte versuche es erneut.");
  }
}

/** Cancel at the end of the paid month (or take the cancellation back while the month still runs). */
export async function setCancelAtPeriodEnd(wallet: string, cancel: boolean): Promise<SubscriptionView | null> {
  const admin = createAdminClient();
  const row = await currentRow(admin, wallet);
  if (!row?.stripe_subscription_id || !row.stripe_account_id || row.status === "pending") {
    throw new SubscriptionError(404, "no_subscription", "Du hast kein laufendes Abo.");
  }
  try {
    await stripeConnect.subscriptions.update(row.stripe_subscription_id, { cancel_at_period_end: cancel }, { stripeAccount: row.stripe_account_id });
  } catch (err) {
    console.error("[chat/subscription] cancel", err);
    throw new SubscriptionError(502, "stripe_error", "Das hat gerade nicht geklappt. Bitte versuche es erneut.");
  }
  return view(await syncSubscriptionRow(admin, row));
}
