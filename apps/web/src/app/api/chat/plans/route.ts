import { NextResponse } from "next/server";
import { CHAT_PLANS } from "@/lib/chat/plans";
import { currentPlan, plansEnabled } from "@/lib/chat/subscriptions";
import { handleError, requireWallet, unauthorized } from "../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/chat/plans — the paid plans, whether this person can buy one, and the running plan. */
export async function GET(request: Request) {
  try {
    const wallet = await requireWallet(request);
    if (!wallet) return unauthorized();
    const [enabled, current] = await Promise.all([plansEnabled(wallet), currentPlan(wallet)]);
    return NextResponse.json({
      enabled, current,
      plans: CHAT_PLANS.map(({ tier, name, priceCents, features }) => ({ tier, name, priceCents, features })),
    });
  } catch (err) {
    return handleError(err, "plans");
  }
}
