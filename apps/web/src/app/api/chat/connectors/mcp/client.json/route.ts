import { NextResponse } from "next/server";
import { mcpClientDocumentUrl, mcpClientMetadata, publicOrigin } from "@/lib/chat/harness/connectors/mcp-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/chat/connectors/mcp/client.json — public client metadata document (its URL is the client_id). */
export async function GET(request: Request) {
  const origin = publicOrigin(request.url);
  return NextResponse.json(
    { client_id: mcpClientDocumentUrl(origin), ...mcpClientMetadata(origin) },
    { headers: { "Cache-Control": "public, max-age=3600" } },
  );
}
