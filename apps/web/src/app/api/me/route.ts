import { bearerToken, verifySessionToken } from "@/lib/chat/session";
import { isPrivateAction, PrivateError, runPrivateAction } from "@/lib/private/core";
import { supabasePrivateStore } from "@/lib/private/store";
import { MINUTE_MS, takeAll } from "@/lib/rate-limit";
import { sharedLimiters } from "@/lib/rate-limit/server";
import { jsonFail, jsonOk } from "@/lib/signed-request/verify";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sendLimiters = sharedLimiters([
  { name: "dm-send-burst", limit: 10, windowMs: 10_000 },
  { name: "dm-send", limit: 60, windowMs: 5 * MINUTE_MS },
]);
const openLimiters = sharedLimiters([{ name: "dm-open", limit: 60, windowMs: 60 * MINUTE_MS }]);

// POST { action, … } with the 30-day session from /api/chat/session (`Authorization: Bearer <token>`).
// A person's own contact data, direct messages and notifications; see lib/private/core.ts for the actions.
export async function POST(request: Request) {
  const wallet = await verifySessionToken(bearerToken(request.headers.get("authorization")));
  if (!wallet) return noStore(jsonFail(401, "SESSION_INVALID", "Bitte melde dich erneut an."));
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed;
  } catch {
    return noStore(jsonFail(400, "BAD_REQUEST", "Ungültige Anfrage."));
  }
  const { action } = body;
  if (!isPrivateAction(action)) return noStore(jsonFail(400, "UNKNOWN_ACTION", "Unbekannte Aktion."));
  try {
    const limiters = action === "send" ? sendLimiters : action === "conversation_open" ? openLimiters : null;
    if (limiters && !(await takeAll(limiters, wallet))) {
      return noStore(jsonFail(429, "RATE_LIMITED", "Das ging zu schnell. Bitte warte einen Moment."));
    }
    return noStore(jsonOk(await runPrivateAction(supabasePrivateStore(createAdminClient()), wallet, action, body)));
  } catch (err) {
    if (err instanceof PrivateError) return noStore(jsonFail(err.status, err.code, err.message));
    console.error("[me]", action, err instanceof Error ? err.message : err);
    return noStore(jsonFail(500, "INTERNAL", "Da ist etwas schiefgelaufen. Bitte versuche es noch einmal."));
  }
}

function noStore<T extends Response>(res: T): T {
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
