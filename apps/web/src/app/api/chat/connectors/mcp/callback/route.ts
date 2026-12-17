import { DEFAULT_RETURN_URL, withQuery } from "@/lib/chat/harness/connectors/google";
import { openMcpState } from "@/lib/chat/harness/connectors/mcp-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function back(url: string, params: Record<string, string>): Response {
  return new Response(null, {
    status: 302,
    headers: { Location: withQuery(url, params), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}

/**
 * GET /api/chat/connectors/mcp/callback?code&state — the service redirects here after sign-in.
 * Passes code + state on to the app, which finishes the link with its own session (mcp/complete).
 * Both are useless elsewhere: the PKCE verifier is sealed inside the state.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const state = params.get("state") ?? "";
  const pending = openMcpState(state);
  if (!pending) return back(DEFAULT_RETURN_URL, { mcp: "error" });
  const error = params.get("error");
  if (error) return back(pending.returnUrl, { mcp: error === "access_denied" ? "cancelled" : "error" });
  const iss = params.get("iss");
  const code = params.get("code");
  // RFC 9207: the answer must come from the server this sign-in was started with.
  if (!code || (iss && iss.replace(/\/+$/, "") !== pending.metadata.issuer.replace(/\/+$/, ""))) return back(pending.returnUrl, { mcp: "error" });
  return back(pending.returnUrl, { mcp: "ready", code, state });
}
