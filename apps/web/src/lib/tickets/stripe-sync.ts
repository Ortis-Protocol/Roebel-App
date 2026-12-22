import type { SupabaseClient } from "@supabase/supabase-js";
import { stripeConnect } from "@/lib/stripe-connect";
import { settleOrder } from "./settle";

export type StripeOrderRow = {
  id: string; status: string; rail: string; amount_cents: number; created_at: string;
  stripe_account_id: string | null; stripe_checkout_session_id: string | null;
};

export const STRIPE_ORDER_COLUMNS = "id, status, rail, amount_cents, created_at, stripe_account_id, stripe_checkout_session_id";

/** An expired order is only re-checked this long: a late payment shows up within minutes, not days. */
const LATE_CHECK_MS = 48 * 60 * 60 * 1000;

type SessionLike = {
  id: string; status: string | null; payment_status: string; amount_total: number | null;
  client_reference_id: string | null; metadata: Record<string, string> | null;
};

export type StripeSyncOutcome = "paid" | "closed" | "open" | "mismatch" | "skipped";

/** Whether the order-status route should ask Stripe about this order at all. */
export function needsStripeSync(order: StripeOrderRow, now = Date.now()): boolean {
  if (order.rail === "mollie" || order.rail === "free") return false;
  if (!order.stripe_checkout_session_id || !order.stripe_account_id) return false;
  if (order.status === "pending") return true;
  return order.status === "expired" && now - new Date(order.created_at).getTime() < LATE_CHECK_MS;
}

/**
 * What a Checkout Session means for the order it was created for. Same binding as the webhook:
 * the session must be the one stored on the order, name this order and cover its amount.
 */
export function stripeSessionOutcome(order: StripeOrderRow, s: SessionLike): Exclude<StripeSyncOutcome, "skipped"> {
  const names = s.metadata?.order_id ?? s.client_reference_id ?? "";
  if (s.id !== order.stripe_checkout_session_id || names !== order.id) return "mismatch";
  if (s.payment_status === "paid") return (s.amount_total ?? 0) >= order.amount_cents ? "paid" : "mismatch";
  return s.status === "expired" ? "closed" : "open";
}

/**
 * Bring one Stripe ticket order in line with its Checkout Session, without waiting for the
 * webhook. The session is fetched by the id and connected account stored on OUR order row, so a
 * paid answer is proof that this order's money moved — that is why an order whose 35-minute hold
 * already ran out is still settled (allowLate), exactly as the webhook does.
 */
export async function syncStripeTicketOrder(admin: SupabaseClient, order: StripeOrderRow): Promise<StripeSyncOutcome> {
  if (!needsStripeSync(order)) return "skipped";
  const session = await stripeConnect.checkout.sessions.retrieve(
    order.stripe_checkout_session_id!, {}, { stripeAccount: order.stripe_account_id! },
  );
  const outcome = stripeSessionOutcome(order, session as unknown as SessionLike);
  if (outcome === "paid") {
    await settleOrder(admin, order.id, {
      paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null,
      sessionId: session.id,
      allowLate: true,
    });
  } else if (outcome === "closed") {
    await admin.from("ticket_orders").update({ status: "expired" }).eq("id", order.id).eq("status", "pending");
  } else if (outcome === "mismatch") {
    console.error("[tickets/stripe-sync] session does not match the order — no tickets minted", { order_id: order.id, session_id: session.id });
  }
  return outcome;
}
