import { NextResponse } from "next/server";
import { beginMcpOAuth, mcpReturnUrl, publicOrigin } from "@/lib/chat/harness/connectors/mcp-oauth";
import { mcpServiceById, normalizeMcpUrl } from "@/lib/chat/harness/connectors/mcp-services";
import { MAX_CONNECTORS, listConnectors } from "@/lib/chat/harness/connectors/store";
import { FetchUrlError } from "@/lib/chat/harness/packs/web";
import { badRequest, handleError, readJson, requireWallet, unauthorized } from "../../../_lib/http";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** POST /api/chat/connectors/mcp/start — { service } or { name, url }, plus { return } → { url } of the sign-in page. */
export async function POST(request: Request) {
  const wallet = await requireWallet(request);
  if (!wallet) return unauthorized();
  const body = await readJson(request);
  if (!body) return badRequest("Ungültige Anfrage.");
  const service = body.service === undefined ? null : mcpServiceById(body.service);
  if (body.service !== undefined && !service) return badRequest("Diesen Dienst gibt es hier nicht.");
  const name = service?.name ?? (typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "");
  const url = service?.url ?? (typeof body.url === "string" ? body.url.trim() : "");
  if (name.length < 1 || name.length > 60) return badRequest("Bitte gib einen Namen (1–60 Zeichen) ein.");
  if (!url) return badRequest("Bitte gib die Adresse des MCP-Servers ein.");
  try {
    const others = (await listConnectors(wallet)).filter((c) => !c.url || normalizeMcpUrl(c.url) !== normalizeMcpUrl(url));
    if (others.length >= MAX_CONNECTORS) return badRequest(`Höchstens ${MAX_CONNECTORS} Verbindungen. Trenne zuerst eine andere.`);
    const signInUrl = await beginMcpOAuth({
      wallet, name, url, scope: service?.scope, origin: publicOrigin(request.url),
      returnUrl: mcpReturnUrl(typeof body.return === "string" ? body.return : null),
    });
    return NextResponse.json({ url: signInUrl });
  } catch (err) {
    if (err instanceof FetchUrlError) return badRequest(err.message);
    return handleError(err, "connectors/mcp/start");
  }
}
