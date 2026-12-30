import { NextResponse } from "next/server";
import { AgentKeyError, confirmAgentKey, endAgentKey, getAgentKey, prepareAgentKey } from "@/lib/chat/agent/keys";
import { isUuid } from "@/lib/chat/store";
import { badRequest, handleError, jsonError, notFound, readJson, requireWallet, unauthorized } from "../../../../_lib/http";

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

function fail(err: unknown) {
  return err instanceof AgentKeyError ? jsonError(err.status, err.code, err.message) : handleError(err, "agent/agents/:id/key");
}

/** GET /api/chat/agent/agents/:id/key — may this agent publish for the person with its own key? */
export async function GET(request: Request, { params }: Params) {
  const wallet = await requireWallet(request);
  if (!wallet) return unauthorized();
  const { id } = await params;
  if (!isUuid(id)) return notFound("Der Agent");
  try {
    return NextResponse.json(await getAgentKey(wallet, id));
  } catch (err) {
    return fail(err);
  }
}

/** POST — {action:"prepare"} → what to sign; {action:"grant", event} → the signed grant; {action:"end"}. */
export async function POST(request: Request, { params }: Params) {
  const wallet = await requireWallet(request);
  if (!wallet) return unauthorized();
  const { id } = await params;
  if (!isUuid(id)) return notFound("Der Agent");
  const input = await readJson(request);
  try {
    if (input?.action === "prepare") return NextResponse.json(await prepareAgentKey(wallet, id));
    if (input?.action === "grant") return NextResponse.json(await confirmAgentKey(wallet, id, input.event));
    if (input?.action === "end") return NextResponse.json(await endAgentKey(wallet, id));
    return badRequest("Ungültige Anfrage.");
  } catch (err) {
    return fail(err);
  }
}
