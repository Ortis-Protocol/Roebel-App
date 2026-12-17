// Hosted MCP services people connect with one sign-in (OAuth 2.1 + PKCE). Only services that let an
// unknown client register itself belong here (checked 2026-12-17, see docs/CONNECTORS.md); partner-only
// servers (Dropbox, Figma, Strava, Lexware, …) would fail at the first step. Names and copy shown to
// people live in the app (apps/expo/lib/chat/connector-catalog.ts), matched by `id`.

export interface McpService {
  id: string;
  name: string;
  url: string;
  /** Permissions to ask for. Set where the server's default list is broader than the assistant needs. */
  scope?: string;
}

export const MCP_SERVICES: readonly McpService[] = [
  { id: "calendly", name: "Calendly", url: "https://mcp.calendly.com", scope: "mcp:scheduling:read mcp:scheduling:write" },
  { id: "calcom", name: "Cal.com", url: "https://mcp.cal.com/mcp" },
  { id: "notion", name: "Notion", url: "https://mcp.notion.com/mcp" },
  { id: "todoist", name: "Todoist", url: "https://ai.todoist.net/mcp" },
  { id: "ticktick", name: "TickTick", url: "https://mcp.ticktick.com" },
  { id: "evernote", name: "Evernote", url: "https://mcp.evernote.com/mcp", scope: "read create write" },
  { id: "canva", name: "Canva", url: "https://mcp.canva.com/mcp" },
  { id: "stripe", name: "Stripe", url: "https://mcp.stripe.com" },
  { id: "paypal", name: "PayPal", url: "https://mcp.paypal.com/mcp" },
  // Read only: sales, payouts and receipts. No refunds, members or API keys.
  { id: "sumup", name: "SumUp", url: "https://mcp.sumup.com/mcp", scope: "offline_access merchants.read transactions.read sales.read receipts.read payouts.read" },
  // Drafts and reports, but no sending and no deleting.
  { id: "mailchimp", name: "Mailchimp", url: "https://mcp.mailchimp.com/mcp", scope: "accounts:read audiences:read contacts:read segments:read campaigns:read campaigns:create campaigns:update content:read content:create content:update reports:read" },
  { id: "wix", name: "Wix", url: "https://mcp.wix.com/mcp" },
  { id: "airtable", name: "Airtable", url: "https://mcp.airtable.com/mcp" },
  { id: "monday", name: "monday.com", url: "https://mcp.monday.com/mcp" },
  { id: "clickup", name: "ClickUp", url: "https://mcp.clickup.com/mcp" },
  { id: "miro", name: "Miro", url: "https://mcp.miro.com" },
  { id: "tally", name: "Tally", url: "https://api.tally.so/mcp" },
  { id: "jotform", name: "Jotform", url: "https://mcp.jotform.com" },
  { id: "zapier", name: "Zapier", url: "https://mcp.zapier.com/api/mcp/mcp" },
  { id: "make", name: "Make", url: "https://mcp.make.com" },
];

/** Origin + path without a trailing slash, so a stored URL matches its catalogue entry. */
export function normalizeMcpUrl(raw: string): string {
  try {
    const u = new URL(raw);
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return raw;
  }
}

export function mcpServiceById(id: unknown): McpService | null {
  return MCP_SERVICES.find((s) => s.id === id) ?? null;
}

export function mcpServiceForUrl(url: string | null): McpService | null {
  if (!url) return null;
  const n = normalizeMcpUrl(url);
  return MCP_SERVICES.find((s) => normalizeMcpUrl(s.url) === n) ?? null;
}
