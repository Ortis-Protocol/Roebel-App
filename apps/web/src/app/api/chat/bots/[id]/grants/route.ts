import { NextResponse } from "next/server";
import { badRequest, readJson, requireWallet, unauthorized } from "../../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "Immer erlauben" is gone: every action that leaves the chat asks each time. The route only
 * answers app versions that still show the switches.
 */
export async function GET(request: Request) {
  if (!(await requireWallet(request))) return unauthorized();
  return NextResponse.json({ tools: [], available: [] });
}

export async function PUT(request: Request) {
  if (!(await requireWallet(request))) return unauthorized();
  const body = await readJson(request);
  if (!Array.isArray(body?.tools) || body.tools.length) {
    return badRequest("Mecky fragt jetzt immer nach, bevor etwas rausgeht.");
  }
  return NextResponse.json({ tools: [], available: [] });
}
