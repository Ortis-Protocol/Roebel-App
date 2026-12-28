import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifySignedRequest, failResponse, jsonOk, jsonFail } from "@/lib/signed-request/verify";
import { ORG_SPONSORS_SCOPE, type OrgSponsorsAction } from "@/lib/signed-request/message";
import { roleInAccount, canManage } from "@/lib/tickets/authz";
import { assertTicketsEnabled } from "@/lib/tickets/flags";
import { MAX_SPONSORS, parseSponsor, validOrder } from "@/lib/org-sponsors";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS: readonly OrgSponsorsAction[] = ["admin_list", "admin_save", "admin_remove", "admin_reorder"];
type Admin = ReturnType<typeof createAdminClient>;

type SponsorRow = {
  id: string; account_id: string; sponsor_account_id: string | null; name: string | null;
  website_url: string | null; perk: string | null; position: number;
};

/** Sponsors of one org as the app shows them: a linked account lends its current name and logo. */
async function sponsorsOf(admin: Admin, orgId: string) {
  const { data } = await admin.from("org_sponsors").select("id, account_id, sponsor_account_id, name, website_url, perk, position")
    .eq("account_id", orgId).order("position", { ascending: true }).order("created_at", { ascending: true }).limit(MAX_SPONSORS);
  const rows = (data ?? []) as SponsorRow[];
  const linkedIds = rows.map((r) => r.sponsor_account_id).filter((x): x is string => !!x);
  const { data: accts } = linkedIds.length
    ? await admin.from("accounts").select("id, name, avatar_url, slug, website_url").in("id", linkedIds)
    : { data: [] };
  const byId = new Map((accts ?? []).map((a) => [a.id as string, a]));
  return rows
    .map((r) => {
      const a = r.sponsor_account_id ? byId.get(r.sponsor_account_id) : undefined;
      // A linked account that was deleted leaves only a hand-entered name (or nothing to show).
      const name = (a?.name as string | undefined) ?? r.name;
      if (!name) return null;
      return {
        id: r.id, name, logo_url: (a?.avatar_url as string | null | undefined) ?? null,
        sponsor_account_id: a ? r.sponsor_account_id : null,
        website_url: r.website_url ?? ((a?.website_url as string | null | undefined) ?? null),
        perk: r.perk,
      };
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
}

// GET ?org=<uuid>     → { sponsors } who supports this org (public)
// GET ?sponsor=<uuid> → { orgs } which orgs this account supports ("Wir unterstützen", public)
export async function GET(request: NextRequest) {
  const org = request.nextUrl.searchParams.get("org") ?? "";
  const sponsor = request.nextUrl.searchParams.get("sponsor") ?? "";
  const admin = createAdminClient();
  if (UUID_RE.test(org)) return jsonOk({ sponsors: await sponsorsOf(admin, org) });
  if (UUID_RE.test(sponsor)) {
    const { data } = await admin.from("org_sponsors").select("account_id").eq("sponsor_account_id", sponsor).limit(50);
    const ids = [...new Set((data ?? []).map((r) => r.account_id as string))];
    const { data: orgs } = ids.length
      ? await admin.from("accounts").select("id, name, avatar_url").in("id", ids).order("name")
      : { data: [] };
    return jsonOk({ orgs: (orgs ?? []).map((o) => ({ id: o.id, name: o.name, logo_url: o.avatar_url ?? null })) });
  }
  return jsonFail(400, "BAD_REQUEST", "org oder sponsor fehlt");
}

// POST signed (scope roebel-orgsponsors-v1), owner/admin of { org_account_id }:
//   admin_list                                                      → { sponsors, enabled }
//   admin_save   { id?, sponsor_account_id?, name?, website_url?, perk? } → { id }  (new ones need the pilot flag)
//   admin_remove { id }                                             → { ok }
//   admin_reorder { ids }                                           → { ok }
// The sponsor rows carry no timestamp for a removal or a new order, so every change
// bumps the org's own updated_at: the publisher dates the public sponsor list (OSP-17) by it.
async function touchOrg(admin: ReturnType<typeof createAdminClient>, orgId: string): Promise<void> {
  await admin.from("accounts").update({ updated_at: new Date().toISOString() }).eq("id", orgId);
}

export async function POST(request: NextRequest) {
  const v = await verifySignedRequest<OrgSponsorsAction>(await request.json().catch(() => null), {
    scope: ORG_SPONSORS_SCOPE, actions: ACTIONS, headers: request.headers,
  });
  if (!v.ok) return failResponse(v);
  const orgId = String(v.payload.org_account_id ?? "");
  if (!UUID_RE.test(orgId)) return jsonFail(400, "BAD_REQUEST", "org_account_id fehlt");
  const admin = createAdminClient();
  const wallet = v.wallet.toLowerCase();
  if (!canManage(await roleInAccount(admin, orgId, wallet))) {
    return jsonFail(403, "FORBIDDEN", "Nur Inhaber oder Admins können Sponsoren verwalten.");
  }
  const enabled = await assertTicketsEnabled(admin, "org_sponsors_enabled", wallet);

  if (v.action === "admin_list") return jsonOk({ sponsors: await sponsorsOf(admin, orgId), enabled });

  const { data: current } = await admin.from("org_sponsors").select("id, sponsor_account_id").eq("account_id", orgId)
    .order("position", { ascending: true }).limit(MAX_SPONSORS + 1);
  const rows = (current ?? []) as { id: string; sponsor_account_id: string | null }[];

  if (v.action === "admin_remove") {
    const id = String(v.payload.id ?? "");
    if (!UUID_RE.test(id)) return jsonFail(400, "BAD_REQUEST", "id fehlt");
    const { error } = await admin.from("org_sponsors").delete().eq("id", id).eq("account_id", orgId);
    if (error) return jsonFail(500, "DB_ERROR", "Das hat nicht geklappt.");
    await touchOrg(admin, orgId);
    return jsonOk({ ok: true });
  }

  if (v.action === "admin_reorder") {
    const order = validOrder(v.payload.ids, rows.map((r) => r.id));
    if (!order) return jsonFail(400, "BAD_ORDER", "Die Liste hat sich geändert. Bitte neu laden.");
    for (const [i, id] of order.entries()) {
      const { error } = await admin.from("org_sponsors").update({ position: i }).eq("id", id).eq("account_id", orgId);
      if (error) return jsonFail(500, "DB_ERROR", "Reihenfolge konnte nicht gespeichert werden.");
    }
    await touchOrg(admin, orgId);
    return jsonOk({ ok: true });
  }

  // admin_save
  const parsed = parseSponsor(v.payload, orgId);
  if (!parsed.ok) return jsonFail(400, "BAD_SPONSOR", parsed.message);
  if (parsed.value.sponsor_account_id) {
    const { data: acct } = await admin.from("accounts").select("id, account_type").eq("id", parsed.value.sponsor_account_id).maybeSingle();
    if (!acct || acct.account_type !== "organisation") return jsonFail(400, "BAD_SPONSOR", "Dieses Konto gibt es nicht.");
  }
  const id = String(v.payload.id ?? "");
  if (UUID_RE.test(id)) {
    const { data, error } = await admin.from("org_sponsors").update(parsed.value).eq("id", id).eq("account_id", orgId).select("id").maybeSingle();
    if (error?.code === "23505") return jsonFail(409, "DUPLICATE", "Dieses Unternehmen steht schon auf eurer Liste.");
    if (error || !data) return jsonFail(500, "DB_ERROR", "Konnte nicht gespeichert werden.");
    await touchOrg(admin, orgId);
    return jsonOk({ id });
  }
  if (!enabled) return jsonFail(403, "NOT_ENABLED", "Sponsoren sind für eure Organisation noch nicht freigeschaltet.");
  if (rows.length >= MAX_SPONSORS) return jsonFail(409, "TOO_MANY", `Höchstens ${MAX_SPONSORS} Sponsoren.`);
  const { data, error } = await admin.from("org_sponsors")
    .insert({ account_id: orgId, ...parsed.value, position: rows.length, created_by: wallet }).select("id").single();
  if (error?.code === "23505") return jsonFail(409, "DUPLICATE", "Dieses Unternehmen steht schon auf eurer Liste.");
  if (error || !data) return jsonFail(500, "DB_ERROR", "Konnte nicht gespeichert werden.");
  await touchOrg(admin, orgId);
  return jsonOk({ id: data.id });
}
