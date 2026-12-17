# Connectors ("Verbindungen")

Services the chat assistants (Mecky, Recherche, every bot with the `connectors` tool key) can work with.
State 2026-12-17, branch `feat/connector-directory`.

## How it works

| Kind | Sign-in | Code |
|---|---|---|
| Google (Gmail, Calendar, Drive) | Own OAuth app, needs `GOOGLE_OAUTH_*` on Vercel | `connectors/google.ts` |
| Microsoft 365 (Outlook mail + calendar) | Own Entra app, needs `MICROSOFT_OAUTH_*` | `connectors/microsoft.ts` |
| Hosted MCP services (catalogue) | **One tap.** OAuth 2.1 + PKCE following the MCP authorization spec: the server discovers the service's authorization server, registers itself (RFC 7591 dynamic client registration, or the client metadata document `/api/chat/connectors/mcp/client.json` where only that is offered) and stores the tokens encrypted. Nothing to configure per service. | `connectors/mcp-oauth.ts`, `mcp-services.ts` |
| Any other MCP server | Address + optional key, or the same sign-in when the server answers 401 | `connectors/mcp.ts` |

Flow (`/api/chat/connectors/mcp/*`): `start` → the service's sign-in page in the system browser →
`callback` hands `code` + sealed `state` to the app deep link → the signed-in app calls `complete`
(checks the state belongs to the same wallet, redeems the code) → `/:id/refresh` lists the tools.
Access tokens are refreshed before each tool call (one refresh per connector at a time, rotation-safe);
a dead refresh token marks the connector `error` ("Bitte neu verbinden"). Disconnecting revokes
the token where the service offers RFC 7009.

No migration: MCP sign-ins are `agent_connectors` rows of kind `mcp`; the secret holds `{ oauth }`
instead of `{ headers }`.

Every tool a service does not mark read-only asks for the person's approval before it runs (existing
harness policy), so connecting Stripe or PayPal never moves money on its own.

## Which services (checked live 2026-12-17)

Probed each server's OAuth metadata and tried a registration with a neutral client
(`https://example.com/callback`, nothing about Röbel).

**Open to any app → in the catalogue (20):** Calendly, Cal.com, Notion, Todoist, TickTick, Evernote,
Canva, Stripe, PayPal, SumUp (client metadata document only), Mailchimp, Wix, Airtable, monday.com,
ClickUp, Miro, Tally, Jotform, Zapier, Make. Also open but left out for now: Linear, Atlassian,
Webflow, Attio, Granola, Fireflies, Klaviyo, WordPress.com (only a very broad `global` permission),
Supabase.

Scopes are narrowed where the default is broader than an assistant needs: SumUp read only
(no refunds), Mailchimp drafts and reports (no sending, no deleting), Evernote without delete,
Calendly scheduling only.

**Approved partners only → need an application to the vendor before they can be added:**
Lexware Office (`mcp.lexware.de/mcp`, most relevant for German small businesses), Dropbox, Figma,
Strava, Buffer, Brevo, Typeform, Gamma, Intercom, Vercel, Square (also not in Germany), HubSpot,
Slack, Asana, Box, GitHub, Xero. No official MCP server: sevDesk, DATEV, Doctolib, Deutsche Bahn.

## Why these (who uses what)

- **Everyone:** calendar + mail (Google, Microsoft), tasks and notes (Todoist, TickTick, Notion, Evernote).
- **Shops, cafés, trainers, holiday flats:** bookings (Calendly, Cal.com), card payments and sales (SumUp,
  PayPal, Stripe), website (Wix), newsletter (Mailchimp), flyers and posts (Canva).
- **Vereine and teams:** member lists and planning (Airtable, monday, ClickUp), registration forms
  (Tally, Jotform), workshops (Miro).
- **Everything else:** Zapier and Make reach several thousand further apps through one connection.

## Open

- No sign-in tested end to end yet (needs a deploy of `apps/web`): first try Calendly, then SumUp
  (the only one using the client metadata document).
- Lexware: apply as an MCP partner at Lexware; then add it to `mcp-services.ts` and the app catalogue.
- Many connections means many tools in every turn (each service up to 40). Watch token cost; a
  per-turn cap or tool search is the next step if it grows.
- The Calendly booking flow in listings still uses its own personal access token
  (`/settings/verknuepfungen/calendly`); the connect sheet links to it.
