import { NextResponse } from "next/server";
import { startPlanCheckout } from "@/lib/chat/subscriptions";
import { handleError, readJson, requireWallet, unauthorized } from "../../_lib/http";

export const runtime = "nodejs";
export const maxDuration = 30;

/** POST /api/chat/plans/checkout {tier} → { url, id } Stripe Checkout. */
export async function POST(request: Request) {
  try {
    const wallet = await requireWallet(request);
    if (!wallet) return unauthorized();
    return NextResponse.json(await startPlanCheckout(wallet, (await readJson(request))?.tier));
  } catch (err) {
    return handleError(err, "plans/checkout");
  }
}
