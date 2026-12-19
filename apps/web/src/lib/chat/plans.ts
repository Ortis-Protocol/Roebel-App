// The paid chat plans. Pure: prices, limits and how a month's budget ends. One answer on the Claude route
// costs about 0.055 USD, so every plan has a monthly cost budget below its net price: a plan never loses money.
import { DAILY_TOKEN_LIMITS, quotaState } from "./quota";
import type { ChatTier } from "./types";

export type PaidTier = Exclude<ChatTier, "free">;

export interface ChatPlan {
  tier: PaidTier;
  name: string;
  priceCents: number;
  /** Platform cost per paid month in micro-USD; after that the free daily limit applies. */
  monthlyBudgetMicros: number;
  features: string[];
}

export const CHAT_PLANS: readonly ChatPlan[] = [
  {
    tier: "start", name: "Start", priceCents: 500, monthlyBudgetMicros: 4_500_000,
    features: ["4-mal so viel am Tag wie kostenlos", "Rund 80 ausführliche Antworten im Monat", "Bis zu 15 Bilder am Tag"],
  },
  {
    tier: "plus", name: "Plus", priceCents: 1500, monthlyBudgetMicros: 13_500_000,
    features: ["10-mal so viel am Tag wie kostenlos", "Rund 240 ausführliche Antworten im Monat", "Bis zu 30 Bilder am Tag"],
  },
  {
    tier: "ultra", name: "Ultra", priceCents: 2500, monthlyBudgetMicros: 22_500_000,
    features: ["40-mal so viel am Tag wie kostenlos", "Rund 400 ausführliche Antworten im Monat", "Bis zu 100 Bilder am Tag"],
  },
];

export function planFor(tier: unknown): ChatPlan | null {
  return CHAT_PLANS.find((p) => p.tier === tier) ?? null;
}

/** Today's quota; a used-up monthly budget falls back to the free daily limit, never below it. */
export function planQuota(usedToday: number, tier: ChatTier, monthCostMicros: number) {
  const plan = planFor(tier);
  const monthExceeded = Boolean(plan && monthCostMicros >= plan.monthlyBudgetMicros);
  const state = quotaState(usedToday, monthExceeded ? "free" : tier);
  return { ...state, monthExceeded };
}

/** The store shows "4-mal so viel"; keep the claim true when limits change. */
export function dailyFactor(tier: PaidTier): number {
  return DAILY_TOKEN_LIMITS[tier] / DAILY_TOKEN_LIMITS.free;
}
