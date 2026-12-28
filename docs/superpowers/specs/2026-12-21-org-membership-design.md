# Mitglied werden: club membership for organisations

> **2026-12-28:** the protocol part of this note is now [OSP-17](https://github.com/Ortis-Protocol/osps/blob/main/osps/osp-0017-organisation-membership-and-funds.md). The offer is published as its own event (kind 32130), not as fields in the org's kind 0. Change the spec there, not here.

Date: 2026-12-21 · Status: slice 1 built (behind `app_settings.org_membership_enabled`) · Candidate for an OSP

## What it is

A citizen can become a **member** of an organisation (a Verein, a group). This is separate from
two existing relations:

| Relation | Table | Grants |
|---|---|---|
| Follow | `follows` (OSP-15 on Nostr) | the org's posts in your feed |
| Team (owner / admin / member) | `account_owners` | access to the org account |
| **Membership** (new) | `org_memberships` | nothing over the org; you belong to it |

An org decides whether it takes members, whether it checks each request, asks up to 3 questions
and writes a welcome message (`org_membership_settings`).

## Identity: the wallet address

Every membership is keyed by the member's **lowercase wallet address** and the org's account id.
No app-specific user id is involved, so any client that holds the citizen's wallet can act.

## How another client uses it

All writes go through one HTTP route with the same wallet-signed grammar as the rest of the
node (tickets, tasks, sponsoring):

```
POST /api/org-members
{ scope: "roebel-orgmembers-v1", action, wallet, timestampSec, payload, signature }
signature = personal_sign over
  "roebel-orgmembers-v1:<action>:<wallet lowercase>:<timestampSec>:<sha256 of the key-sorted payload JSON>"
```

| Action | Who | Payload (all carry `org_account_id`) |
|---|---|---|
| `member_status` | anyone | — |
| `member_join` | anyone with a profile | `answers: string[]` (one per question) |
| `member_leave` | the member | — (withdraws a pending request or ends a membership) |
| `admin_list` | org owner/admin | — |
| `admin_decide` | org owner/admin | `wallet`, `decision: approve \| decline \| remove` |
| `admin_settings_save` | org owner/admin | `enabled, require_approval, questions[], welcome_message` |

Public read, no signature: `GET /api/org-members?org=<uuid>` →
`{ enabled, require_approval, questions, member_count }`.

Smart accounts sign through ERC-1271 like every other signed route; passkey sessions may use the
API session token instead of a fresh signature.

## What goes on Nostr, and what does not

Rule from `docs/DATA_PLACEMENT_AND_CRUD.md`: only data that may stay public forever goes on the
relay.

| Data | Where | Why |
|---|---|---|
| The org's **membership offer** (open, approval, questions, member count) | Nostr, next slice: fields in the org's kind-0 profile mirrored by the publisher (`orgToSpec`) | Public, authored by the org, useful to other clients |
| **Who is a member** | Node only (`org_memberships`, no anon read) | Membership can be sensitive (self-help groups, parties) and must be erasable |
| **Proof of membership** that other clients can check | On-chain CredentialRegistry membership credential, opt-in | Already built, wallet-based, readable by any client; issuing on approval is a later slice |
| Join requests over Nostr | Later: NIP-17 gift-wrapped DM to the org's pubkey, ingested by the node | Lets pure Nostr clients ask to join without our HTTP route |

## Privacy

- Only the member **count** is public. The list goes to the org's owners and admins.
- The join sheet says what the org sees: name, profile picture, answers.
- Admins are told not to ask about health, religion, politics or other sensitive data.
- Declined or removed people cannot ask again on their own; they contact the org.
- Open: delete a person's `org_memberships` rows in the `delete-user-account` edge function.

## Next slices

1. Mirror the membership offer into the org's Nostr profile (publisher + `Ortis-Protocol/protocol` copy).
2. On approval, offer to issue the org's membership credential (CredentialRegistry).
3. Mitgliedsbeiträge (Stripe subscriptions on the org's connected account), built on this table.
4. Write this up as an OSP in `Ortis-Protocol/osps`.

## Mitgliederbereich (2026-12-22) — why not "private orgs"

Max asked for private orgs. A fully private org is not enforceable today: the app reads `posts` and
`events` with the anon key from ~60 places (feed RPC, profile, map, search, Erkunden, web pages), the
viewer's wallet never reaches the database (no Supabase JWT; `get_feed_page` trusts `p_wallet`),
`events` has RLS off, admin-client paths (public MCP connector, chat tools, newsletter) bypass RLS,
push triggers carry post text and the publisher mirrors org posts/events to public Nostr relays.

Decision (Max, 12-22): build a **Mitgliederbereich** instead. The org stays public; members-only
Pinnwand + Termine live in `org_space_items` / `org_space_rsvps` (service role only), read only by
`/api/org-space` after a signed wallet is checked against `org_memberships` (active) or
`account_owners`. Never in the feed, never on Nostr, push text without content. Members post on the
Pinnwand; only owners/admins create Termine; who comes is visible to the team, members see counts.

A real "private org" later needs: Supabase JWTs minted after a signature/passkey session, RLS on
`posts`/`events` with an audience column, all anon reads moved behind it, and the publisher, push
triggers and admin-client readers filtering private orgs.
