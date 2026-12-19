// Paid AI plans for the chat. Pure data + helpers (no I/O) so the app, the routes and the tests
// agree on one list. Prices are monthly, in cents, incl. everything the buyer pays.
import type { ChatTier } from "./types";

export type ChatPlanId = "plus" | "pro" | "ultra";

export type ChatPlan = { id: ChatPlanId; name: string; priceCents: number; tier: ChatTier };

export const CHAT_PLANS: ChatPlan[] = [
  { id: "plus", name: "Plus", priceCents: 500, tier: "plus" },
  { id: "pro", name: "Pro", priceCents: 1500, tier: "pro" },
  { id: "ultra", name: "Ultra", priceCents: 2500, tier: "ultra" },
];

export function chatPlan(id: unknown): ChatPlan | null {
  return CHAT_PLANS.find((p) => p.id === id) ?? null;
}

/** Days an entitlement outlives the paid period, so a renewal that books a little late does not lock anyone out. */
export const RENEWAL_GRACE_DAYS = 2;

export type StripeSubStatus = string;

/** Our row status for a Stripe subscription status. */
export function rowStatusFor(status: StripeSubStatus): "active" | "past_due" | "canceled" | "pending" {
  if (status === "active" || status === "trialing") return "active";
  if (status === "past_due") return "past_due";
  if (status === "incomplete") return "pending";
  return "canceled"; // canceled, unpaid, incomplete_expired, paused
}

/**
 * Until when a subscription entitles its plan. Active: the paid period plus a short grace.
 * Past due: the paid period only. Anything else: no longer (null).
 */
export function entitledUntil(rowStatus: string, periodEnd: Date | null): Date | null {
  if (!periodEnd) return null;
  if (rowStatus === "active") return new Date(periodEnd.getTime() + RENEWAL_GRACE_DAYS * 86_400_000);
  if (rowStatus === "past_due") return periodEnd;
  return null;
}
