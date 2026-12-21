// Mitgliedsbeiträge: rules shared by /api/org-members and the Stripe sync. Pure functions only
// (tested with node:test). The Stripe calls live in lib/org-dues-stripe.ts.

export type DuesInterval = "month" | "year";
export type DuesRowStatus = "pending" | "active" | "past_due" | "canceled" | "expired";

export const MIN_DUES_CENTS = 100;
export const MAX_DUES_CENTS = 100000;

export type DuesSettings = { dues_enabled: boolean; dues_amount_cents: number | null; dues_interval: DuesInterval };

export function duesFromRow(row: Record<string, unknown> | null | undefined): DuesSettings {
  const amount = Number(row?.dues_amount_cents);
  return {
    dues_enabled: row?.dues_enabled === true && Number.isInteger(amount) && amount >= MIN_DUES_CENTS,
    dues_amount_cents: Number.isInteger(amount) && amount > 0 ? amount : null,
    dues_interval: row?.dues_interval === "month" ? "month" : "year",
  };
}

/** Validates the dues part of the admin's settings form. */
export function parseDues(input: Record<string, unknown>): { ok: true; value: DuesSettings } | { ok: false; message: string } {
  const enabled = input.dues_enabled === true;
  const interval: DuesInterval = input.dues_interval === "month" ? "month" : "year";
  const raw = input.dues_amount_cents;
  const amount = raw === null || raw === undefined || raw === "" ? null : Number(raw);
  if (amount !== null && (!Number.isInteger(amount) || amount < MIN_DUES_CENTS || amount > MAX_DUES_CENTS)) {
    return { ok: false, message: "Der Beitrag muss zwischen 1 € und 1.000 € liegen." };
  }
  if (enabled && amount === null) return { ok: false, message: "Bitte gib die Höhe des Beitrags an." };
  return { ok: true, value: { dues_enabled: enabled, dues_amount_cents: amount, dues_interval: interval } };
}

/**
 * Stripe subscriptions take the platform fee as a percentage of each invoice. We turn our fee for
 * one payment (bps + fixed cents) into that percentage, rounded down to two decimals.
 */
export function duesFeePercent(amountCents: number, feeCents: number): number {
  if (amountCents <= 0 || feeCents <= 0) return 0;
  return Math.floor((feeCents / amountCents) * 10000) / 100;
}

type StripeSubStatus = "active" | "trialing" | "past_due" | "incomplete" | "incomplete_expired" | "canceled" | "unpaid" | "paused";

export function duesRowStatus(status: StripeSubStatus | string): DuesRowStatus {
  if (status === "active" || status === "trialing") return "active";
  if (status === "past_due" || status === "unpaid") return "past_due";
  if (status === "incomplete") return "pending";
  if (status === "incomplete_expired") return "expired";
  return "canceled";
}

/** Days after the period end in which a renewing subscription still counts as paid (SEPA takes a few days). */
export const DUES_GRACE_DAYS = 7;

export type DuesStanding = "paid" | "past_due" | "open";

/** What the member list shows for one member's dues. */
export function duesStanding(
  row: { status: string; current_period_end: string | null } | null, now: Date = new Date(),
): DuesStanding {
  if (!row) return "open";
  const end = row.current_period_end ? new Date(row.current_period_end).getTime() : 0;
  if (row.status === "active") return end + DUES_GRACE_DAYS * 86_400_000 >= now.getTime() ? "paid" : "past_due";
  if (row.status === "past_due") return "past_due";
  // Cancelled but already paid for the running period: still paid until it ends.
  if (row.status === "canceled" && end >= now.getTime()) return "paid";
  return "open";
}

/** The rows a member has can include old cancelled ones; the one that counts is the newest live one. */
export function currentDuesRow<T extends { status: string; created_at: string; current_period_end: string | null }>(
  rows: T[], now: Date = new Date(),
): T | null {
  const sorted = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return sorted.find((r) => r.status === "active" || r.status === "past_due")
    ?? sorted.find((r) => r.status === "canceled" && !!r.current_period_end && new Date(r.current_period_end) >= now)
    ?? sorted.find((r) => r.status === "pending")
    ?? null;
}

export function intervalLabel(interval: DuesInterval): string {
  return interval === "month" ? "im Monat" : "im Jahr";
}
