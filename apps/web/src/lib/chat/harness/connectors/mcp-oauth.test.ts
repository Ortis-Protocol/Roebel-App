import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  beginMcpOAuth, chooseScope, exchangeMcpCode, mcpReturnUrl, needsRefresh, openMcpState, publicOrigin, refreshMcpTokens, sealMcpState,
} from "./mcp-oauth";
import { MCP_SERVICES, mcpServiceForUrl } from "./mcp-services";

const key = randomBytes(32);
const origin = "https://www.roebel.app";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

interface FakeOptions { registration?: "ok" | "refused" | "none"; cimd?: boolean; resource?: string }

function fakeService({ registration = "ok", cimd = false, resource = "https://mcp.example.com/mcp" }: FakeOptions = {}) {
  const calls: { url: string; body: string }[] = [];
  const fetchFn = async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? String(init.body) : "" });
    if (url.includes("oauth-protected-resource")) {
      return json({ resource, authorization_servers: ["https://auth.example.com"], scopes_supported: ["read", "write"] });
    }
    if (url.includes("oauth-authorization-server")) {
      return json({
        issuer: "https://auth.example.com", authorization_endpoint: "https://auth.example.com/authorize", token_endpoint: "https://auth.example.com/token",
        response_types_supported: ["code"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"],
        scopes_supported: ["read", "write", "offline_access"],
        ...(registration === "none" ? {} : { registration_endpoint: "https://auth.example.com/register" }),
        ...(cimd ? { client_id_metadata_document_supported: true } : {}),
      });
    }
    if (url.endsWith("/register")) {
      return registration === "ok"
        ? json({ ...JSON.parse(String(init?.body)), client_id: "client-1" }, 201)
        : json({ error: "invalid_redirect_uri", error_description: "not in allowlist" }, 400);
    }
    if (url.endsWith("/token")) return json({ access_token: "access-2", token_type: "Bearer", expires_in: 3600 });
    return new Response(null, { status: 404 });
  };
  return { fetchFn, calls };
}

const begin = (o: FakeOptions, extra: { scope?: string } = {}) => {
  const f = fakeService(o);
  return beginMcpOAuth({
    wallet: "0xabc", name: "Beispiel", url: "https://mcp.example.com/mcp", returnUrl: "roebel://x", origin, key, fetchFn: f.fetchFn, ...extra,
  }).then((url) => ({ url: new URL(url), calls: f.calls }));
};

test("begin: registers, uses PKCE and seals everything step 2 needs", async () => {
  const { url } = await begin({}, { scope: "read" });
  assert.equal(url.origin + url.pathname, "https://auth.example.com/authorize");
  assert.equal(url.searchParams.get("client_id"), "client-1");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("redirect_uri"), `${origin}/api/chat/connectors/mcp/callback`);
  assert.equal(url.searchParams.get("resource"), "https://mcp.example.com/mcp");
  assert.equal(url.searchParams.get("scope"), "read offline_access");
  const p = openMcpState(url.searchParams.get("state"), Date.now(), key);
  assert.equal(p?.wallet, "0xabc");
  assert.ok(p && !url.toString().includes(p.verifier), "verifier never appears in the address");
});

test("begin: falls back to the client metadata document, else explains the refusal", async () => {
  for (const registration of ["none", "refused"] as const) {
    const { url } = await begin({ registration, cimd: true });
    assert.equal(url.searchParams.get("client_id"), `${origin}/api/chat/connectors/mcp/client.json`);
  }
  await assert.rejects(begin({ registration: "refused" }), /Beispiel lässt neue Apps noch nicht zu/);
});

test("begin: refuses a resource on another host", async () => {
  await assert.rejects(begin({ resource: "https://evil.example.org/mcp" }), /fremde Adresse/);
});

test("state: expires, rejects tampering and foreign keys", () => {
  const base = { wallet: "0xabc", returnUrl: "roebel://x", name: "n", url: "https://a.de", verifier: "v", redirectUri: "r", server: "s", metadata: {} as never, client: { client_id: "c" } };
  const s = sealMcpState(base, 1000, key);
  assert.match(s, /^[A-Za-z0-9_-]+$/);
  assert.equal(openMcpState(s, 2000, key)?.wallet, "0xabc");
  assert.equal(openMcpState(s, 1000 + 16 * 60_000, key), null);
  assert.equal(openMcpState(s, 2000, randomBytes(32)), null);
  assert.equal(openMcpState(`A${s.slice(1)}x`, 2000, key), null);
  assert.equal(openMcpState(undefined, 2000, key), null);
});

test("exchange + refresh: keeps the refresh token when the server sends no new one", async () => {
  const { url } = await begin({});
  const pending = openMcpState(url.searchParams.get("state"), Date.now(), key)!;
  const f = fakeService();
  const secret = await exchangeMcpCode(pending, "code-1", f.fetchFn);
  assert.equal(secret.oauth?.accessToken, "access-2");
  const sent = new URLSearchParams(f.calls.at(-1)!.body);
  assert.equal(sent.get("code_verifier"), pending.verifier);
  assert.equal(sent.get("resource"), "https://mcp.example.com/mcp");
  const next = await refreshMcpTokens({ ...secret.oauth!, refreshToken: "refresh-1" }, f.fetchFn);
  assert.equal(next.refreshToken, "refresh-1");
  assert.equal(needsRefresh(next), false);
  assert.equal(needsRefresh({ ...next, expiresAt: Date.now() + 30_000 }), true);
  assert.equal(needsRefresh({ ...next, expiresAt: undefined }), false);
});

test("addresses: one canonical origin, only app links as return target", () => {
  assert.equal(publicOrigin("https://roebel.app/api/x"), origin);
  assert.equal(publicOrigin("http://localhost:3000/api/x"), "http://localhost:3000");
  assert.equal(mcpReturnUrl("roebel://chat/settings/connections"), "roebel://chat/settings/connections");
  assert.ok(mcpReturnUrl("https://www.roebel.app/studio/verbunden").startsWith("roebel://"));
  assert.ok(mcpReturnUrl("https://evil.example").startsWith("roebel://"));
});

test("scopes + catalogue", () => {
  assert.equal(chooseScope(undefined, undefined, ["offline_access"]), undefined);
  assert.equal(chooseScope(undefined, ["a", "b"], []), "a b");
  assert.equal(new Set(MCP_SERVICES.map((s) => s.id)).size, MCP_SERVICES.length);
  assert.equal(mcpServiceForUrl("https://mcp.calendly.com/")?.id, "calendly");
  assert.equal(mcpServiceForUrl("https://mcp.example.com"), null);
});
