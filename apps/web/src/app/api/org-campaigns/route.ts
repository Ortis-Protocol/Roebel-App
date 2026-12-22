import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifySignedRequest, failResponse, jsonOk, jsonFail } from "@/lib/signed-request/verify";
import { ORG_CAMPAIGNS_SCOPE, type OrgCampaignsAction } from "@/lib/signed-request/message";
import { roleInAccount, canManage } from "@/lib/tickets/authz";
import { assertTicketsEnabled } from "@/lib/tickets/flags";
import { connectedAccountRow } from "@/lib/tickets/connect-status";
import { parseCampaign } from "@/lib/org-campaigns";
import { allCampaignsOf, campaignWithSupporters, openCampaignsOf, todayBerlin } from "@/lib/org-campaigns-server";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS: readonly OrgCampaignsAction[] = ["admin_list", "admin_save", "admin_close"];
const MAX_OPEN = 3;

// GET ?org=<uuid> → { campaigns } the org's open Aktionen (public, for the profile card)
// GET ?id=<uuid>  → { campaign, supporters } one Aktion (public; supporter names only when shown, no amounts)
export async function GET(request: NextRequest) {
  const org = request.nextUrl.searchParams.get("org") ?? "";
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const admin = createAdminClient();
  if (UUID_RE.test(id)) {
    const r = await campaignWithSupporters(admin, id);
    return r ? jsonOk(r) : jsonFail(404, "NOT_FOUND", "Diese Aktion gibt es nicht.");
  }
  if (UUID_RE.test(org)) return jsonOk({ campaigns: await openCampaignsOf(admin, org) });
  return jsonFail(400, "BAD_REQUEST", "org oder id fehlt");
}

// POST signed (scope roebel-orgcampaigns-v1), owner/admin of { org_account_id }:
//   admin_list                                                → { campaigns, enabled, payments_ready }
//   admin_save  { id?, title, description, goal_cents, ends_on, media } → { campaign_id }  (new ones need the pilot flag)
//   admin_close { id }                                        → { ok }
export async function POST(request: NextRequest) {
  const v = await verifySignedRequest<OrgCampaignsAction>(await request.json().catch(() => null), {
    scope: ORG_CAMPAIGNS_SCOPE, actions: ACTIONS, headers: request.headers,
  });
  if (!v.ok) return failResponse(v);
  const orgId = String(v.payload.org_account_id ?? "");
  if (!UUID_RE.test(orgId)) return jsonFail(400, "BAD_REQUEST", "org_account_id fehlt");
  const admin = createAdminClient();
  const wallet = v.wallet.toLowerCase();
  if (!canManage(await roleInAccount(admin, orgId, wallet))) {
    return jsonFail(403, "FORBIDDEN", "Nur Inhaber oder Admins können Aktionen verwalten.");
  }
  const enabled = await assertTicketsEnabled(admin, "org_campaigns_enabled", wallet);

  if (v.action === "admin_list") {
    return jsonOk({
      campaigns: await allCampaignsOf(admin, orgId),
      enabled,
      payments_ready: !!(await connectedAccountRow(admin, orgId))?.charges_enabled,
    });
  }

  if (v.action === "admin_close") {
    const id = String(v.payload.id ?? "");
    if (!UUID_RE.test(id)) return jsonFail(400, "BAD_REQUEST", "id fehlt");
    const { error } = await admin.from("org_campaigns").update({ status: "closed", closed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", id).eq("account_id", orgId).eq("status", "active");
    if (error) return jsonFail(500, "DB_ERROR", "Das hat nicht geklappt. Bitte versuche es erneut.");
    return jsonOk({ ok: true });
  }

  // admin_save
  const parsed = parseCampaign(v.payload, todayBerlin());
  if (!parsed.ok) return jsonFail(400, "BAD_CAMPAIGN", parsed.message);
  const id = String(v.payload.id ?? "");
  if (UUID_RE.test(id)) {
    const { data, error } = await admin.from("org_campaigns").update({ ...parsed.value, updated_at: new Date().toISOString() })
      .eq("id", id).eq("account_id", orgId).eq("status", "active").select("id").maybeSingle();
    if (error) return jsonFail(500, "DB_ERROR", "Konnte nicht gespeichert werden.");
    if (!data) return jsonFail(409, "CLOSED", "Beendete Aktionen lassen sich nicht mehr ändern.");
    return jsonOk({ campaign_id: id });
  }
  if (!enabled) return jsonFail(403, "NOT_ENABLED", "Aktionen sind für eure Organisation noch nicht freigeschaltet.");
  if (!(await connectedAccountRow(admin, orgId))?.charges_enabled) {
    return jsonFail(409, "PAYMENTS_UNAVAILABLE", "Richtet zuerst Zahlungen für eure Organisation ein (Einstellungen → Zahlungen).");
  }
  const { count } = await admin.from("org_campaigns").select("id", { count: "exact", head: true })
    .eq("account_id", orgId).eq("status", "active");
  if ((count ?? 0) >= MAX_OPEN) return jsonFail(409, "TOO_MANY", `Höchstens ${MAX_OPEN} laufende Aktionen gleichzeitig.`);
  const { data, error } = await admin.from("org_campaigns").insert({ account_id: orgId, ...parsed.value, created_by: wallet })
    .select("id").single();
  if (error || !data) return jsonFail(500, "DB_ERROR", "Konnte nicht gespeichert werden.");
  return jsonOk({ campaign_id: data.id });
}
