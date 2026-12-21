import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { jsonOk, jsonFail } from "@/lib/signed-request/verify";
import { sharedLimiters } from "@/lib/rate-limit/server";
import { HOUR_MS, takeAll } from "@/lib/rate-limit";
import { parseSupport } from "@/lib/org-campaigns";
import { CampaignError, startSupportCheckout } from "@/lib/org-campaigns-server";

export const dynamic = "force-dynamic";
const limiters = sharedLimiters([{ name: "org-campaign-ip", limit: 20, windowMs: HOUR_MS }]);

function clientIp(req: NextRequest): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
}

// POST (public, no login) { campaign_id, amount_cents 100–100000, display_name?, show_name, message?, app? }
//   → { url, support_id }. Supporters often come from a shared link and have no app account.
// The receiver, the title and the fee come from our rows; the client only picks the amount.
export async function POST(request: NextRequest) {
  if (!(await takeAll(limiters, clientIp(request)))) return jsonFail(429, "RATE_LIMITED", "Zu viele Versuche. Bitte später erneut.");
  const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const parsed = parseSupport(b);
  if (!parsed.ok) return jsonFail(400, "BAD_REQUEST", parsed.message);
  try {
    return jsonOk(await startSupportCheckout(createAdminClient(), String(b.campaign_id ?? ""), parsed.value, {
      app: b.app === true, wallet: null,
    }));
  } catch (err) {
    if (err instanceof CampaignError) return jsonFail(err.status, err.code, err.message);
    console.error("[org-campaigns/checkout]", err);
    return jsonFail(500, "ERROR", "Das hat nicht geklappt. Bitte versuche es erneut.");
  }
}
