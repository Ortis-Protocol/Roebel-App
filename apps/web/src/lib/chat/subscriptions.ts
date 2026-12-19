// Chat plans: Stripe subscription → chat_subscriptions → chat_entitlements. Direct charge on the same
// connected account as "Röbel App unterstützen". Renewals need no webhook: an entitlement ends a day after
// the paid month, and the next quota check then asks Stripe whether it was renewed.
import "server-only";
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConnectLivemode, stripeConnect, webBaseUrl } from "@/lib/stripe-connect";
import { connectedAccountRow } from "@/lib/tickets/connect-status";
import { planFor } from "./plans";
import type { PaidTier } from "./plans";
import { ChatInputError } from "./runtime";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_ACCOUNT_ID = "0d50edc5-8db4-4831-8364-9c88026fc8f0"; // as in /api/app-support
const GRACE_MS = 24 * 3600_000;
const RESYNC_MS = 3600_000;

interface SubscriptionRow {
  id: string; wallet: string; tier: PaidTier; amount_cents: number; status: "pending" | "active" | "ended" | "expired";
  stripe_account_id: string | null; stripe_checkout_session_id: string | null; stripe_subscription_id: string | null;
  current_period_end: string | null; cancel_at_period_end: boolean; synced_at: string | null;
}

export interface CurrentPlan { tier: PaidTier; renewsAt: string | null; cancelled: boolean }

async function setting(admin: SupabaseClient, key: string): Promise<string | null> {
  const { data } = await admin.from("app_settings").select("value").eq("key", key).maybeSingle();
  return ((data as { value: string | null } | null)?.value ?? "").trim() || null;
}

/** app_settings.chat_plans_enabled: 'true' = everyone, else a comma list of wallets; missing = off. */
export async function plansEnabled(wallet: string): Promise<boolean> {
  const value = await setting(createAdminClient(), "chat_plans_enabled");
  if (!value) return false;
  return value === "true" || value.split(",").some((w) => w.trim().toLowerCase() === wallet.toLowerCase());
}

async function activeRow(admin: SupabaseClient, wallet: string): Promise<SubscriptionRow | null> {
  const { data, error } = await admin.from("chat_subscriptions").select("*").eq("wallet", wallet).eq("status", "active").maybeSingle();
  if (error) throw new Error(`[chat/subscriptions] read: ${error.message}`);
  return data as SubscriptionRow | null;
}

export async function currentPlan(wallet: string): Promise<CurrentPlan | null> {
  const row = await activeRow(createAdminClient(), wallet);
  return row ? { tier: row.tier, renewsAt: row.current_period_end, cancelled: row.cancel_at_period_end } : null;
}

export async function startPlanCheckout(wallet: string, tier: unknown): Promise<{ url: string; id: string }> {
  const plan = planFor(tier);
  if (!plan) throw new ChatInputError("bad_request", "Diesen Plan gibt es nicht.");
  if (!(await plansEnabled(wallet))) throw new ChatInputError("not_available", "Die Pläne sind bald verfügbar.", 409);
  const admin = createAdminClient();
  if (await activeRow(admin, wallet)) {
    throw new ChatInputError("conflict", "Du hast schon einen Plan. Zum Wechseln kündige ihn bitte zuerst.", 409);
  }
  const connected = await connectedAccountRow(admin, (await setting(admin, "app_support_account_id")) ?? DEFAULT_ACCOUNT_ID);
  if (!connected?.charges_enabled) throw new ChatInputError("unavailable", "Zahlungen sind gerade nicht möglich. Bitte versuche es später erneut.", 503);
  const stripeAccount = connected.stripe_account_id;

  // An earlier checkout left open must not be payable next to this one.
  const { data: open } = await admin.from("chat_subscriptions").select("id, stripe_checkout_session_id, stripe_account_id")
    .eq("wallet", wallet).eq("status", "pending");
  for (const o of (open ?? []) as Pick<SubscriptionRow, "id" | "stripe_checkout_session_id" | "stripe_account_id">[]) {
    if (await settlePlan(o.id)) throw new ChatInputError("conflict", "Dein Plan ist schon aktiv.", 409);
    if (o.stripe_checkout_session_id && o.stripe_account_id) {
      await stripeConnect.checkout.sessions.expire(o.stripe_checkout_session_id, undefined, { stripeAccount: o.stripe_account_id }).catch(() => null);
    }
    await admin.from("chat_subscriptions").update({ status: "expired" }).eq("id", o.id).eq("status", "pending");
  }

  const { data: row, error } = await admin.from("chat_subscriptions")
    .insert({ wallet, tier: plan.tier, amount_cents: plan.priceCents }).select("id").single();
  if (error || !row) throw new Error(`[chat/subscriptions] insert: ${error?.message}`);
  const id = (row as { id: string }).id;
  const ret = (cancelled: boolean) => `${webBaseUrl()}/chat-plan/danke?id=${id}${cancelled ? "&cancelled=true" : ""}`;
  const description = "Monatlich, jederzeit in der App kündbar";
  const metadata = { kind: "chat_plan", subscription_row: id, tier: plan.tier };
  try {
    const session = await stripeConnect.checkout.sessions.create({
      mode: "subscription", locale: "de", payment_method_types: ["card"],
      line_items: [{
        quantity: 1,
        price_data: {
          currency: "eur", unit_amount: plan.priceCents, recurring: { interval: "month" },
          product_data: { name: `KI-Assistent ${plan.name}`, description },
        },
      }],
      subscription_data: { description: `KI-Assistent ${plan.name}`, metadata },
      metadata, client_reference_id: id, success_url: ret(false), cancel_url: ret(true),
    }, { stripeAccount });
    const { error: upErr } = await admin.from("chat_subscriptions")
      .update({ stripe_checkout_session_id: session.id, stripe_account_id: stripeAccount, livemode: isConnectLivemode() }).eq("id", id);
    if (upErr || !session.url) throw new Error(upErr?.message ?? "no checkout url");
    return { url: session.url, id };
  } catch (err) {
    await admin.from("chat_subscriptions").update({ status: "expired" }).eq("id", id);
    console.error("[chat/subscriptions] checkout", err);
    throw new ChatInputError("stripe", "Die Zahlung konnte nicht gestartet werden. Bitte versuche es erneut.", 502);
  }
}

/** Newer Stripe API versions keep the period on the item, older ones on the subscription. */
export function periodOf(sub: Stripe.Subscription): { start: Date; end: Date } | null {
  const legacy = sub as unknown as { current_period_start?: number; current_period_end?: number };
  const item = sub.items?.data?.[0];
  const start = item?.current_period_start ?? legacy.current_period_start;
  const end = item?.current_period_end ?? legacy.current_period_end;
  return start && end ? { start: new Date(start * 1000), end: new Date(end * 1000) } : null;
}

/** Mirrors the Stripe subscription of a row. Returns whether the plan is paid right now. */
async function syncRow(admin: SupabaseClient, row: SubscriptionRow, subscriptionId: string): Promise<boolean> {
  const sub = await stripeConnect.subscriptions.retrieve(subscriptionId, undefined, { stripeAccount: row.stripe_account_id! });
  const period = periodOf(sub);
  const paid = sub.status === "active" && !!period;
  const ended = ["canceled", "unpaid", "incomplete_expired"].includes(sub.status);
  const { error } = await admin.from("chat_subscriptions").update({
    status: ended ? "ended" : paid ? "active" : row.status,
    stripe_subscription_id: sub.id,
    current_period_end: period?.end.toISOString() ?? row.current_period_end,
    cancel_at_period_end: sub.cancel_at_period_end || Boolean(sub.cancel_at),
    synced_at: new Date().toISOString(),
  }).eq("id", row.id);
  if (error) throw new Error(`[chat/subscriptions] sync: ${error.message}`);
  if (paid) {
    const { error: entErr } = await admin.from("chat_entitlements").upsert({
      wallet: row.wallet, tier: row.tier, source: "stripe",
      period_start: period!.start.toISOString(), expires_at: new Date(period!.end.getTime() + GRACE_MS).toISOString(),
    });
    if (entErr) throw new Error(`[chat/subscriptions] entitlement: ${entErr.message}`);
  }
  return paid;
}

/**
 * Activates a paid checkout (return page, app and webhook all call it; repeating it is harmless).
 * Everything is read back from Stripe for the session the row was created with.
 */
export async function settlePlan(id: string, wallet?: string): Promise<boolean> {
  if (!UUID_RE.test(id)) return false;
  const admin = createAdminClient();
  const { data } = await admin.from("chat_subscriptions").select("*").eq("id", id).maybeSingle();
  const row = data as SubscriptionRow | null;
  if (!row || (wallet && row.wallet !== wallet)) return false;
  if (row.status === "active") return true;
  if (row.status !== "pending" || !row.stripe_checkout_session_id || !row.stripe_account_id) return false;
  const session = await stripeConnect.checkout.sessions.retrieve(row.stripe_checkout_session_id, undefined, { stripeAccount: row.stripe_account_id });
  if (session.payment_status !== "paid" || session.amount_total !== row.amount_cents) return false;
  const sub = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
  return sub ? syncRow(admin, row, sub) : false;
}

/** Called when a Stripe entitlement ran out: renewed in the meantime? At most once an hour per person. */
export async function renewIfPaid(wallet: string, now: Date = new Date()): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const row = await activeRow(admin, wallet);
    if (!row?.stripe_subscription_id || !row.stripe_account_id) return false;
    if (row.synced_at && now.getTime() - new Date(row.synced_at).getTime() < RESYNC_MS) return false;
    return await syncRow(admin, row, row.stripe_subscription_id);
  } catch (err) {
    console.error("[chat/subscriptions] renew", err);
    return false;
  }
}

/** Ends the plan at the end of the paid month. */
export async function cancelPlan(wallet: string): Promise<CurrentPlan> {
  const admin = createAdminClient();
  const row = await activeRow(admin, wallet);
  if (!row?.stripe_subscription_id || !row.stripe_account_id) throw new ChatInputError("not_found", "Du hast keinen laufenden Plan.", 404);
  await stripeConnect.subscriptions.update(row.stripe_subscription_id, { cancel_at_period_end: true }, { stripeAccount: row.stripe_account_id });
  await syncRow(admin, row, row.stripe_subscription_id);
  return { tier: row.tier, renewsAt: row.current_period_end, cancelled: true };
}
