// OAuth 2.1 sign-in for hosted MCP servers (MCP authorization spec): discover the authorization server,
// register this app (RFC 7591, or a client metadata document where registration is not offered), PKCE
// code flow, token refresh. Nothing to configure per service and no pending rows: everything the second
// step needs travels in the AES-GCM sealed `state`.
//
// The callback only hands code + state back to the app; the signed-in app then finishes the link
// (completeMcpOAuth checks that the state was issued for the same wallet). So a sign-in link sent to
// somebody else can never attach their account to the sender's wallet.
import {
  discoverAuthorizationServerMetadata, discoverOAuthProtectedResourceMetadata, exchangeAuthorization,
  refreshAuthorization, registerClient, startAuthorization,
} from "@modelcontextprotocol/sdk/client/auth.js";
import type {
  AuthorizationServerMetadata, OAuthClientInformationMixed, OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { FetchUrlError } from "../packs/web";
import { decryptSecret, encryptSecret } from "./crypto";
import { DEFAULT_RETURN_URL, safeReturnUrl } from "./google";
import { guardedMcpFetch, validateMcpUrl } from "./mcp";
import { getConnector, secretOf, updateConnector } from "./store";
import type { ConnectorRow } from "./store";

const STATE_TTL_MS = 15 * 60_000;
const STATE_AAD = "mcp-oauth-state";
const HTTP_TIMEOUT_MS = 12_000;
/** Refresh this long before the access token runs out. */
const EXPIRY_MARGIN_MS = 60_000;
export const MCP_CLIENT_NAME = "Ortis";

type Fetch = (url: string | URL, init?: RequestInit) => Promise<Response>;

const oauthFetch: Fetch = (url, init) =>
  guardedMcpFetch(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(HTTP_TIMEOUT_MS) });

/** The parts of the authorization server's metadata that later steps need. */
type SlimMetadata = Pick<AuthorizationServerMetadata, "issuer" | "authorization_endpoint" | "token_endpoint" | "response_types_supported"> & {
  token_endpoint_auth_methods_supported?: string[];
  revocation_endpoint?: string;
};

interface SlimClient { client_id: string; client_secret?: string; token_endpoint_auth_method?: string }

/** Stored encrypted in agent_connectors.secret_enc for a signed-in MCP server. */
export interface McpOAuthSecret {
  server: string;
  metadata: SlimMetadata;
  client: SlimClient;
  resource?: string;
  accessToken: string;
  refreshToken?: string;
  /** ms epoch; absent when the server names no lifetime. */
  expiresAt?: number;
}
export interface McpSecret { headers?: Record<string, string>; oauth?: McpOAuthSecret }

// ---- addresses --------------------------------------------------------------------

/** One canonical origin: services compare the redirect address character by character. */
export function publicOrigin(requestUrl: string): string {
  const u = new URL(requestUrl);
  return u.hostname === "roebel.app" ? "https://www.roebel.app" : u.origin;
}
export const mcpRedirectUri = (origin: string) => `${origin}/api/chat/connectors/mcp/callback`;
export const mcpClientDocumentUrl = (origin: string) => `${origin}/api/chat/connectors/mcp/client.json`;

/** Client metadata, used for registration and as the public client metadata document. */
export function mcpClientMetadata(origin: string) {
  return {
    client_name: MCP_CLIENT_NAME,
    client_uri: origin,
    redirect_uris: [mcpRedirectUri(origin)],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

/** Only the app finishes an MCP sign-in, so only its deep links are valid here. */
export function mcpReturnUrl(raw: string | null | undefined): string {
  const v = safeReturnUrl(raw);
  return v.startsWith("http") ? DEFAULT_RETURN_URL : v;
}

// ---- sealed state -----------------------------------------------------------------

interface PendingMcpOAuth {
  wallet: string;
  returnUrl: string;
  name: string;
  url: string;
  verifier: string;
  redirectUri: string;
  server: string;
  metadata: SlimMetadata;
  client: SlimClient;
  resource?: string;
  exp: number;
}

export function sealMcpState(p: Omit<PendingMcpOAuth, "exp">, now = Date.now(), key?: Buffer): string {
  const blob = encryptSecret({ ...p, exp: now + STATE_TTL_MS } satisfies PendingMcpOAuth, { aad: STATE_AAD, key });
  return blob.slice(3).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function openMcpState(state: unknown, now = Date.now(), key?: Buffer): PendingMcpOAuth | null {
  if (typeof state !== "string" || !state || state.length > 12_000) return null;
  try {
    const p = decryptSecret<PendingMcpOAuth>(`v1:${state.replace(/-/g, "+").replace(/_/g, "/")}`, { aad: STATE_AAD, key });
    return p.exp > now ? p : null;
  } catch {
    return null;
  }
}

// ---- step 1: discover, register, build the sign-in URL ------------------------------

/** Scopes to ask for: the catalogue's choice, else what the server lists, plus offline access where offered. */
export function chooseScope(wanted: string | undefined, resourceScopes?: string[], serverScopes?: string[]): string | undefined {
  const scopes = new Set((wanted ? wanted.split(/\s+/) : resourceScopes ?? []).filter(Boolean));
  if (scopes.size && serverScopes?.includes("offline_access")) scopes.add("offline_access");
  return scopes.size ? [...scopes].join(" ") : undefined;
}

const NO_LOGIN = "Dieser Dienst bietet keine Anmeldung an. Trage stattdessen einen Zugangsschlüssel ein.";

async function registerThisApp(
  server: string, metadata: AuthorizationServerMetadata, origin: string, scope: string | undefined, name: string, fetchFn: Fetch,
): Promise<SlimClient> {
  if (metadata.registration_endpoint) {
    const methods = metadata.token_endpoint_auth_methods_supported;
    const method = !methods || methods.includes("none") ? "none" : methods.includes("client_secret_post") ? "client_secret_post" : methods[0];
    try {
      const full = await registerClient(server, {
        metadata, clientMetadata: { ...mcpClientMetadata(origin), token_endpoint_auth_method: method }, scope, fetchFn,
      });
      return {
        client_id: full.client_id,
        ...(full.client_secret ? { client_secret: full.client_secret } : {}),
        ...(full.token_endpoint_auth_method ? { token_endpoint_auth_method: full.token_endpoint_auth_method } : {}),
      };
    } catch (err) {
      console.warn("[connectors/mcp-oauth] registration refused", server, err instanceof Error ? err.message.slice(0, 200) : err);
    }
  }
  const documentOk = (metadata as { client_id_metadata_document_supported?: boolean }).client_id_metadata_document_supported === true;
  // A client metadata document must be publicly reachable, so this path needs the deployed https origin.
  if (documentOk && origin.startsWith("https://")) return { client_id: mcpClientDocumentUrl(origin), token_endpoint_auth_method: "none" };
  throw new FetchUrlError(`${name} lässt neue Apps noch nicht zu.`);
}

export async function beginMcpOAuth(input: {
  wallet: string; name: string; url: string; scope?: string; returnUrl: string; origin: string; fetchFn?: Fetch; key?: Buffer;
}): Promise<string> {
  const fetchFn = input.fetchFn ?? oauthFetch;
  const url = validateMcpUrl(input.url);
  let server = url.origin;
  let resource: URL | undefined;
  let resourceScopes: string[] | undefined;
  try {
    const prm = await discoverOAuthProtectedResourceMetadata(url, undefined, fetchFn);
    // The token is bound to this resource; another host here would hand it to somebody else.
    if (new URL(prm.resource).origin !== url.origin) throw new FetchUrlError("Der Dienst nennt eine fremde Adresse.");
    resource = new URL(prm.resource);
    resourceScopes = prm.scopes_supported;
    server = prm.authorization_servers?.[0] ?? server;
  } catch (err) {
    if (err instanceof FetchUrlError) throw err;
    // Older servers publish no resource metadata and are their own authorization server.
  }
  const metadata = await discoverAuthorizationServerMetadata(server, { fetchFn }).catch((err) => {
    if (err instanceof FetchUrlError) throw err;
    return undefined;
  });
  if (!metadata) throw new FetchUrlError(NO_LOGIN);
  for (const endpoint of [metadata.authorization_endpoint, metadata.token_endpoint]) validateMcpUrl(endpoint);

  const scope = chooseScope(input.scope, resourceScopes, metadata.scopes_supported);
  const client = await registerThisApp(server, metadata, input.origin, scope, input.name, fetchFn);
  const redirectUri = mcpRedirectUri(input.origin);
  const { authorizationUrl, codeVerifier } = await startAuthorization(server, {
    metadata, clientInformation: client as OAuthClientInformationMixed, redirectUrl: redirectUri, scope, resource,
  });
  authorizationUrl.searchParams.set("state", sealMcpState({
    wallet: input.wallet, returnUrl: input.returnUrl, name: input.name, url: input.url, verifier: codeVerifier, redirectUri, server,
    metadata: {
      issuer: metadata.issuer,
      authorization_endpoint: metadata.authorization_endpoint,
      token_endpoint: metadata.token_endpoint,
      response_types_supported: metadata.response_types_supported,
      ...(metadata.token_endpoint_auth_methods_supported ? { token_endpoint_auth_methods_supported: metadata.token_endpoint_auth_methods_supported } : {}),
      ...(typeof (metadata as { revocation_endpoint?: unknown }).revocation_endpoint === "string"
        ? { revocation_endpoint: (metadata as { revocation_endpoint: string }).revocation_endpoint }
        : {}),
    },
    client,
    ...(resource ? { resource: resource.href } : {}),
  }, Date.now(), input.key));
  return authorizationUrl.toString();
}

// ---- step 2: code → tokens ----------------------------------------------------------

function tokenFields(tokens: OAuthTokens, now = Date.now()) {
  return {
    accessToken: tokens.access_token,
    ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
    expiresAt: tokens.expires_in ? now + Number(tokens.expires_in) * 1000 : undefined,
  };
}

export async function exchangeMcpCode(p: PendingMcpOAuth, code: string, fetchFn: Fetch = oauthFetch): Promise<McpSecret> {
  const tokens = await exchangeAuthorization(p.server, {
    metadata: p.metadata as AuthorizationServerMetadata,
    clientInformation: p.client as OAuthClientInformationMixed,
    authorizationCode: code,
    codeVerifier: p.verifier,
    redirectUri: p.redirectUri,
    resource: p.resource ? new URL(p.resource) : undefined,
    fetchFn,
  });
  return {
    oauth: { server: p.server, metadata: p.metadata, client: p.client, ...(p.resource ? { resource: p.resource } : {}), ...tokenFields(tokens) },
  };
}

// ---- using + refreshing tokens --------------------------------------------------------

export const needsRefresh = (o: McpOAuthSecret, now = Date.now()) =>
  Boolean(o.refreshToken && o.expiresAt && o.expiresAt - EXPIRY_MARGIN_MS < now);

export async function refreshMcpTokens(o: McpOAuthSecret, fetchFn: Fetch = oauthFetch): Promise<McpOAuthSecret> {
  const tokens = await refreshAuthorization(o.server, {
    metadata: o.metadata as AuthorizationServerMetadata,
    clientInformation: o.client as OAuthClientInformationMixed,
    refreshToken: o.refreshToken!,
    resource: o.resource ? new URL(o.resource) : undefined,
    fetchFn,
  });
  return { ...o, ...tokenFields(tokens) };
}

export const RECONNECT_MESSAGE = "Die Anmeldung ist abgelaufen. Bitte neu verbinden.";
const bearer = (o: McpOAuthSecret) => ({ Authorization: `Bearer ${o.accessToken}` });

/** Parallel tool calls share one refresh: many servers accept each refresh token only once. */
const refreshing = new Map<string, Promise<Record<string, string>>>();

async function refreshRow(row: ConnectorRow, stale: McpOAuthSecret): Promise<Record<string, string>> {
  // The row may be older than the last refresh (it is loaded once per turn).
  const latest = async () => {
    const fresh = await getConnector(row.wallet, row.id);
    return fresh ? secretOf<McpSecret>(fresh)?.oauth ?? null : null;
  };
  const current = (await latest()) ?? stale;
  if (!needsRefresh(current)) return bearer(current);
  try {
    const next = await refreshMcpTokens(current);
    await updateConnector(row.wallet, row.id, { secret: { oauth: next } satisfies McpSecret });
    return bearer(next);
  } catch (err) {
    // Another server instance may have used the refresh token a moment earlier.
    const other = await latest();
    if (other && other.accessToken !== current.accessToken) return bearer(other);
    const code = (err as { errorCode?: string } | null)?.errorCode;
    if (code === "invalid_grant" || code === "invalid_client" || code === "unauthorized_client") {
      await updateConnector(row.wallet, row.id, { status: "error", lastError: RECONNECT_MESSAGE });
      throw new FetchUrlError(RECONNECT_MESSAGE);
    }
    throw new FetchUrlError("Der Dienst ist gerade nicht erreichbar.");
  }
}

/** Request headers for a connector: the stored ones, or a valid access token after sign-in. */
export async function headersForConnector(row: ConnectorRow): Promise<Record<string, string>> {
  const secret = secretOf<McpSecret>(row);
  if (!secret?.oauth) return secret?.headers ?? {};
  if (!needsRefresh(secret.oauth)) return bearer(secret.oauth);
  const running = refreshing.get(row.id);
  if (running) return running;
  const p = refreshRow(row, secret.oauth).finally(() => refreshing.delete(row.id));
  refreshing.set(row.id, p);
  return p;
}

/** Best effort on disconnect: tell the service the tokens are no longer wanted (RFC 7009). */
export async function revokeMcpTokens(row: ConnectorRow, fetchFn: Fetch = oauthFetch): Promise<void> {
  const o = secretOf<McpSecret>(row)?.oauth;
  if (!o?.metadata.revocation_endpoint) return;
  const body = new URLSearchParams({ token: o.refreshToken ?? o.accessToken, client_id: o.client.client_id });
  if (o.client.client_secret) body.set("client_secret", o.client.client_secret);
  await fetchFn(o.metadata.revocation_endpoint, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body.toString(),
    signal: AbortSignal.timeout(5_000),
  });
}
