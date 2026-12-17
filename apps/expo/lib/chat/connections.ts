// Pure helpers for the "Verbindungen" screen (connectors: MCP servers + Google).
import type { ChatConnector } from './api';

/** Headers for a new MCP server from the optional Authorization field (raw tokens get "Bearer "). */
export function buildMcpHeaders(authorization: string): Record<string, string> | undefined {
  const v = authorization.trim();
  if (!v) return undefined;
  return { Authorization: /^(bearer|basic|token)\s+/i.test(v) ? v : `Bearer ${v}` };
}

/** Light client-side URL check before the server's own guard. */
export function isLikelyMcpUrl(raw: string): boolean {
  return /^https:\/\/[^\s/]+\.[^\s/]+(\/\S*)?$/i.test(raw.trim());
}

/** Result of the Google OAuth redirect (…?google=ok|error|cancelled). */
export function googleResultFromUrl(url: string | null | undefined): 'ok' | 'error' | 'cancelled' | null {
  if (!url) return null;
  const m = url.match(/[?&]google=(ok|error|cancelled)\b/);
  return m ? (m[1] as 'ok' | 'error' | 'cancelled') : null;
}

/** Result of the Microsoft OAuth redirect (…?microsoft=ok|error|cancelled|admin). */
export function microsoftResultFromUrl(url: string | null | undefined): 'ok' | 'error' | 'cancelled' | 'admin' | null {
  if (!url) return null;
  const m = url.match(/[?&]microsoft=(ok|error|cancelled|admin)\b/);
  return m ? (m[1] as 'ok' | 'error' | 'cancelled' | 'admin') : null;
}

export type McpReturn = { result: 'ready'; code: string; state: string } | { result: 'cancelled' | 'error' };

/** What an MCP sign-in brought back (…?mcp=ready&code=…&state=… | cancelled | error). */
export function mcpReturnFromParams(p: { mcp?: unknown; code?: unknown; state?: unknown }): McpReturn | null {
  if (p.mcp === 'cancelled' || p.mcp === 'error') return { result: p.mcp };
  if (p.mcp !== 'ready') return null;
  return typeof p.code === 'string' && p.code && typeof p.state === 'string' && p.state
    ? { result: 'ready', code: p.code, state: p.state }
    : { result: 'error' };
}

export function mcpReturnFromUrl(url: string | null | undefined): McpReturn | null {
  if (!url) return null;
  const query = url.split('#')[0].split('?')[1] ?? '';
  return mcpReturnFromParams(Object.fromEntries(new URLSearchParams(query)));
}

const claimed = new Set<string>();

/**
 * True for the first caller only. On Android a finished sign-in arrives twice (browser session result
 * and deep link), but a sign-in code can be redeemed once.
 */
export function claimMcpReturn(state: string): boolean {
  if (claimed.has(state)) return false;
  claimed.add(state);
  return true;
}

export function connectorSubtitle(c: ChatConnector): string {
  if (c.status === 'error') return c.lastError || 'Verbindung gestört';
  if (c.status === 'disabled') return 'Deaktiviert';
  if (c.kind === 'google') return 'Gmail, Kalender und Drive';
  if (c.kind === 'microsoft') return 'Outlook-Mail und -Kalender';
  const tools = c.toolCount === 1 ? '1 Werkzeug' : `${c.toolCount} Werkzeuge`;
  let host = '';
  try {
    host = c.url ? new URL(c.url).host : '';
  } catch {
    host = '';
  }
  return host ? `${tools} · ${host}` : tools;
}
