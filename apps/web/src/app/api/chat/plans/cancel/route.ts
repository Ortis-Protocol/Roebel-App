import { NextResponse } from "next/server";
import { cancelPlan } from "@/lib/chat/subscriptions";
import { handleError, requireWallet, unauthorized } from "../../_lib/http";

export const runtime = "nodejs";

/** POST /api/chat/plans/cancel → { current }: the plan ends with the paid month. */
export async function POST(request: Request) {
  try {
    const wallet = await requireWallet(request);
    if (!wallet) return unauthorized();
    return NextResponse.json({ current: await cancelPlan(wallet) });
  } catch (err) {
    return handleError(err, "plans/cancel");
  }
}
