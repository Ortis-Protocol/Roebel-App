import { NextResponse } from "next/server";
import { SubscriptionError, setCancelAtPeriodEnd, startSubscriptionCheckout, subscriptionState } from "@/lib/chat/subscription";
import { handleError, jsonError, readJson, requireWallet, unauthorized } from "../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(err: unknown) {
  if (err instanceof SubscriptionError) return jsonError(err.status, err.code, err.message);
  return handleError(err, "subscription");
}

/** GET — plans, the wallet's tier and its running subscription (read from Stripe, no webhook needed). */
export async function GET(request: Request) {
  try {
    const wallet = await requireWallet(request);
    if (!wallet) return unauthorized();
    return NextResponse.json(await subscriptionState(wallet), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err);
  }
}

/** POST { plan: "plus" | "pro" | "ultra" } → { url, id } Stripe Checkout for a monthly subscription. */
export async function POST(request: Request) {
  try {
    const wallet = await requireWallet(request);
    if (!wallet) return unauthorized();
    const body = await readJson(request);
    return NextResponse.json(await startSubscriptionCheckout(wallet, body?.plan));
  } catch (err) {
    return fail(err);
  }
}

/** DELETE — cancel at the end of the paid month. `?resume=true` takes the cancellation back. */
export async function DELETE(request: Request) {
  try {
    const wallet = await requireWallet(request);
    if (!wallet) return unauthorized();
    const resume = new URL(request.url).searchParams.get("resume") === "true";
    return NextResponse.json({ subscription: await setCancelAtPeriodEnd(wallet, !resume) });
  } catch (err) {
    return fail(err);
  }
}
