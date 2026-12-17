import { NextResponse } from "next/server";
import { exchangeMcpCode, openMcpState } from "@/lib/chat/harness/connectors/mcp-oauth";
import { deleteOtherMcpConnectors, insertConnector, toPublic } from "@/lib/chat/harness/connectors/store";
import { badRequest, handleError, jsonError, readJson, requireWallet, unauthorized } from "../../../_lib/http";

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

/**
 * POST /api/chat/connectors/mcp/complete — { code, state } → { connector }. Only the wallet that
 * started the sign-in can finish it. The app then loads the tools via /:id/refresh.
 */
export async function POST(request: Request) {
  const wallet = await requireWallet(request);
  if (!wallet) return unauthorized();
  const body = await readJson(request);
  const pending = openMcpState(body?.state);
  if (!pending) return badRequest("Die Anmeldung ist abgelaufen. Bitte versuche es noch einmal.");
  if (pending.wallet !== wallet) return jsonError(403, "wrong_account", "Diese Anmeldung gehört zu einem anderen Konto.");
  if (typeof body?.code !== "string" || !body.code || body.code.length > 8_000) return badRequest("Die Anmeldung ist unvollständig.");
  try {
    let secret;
    try {
      secret = await exchangeMcpCode(pending, body.code);
    } catch (err) {
      console.error("[api/chat/connectors/mcp/complete] exchange", pending.server, err instanceof Error ? err.message.slice(0, 200) : err);
      return jsonError(502, "exchange_failed", `${pending.name} hat die Anmeldung nicht bestätigt. Bitte versuche es noch einmal.`);
    }
    const row = await insertConnector({ wallet, kind: "mcp", name: pending.name, url: pending.url, secret });
    await deleteOtherMcpConnectors(wallet, pending.url, row.id);
    return NextResponse.json({ connector: toPublic(row) });
  } catch (err) {
    return handleError(err, "connectors/mcp/complete");
  }
}
