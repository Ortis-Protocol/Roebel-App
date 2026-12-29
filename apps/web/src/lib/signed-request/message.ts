// Canonical message spec for wallet-signed ticket requests. Reuses hashPayload
// from org-membership/message so the digest stays byte-identical across the
// org-membership grammar and this ticket-scoped one (same noble/hashes impl).
// Relative import (not the @/ alias) because this file is also loaded via
// `npx tsx --test`, where the tsconfig `paths` alias may not resolve.
import { hashPayload } from "../org-membership/message";

export const SIGNED_SCOPE = "roebel-tickets-v1" as const;
export const MAX_SIGNED_AGE_SECONDS = 300;
/** Proposal-task actions get their own scope so a ticket signature never replays as a task action. */
export const VORHABEN_SCOPE = "roebel-vorhaben-v1" as const;

export type VorhabenAction =
  | "task_create" | "task_apply" | "task_withdraw" | "task_assign" | "task_start" | "task_comment"
  | "task_proof" | "task_submit" | "task_approve" | "task_request_changes" | "task_cancel" | "payout_record_manual"
  | "payout_record_card";

/** Livestream sponsoring bookings (orgs book ad slots); own scope like the task actions. */
export const SPONSORING_SCOPE = "roebel-sponsoring-v1" as const;
export type SponsoringAction = "sponsoring_checkout" | "sponsoring_mine" | "sponsoring_set_creative" | "sponsoring_set_dishes";

/** Livestream live room (chat/vote/remind session); own scope like sponsoring. */
export const BOOKING_SCOPE = "roebel-booking-v1" as const;
export type BookingAction = "booking_connect" | "booking_disconnect";

/** Ortis organiser profiles: claiming an auto-created (unclaimed) profile; own scope like the others. */
export const ORGANISER_SCOPE = "roebel-organiser-v1" as const;
export type OrganiserAction = "claim_info" | "claim_start";

/** Restaurant and business entries (OSP-19): claim, edit, publish, give back. Mirrored in apps/expo/lib/signed-request.ts. */
export const LISTING_SCOPE = "roebel-listing-v1" as const;
export type ListingAction =
  | "claim_info" | "claim_start" | "claim_check" | "claim_confirm" | "claim_dispute" | "claim_release" | "profile_get" | "profile_save";

/** Restaurants, menus, businesses, deals, events and marketplace listings: writes of their owners. Mirrored in apps/expo/lib/signed-request.ts.
 *  `owner_session` is only taken by the website (one signature, then a cookie). */
export const VENUE_SCOPE = "roebel-venue-v1" as const;
export type VenueAction =
  | "row_create" | "row_update" | "row_delete" | "deal_boost" | "business_create" | "business_update" | "business_link"
  | "restaurant_create" | "event_update" | "event_delete" | "listing_create" | "listing_update" | "owner_session";

/** "Mitglied werden": citizens join an organisation as members; own scope like the others. Mirrored in
 *  apps/expo/lib/signed-request.ts. */
export const ORG_MEMBERS_SCOPE = "roebel-orgmembers-v1" as const;
export type OrgMembersAction =
  | "member_status" | "member_join" | "member_leave" | "member_dues_start" | "member_dues_cancel"
  | "member_credential"
  | "admin_list" | "admin_decide" | "admin_settings_save";

/** Sponsoren of an organisation (admin side; the list itself is public). Mirrored in apps/expo/lib/signed-request.ts. */
export const ORG_SPONSORS_SCOPE = "roebel-orgsponsors-v1" as const;
export type OrgSponsorsAction = "admin_list" | "admin_save" | "admin_remove" | "admin_reorder";

/** Inhaberschaft übergeben (owner hands an organisation to a successor). Mirrored in apps/expo/lib/signed-request.ts. */
export const ORG_HANDOVER_SCOPE = "roebel-orghandover-v1" as const;
export type OrgHandoverAction = "handover_status" | "handover_start" | "handover_cancel" | "handover_view" | "handover_accept" | "handover_decline";

/** Mitgliederbereich (members-only area) of an organisation. Mirrored in apps/expo/lib/signed-request.ts. */
export const ORG_SPACE_SCOPE = "roebel-orgspace-v1" as const;
export type OrgSpaceAction = "space_list" | "space_post" | "space_remove" | "space_rsvp";

/** Unterstützen-Aktionen of an organisation (admin side; supporting is public). Mirrored in apps/expo/lib/signed-request.ts. */
export const ORG_CAMPAIGNS_SCOPE = "roebel-orgcampaigns-v1" as const;
export type OrgCampaignsAction = "admin_list" | "admin_save" | "admin_close";

/** Kasse (group fund) of an organisation; own scope like the others. Mirrored in apps/expo/lib/signed-request.ts. */
export const ORG_FUND_SCOPE = "roebel-orgfund-v1" as const;
export type OrgFundAction = "fund_overview" | "fund_add" | "fund_remove";

export const LIVE_SCOPE = "roebel-live-v1" as const;
export type LiveAction = "live_session";

/** Mini-app user tokens (host asks the server for a short-lived token); own scope like the others. */
export const MINIAPP_SCOPE = "roebel-miniapp-v1" as const;
export type MiniAppAction = "user_token" | "identity_get" | "identity_set" | "org_binding_list" | "org_binding_decide";
/** Credential register (apps/web/src/lib/credentials); own scope like sponsoring. Mirrored in
 *  apps/expo/lib/signed-request.ts. `people_preview` and the event/badge actions arrive in plan 4,
 *  the two `zk_*` actions in plan 6. */
export const CREDENTIALS_SCOPE = "roebel-credentials-v1" as const;
export type CredentialAction =
  | "types_list" | "type_prepare" | "people_list" | "people_search" | "batch_prepare" | "revoke_prepare"
  | "delegate_prepare" | "members_public_prepare" | "orgs_list" | "actions_list" | "action_get" | "action_submitted"
  | "action_cancel" | "letters" | "mine" | "redeem" | "respond" | "holdings" | "present_create" | "present_resolve"
  | "people_preview" | "event_badges_list" | "event_badge_setup" | "event_badge_get" | "event_badge_prepare"
  | "event_badge_auto" | "badge_nudge" | "zk_join" | "zk_status"
  | "delegates_list"
  | "event_badge_qr"
  // Card designer (plan D2): drafts, assets, test-send and publish.
  | "design_orgs" | "design_drafts_list" | "design_draft_get" | "design_draft_save" | "design_draft_delete"
  | "design_test_send" | "design_publish" | "design_assets_list" | "design_asset_upload"
  // Card designer AI help (plan D5).
  | "design_ai_background" | "design_ai_sticker";

export type TicketAction =
  | "connect_onboard" | "connect_session" | "connect_status" | "ticket_types_upsert" | "ticket_types_list" | "checkout"
  | "order_status" | "tickets_list" | "orders_list" | "checkin" | "refund_order" | "payments_onboard" | "payments_status";

export function buildSignedMessage(
  scope: string, action: string, wallet: string, timestampSec: number, payload: Record<string, unknown>,
): string {
  return `${scope}:${action}:${wallet.toLowerCase()}:${timestampSec}:${hashPayload(payload)}`;
}
