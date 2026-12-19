import { NextResponse } from "next/server";
import { settlePlan } from "@/lib/chat/subscriptions";
import { handleError, readJson, requireWallet, unauthorized } from "../../_lib/http";

export const runtime = "nodejs";

/** POST /api/chat/plans/confirm {id} → { active } after Checkout, without waiting for the webhook. */
export async function POST(request: Request) {
  try {
    const wallet = await requireWallet(request);
    if (!wallet) return unauthorized();
    const id = (await readJson(request))?.id;
    return NextResponse.json({ active: typeof id === "string" && (await settlePlan(id, wallet)) });
  } catch (err) {
    return handleError(err, "plans/confirm");
  }
}
