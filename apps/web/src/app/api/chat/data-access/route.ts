import { NextResponse } from "next/server";
import { DataAccessError, getDataAccess, parseKey, restoreAccess, setOwnCopy, withdrawAccess } from "@/lib/chat/data-access";
import { badRequest, handleError, jsonError, readJson, requireWallet, unauthorized } from "../_lib/http";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** GET /api/chat/data-access → {available, state, withdrawnAt, ownCopy}: may the server open this person's data? */
export async function GET(request: Request) {
  const wallet = await requireWallet(request);
  if (!wallet) return unauthorized();
  try {
    return NextResponse.json(await getDataAccess(wallet));
  } catch (err) {
    return handleError(err, "data-access");
  }
}

/**
 * POST /api/chat/data-access → the new state.
 *   {action: "own_copy", pubkey}  lock the person's copy of the key to the Nostr key on their device
 *   {action: "withdraw", key}     delete the server's copy; `key` (opened on the device) is the proof
 *   {action: "restore", key}      give the server its copy back
 */
export async function POST(request: Request) {
  const wallet = await requireWallet(request);
  if (!wallet) return unauthorized();
  const body = await readJson(request);
  if (!body) return badRequest("Ungültige Anfrage.");
  try {
    if (body.action === "own_copy") {
      if (typeof body.pubkey !== "string" || !/^[0-9a-f]{64}$/.test(body.pubkey)) return badRequest("Ungültiger Schlüssel.");
      return NextResponse.json(await setOwnCopy(wallet, body.pubkey));
    }
    if (body.action === "withdraw" || body.action === "restore") {
      const key = parseKey(body.key);
      if (!key) return badRequest("Ungültiger Schlüssel.");
      return NextResponse.json(await (body.action === "withdraw" ? withdrawAccess : restoreAccess)(wallet, key));
    }
    return badRequest("Unbekannte Aktion.");
  } catch (err) {
    if (err instanceof DataAccessError) return jsonError(err.status, err.code, err.message);
    return handleError(err, "data-access");
  }
}
