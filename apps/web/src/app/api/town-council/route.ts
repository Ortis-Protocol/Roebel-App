import { isPlaceAgentsEnabled } from "@/lib/chat/harness/place-flags";
import { bearerToken, verifySessionToken } from "@/lib/chat/session";
import { MINUTE_MS, takeAll } from "@/lib/rate-limit";
import { sharedLimiters } from "@/lib/rate-limit/server";
import { jsonFail, jsonOk } from "@/lib/signed-request/verify";
import { loadTownCouncil } from "@/lib/stadtstack/council";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const limiters = sharedLimiters([{ name: "town-council", limit: 20, windowMs: 10 * MINUTE_MS }]);

// POST { ags } with the 30-day session from /api/chat/session (`Authorization: Bearer <token>`).
// Council data stays behind place_agents_council_enabled until Stadtstack's team has decided STAD-107.
export async function POST(request: Request) {
  const wallet = await verifySessionToken(bearerToken(request.headers.get("authorization")));
  if (!wallet) return noStore(jsonFail(401, "SESSION_INVALID", "Bitte melde dich erneut an."));
  const body = (await request.json().catch(() => null)) as { ags?: unknown } | null;
  const ags = body?.ags;
  if (typeof ags !== "string" || !/^\d{8}$/.test(ags)) return noStore(jsonFail(400, "BAD_REQUEST", "Ungültiger Ort."));
  try {
    if (!(await isPlaceAgentsEnabled(createAdminClient(), "place_agents_council_enabled", wallet))) {
      return noStore(jsonFail(403, "FEATURE_OFF", "Ratsdaten sind noch nicht freigeschaltet."));
    }
    if (!(await takeAll(limiters, wallet))) {
      return noStore(jsonFail(429, "RATE_LIMITED", "Das ging zu schnell. Bitte warte einen Moment."));
    }
    const result = await loadTownCouncil(ags);
    if (result.ok) return noStore(jsonOk(result.data));
    return noStore(
      result.reason === "busy"
        ? jsonFail(429, "BUSY", "Die Ratsdaten sind gerade ausgelastet. Bitte versuche es gleich noch einmal.")
        : jsonFail(502, "UNAVAILABLE", "Die Ratsdaten sind gerade nicht abrufbar."),
    );
  } catch (err) {
    console.error("[town-council]", err instanceof Error ? err.message : err);
    return noStore(jsonFail(500, "INTERNAL", "Da ist etwas schiefgelaufen. Bitte versuche es noch einmal."));
  }
}

function noStore<T extends Response>(res: T): T {
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
