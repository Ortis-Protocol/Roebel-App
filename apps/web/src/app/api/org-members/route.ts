import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifySignedRequest, failResponse, jsonOk, jsonFail } from "@/lib/signed-request/verify";
import { ORG_MEMBERS_SCOPE, type OrgMembersAction } from "@/lib/signed-request/message";
import { roleInAccount, canManage } from "@/lib/tickets/authz";
import { assertTicketsEnabled } from "@/lib/tickets/flags";
import { createSupabaseAlertPush } from "@/lib/passkey/alert-push";
import {
  decisionOutcome, joinOutcome, parseAnswers, parseSettings, settingsFromRow,
  type Decision, type MembershipStatus,
} from "@/lib/org-members";
import { duesFromRow, parseDues } from "@/lib/org-dues";
import { DuesError, cancelDues, duesForMembers, endDuesQuietly, ownDues, startDuesCheckout } from "@/lib/org-dues-stripe";
import { connectedAccountRow } from "@/lib/tickets/connect-status";
import { credentialDeps } from "@/lib/credentials/runtime";
import { memberCredentials } from "@/lib/org-member-credential";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WALLET_RE = /^0x[a-f0-9]{40}$/;
const ACTIONS: readonly OrgMembersAction[] = [
  "member_status", "member_join", "member_leave", "member_dues_start", "member_dues_cancel",
  "member_credential",
  "admin_list", "admin_decide", "admin_settings_save",
];
type Admin = ReturnType<typeof createAdminClient>;

async function loadOrg(admin: Admin, orgId: string) {
  const { data } = await admin.from("accounts").select("id, name, account_type").eq("id", orgId).maybeSingle();
  return data && data.account_type === "organisation" ? (data as { id: string; name: string }) : null;
}

async function loadSettings(admin: Admin, orgId: string) {
  const { data } = await admin.from("org_membership_settings")
    .select("enabled, require_approval, questions, welcome_message, dues_enabled, dues_amount_cents, dues_interval")
    .eq("account_id", orgId).maybeSingle();
  return { ...settingsFromRow(data), ...duesFromRow(data) };
}

async function activeCount(admin: Admin, orgId: string): Promise<number> {
  const { count } = await admin.from("org_memberships").select("id", { count: "exact", head: true })
    .eq("account_id", orgId).eq("status", "active");
  return count ?? 0;
}

/**
 * The Mitgliedsausweis side of a membership, or null when the credential register is off, not
 * configured or not answering: membership works without it and never fails because of it.
 */
async function loadCredentials(admin: Admin, orgId: string, members: { wallet: string; requestedAt: string | null }[]) {
  try {
    const { data } = await admin.from("app_settings").select("value").eq("key", "credentials_enabled").maybeSingle();
    if (String(data?.value ?? "").trim() !== "true") return null;
    const deps = credentialDeps();
    return deps ? await memberCredentials(deps.store, orgId, members, Date.now()) : null;
  } catch (err) {
    console.error("[org-members] credentials", err instanceof Error ? err.message : "failed");
    return null;
  }
}

/** Push to a set of wallets; never fails the request (a missed push is not worth a 500). */
async function notify(admin: Admin, wallets: string[], title: string, body: string, data: Record<string, string>) {
  const push = createSupabaseAlertPush(admin);
  for (const wallet of wallets) {
    try {
      const tokens = await push.tokensFor(wallet);
      if (tokens.length) await push.send(tokens, { title, body, data });
    } catch {
      console.warn("[org-members] push failed");
    }
  }
}

// GET ?org=<uuid> — public: whether the org takes members, its questions and the member count.
// Never the member list (membership can be sensitive). Same answer for everyone.
export async function GET(request: NextRequest) {
  const orgId = request.nextUrl.searchParams.get("org") ?? "";
  if (!UUID_RE.test(orgId)) return jsonFail(400, "BAD_REQUEST", "org fehlt");
  const admin = createAdminClient();
  if (!(await loadOrg(admin, orgId))) return jsonFail(404, "NOT_FOUND", "Organisation nicht gefunden");
  const s = await loadSettings(admin, orgId);
  return jsonOk({
    enabled: s.enabled,
    require_approval: s.require_approval,
    questions: s.enabled ? s.questions : [],
    member_count: s.enabled ? await activeCount(admin, orgId) : 0,
    // Dues are public like on any club page: the amount is part of the offer.
    dues: s.enabled && s.dues_enabled ? { amount_cents: s.dues_amount_cents, interval: s.dues_interval } : null,
  });
}

// POST signed (scope roebel-orgmembers-v1); every action names { org_account_id }:
//   member_status                                  → { status, welcome_message?, dues, credential }
//   member_join     { answers: string[] }          → { status, welcome_message? }
//   member_leave                                   → { status }
//   member_dues_start                              → { url, id } (Stripe Checkout, subscription)
//   member_dues_cancel                             → { dues } (runs to the end of the paid period)
//   member_credential { want: boolean }            → { credential } (asks for a Mitgliedsausweis, or takes it back)
//   admin_list      (owner/admin)                  → { settings, requests, members, credential_types }
//   admin_decide    (owner/admin) { wallet, decision: approve|decline|remove } → { status, credential_held }
//   admin_settings_save (owner/admin) { enabled, require_approval, questions, welcome_message } → { settings }
export async function POST(request: NextRequest) {
  const v = await verifySignedRequest<OrgMembersAction>(await request.json().catch(() => null), {
    scope: ORG_MEMBERS_SCOPE, actions: ACTIONS, headers: request.headers,
  });
  if (!v.ok) return failResponse(v);

  const admin = createAdminClient();
  if (!(await assertTicketsEnabled(admin, "org_membership_enabled", v.wallet))) {
    return jsonFail(403, "NOT_ENABLED", "Mitgliedschaften sind noch nicht freigeschaltet.");
  }
  const orgId = String(v.payload.org_account_id ?? "");
  if (!UUID_RE.test(orgId)) return jsonFail(400, "BAD_REQUEST", "org_account_id fehlt");
  const org = await loadOrg(admin, orgId);
  if (!org) return jsonFail(404, "NOT_FOUND", "Organisation nicht gefunden");
  const wallet = v.wallet.toLowerCase();

  const rowOf = async (w: string) => {
    const { data } = await admin.from("org_memberships").select("id, status, credential_requested_at")
      .eq("account_id", orgId).eq("wallet_address", w).maybeSingle();
    return data as { id: string; status: MembershipStatus; credential_requested_at: string | null } | null;
  };
  // { state } for one member, or null when this organisation has no membership credential to give.
  const credentialOf = async (w: string, requestedAt: string | null) => {
    const c = await loadCredentials(admin, orgId, [{ wallet: w, requestedAt }]);
    return c?.types.length ? { state: c.states.get(w) ?? "none" } : null;
  };

  // ── Member side ──────────────────────────────────────────────────────────
  if (v.action === "member_status") {
    const row = await rowOf(wallet);
    const settings = row?.status === "active" ? await loadSettings(admin, orgId) : null;
    const dues = settings?.dues_enabled
      ? {
        amount_cents: settings.dues_amount_cents, interval: settings.dues_interval,
        ...(await ownDues(admin, orgId, wallet).catch(() => null)),
      }
      : null;
    const credential = row?.status === "active" ? await credentialOf(wallet, row.credential_requested_at) : null;
    return jsonOk({ status: row?.status ?? null, welcome_message: settings?.welcome_message ?? null, dues, credential });
  }

  if (v.action === "member_credential") {
    if (typeof v.payload.want !== "boolean") return jsonFail(400, "BAD_REQUEST", "want fehlt");
    const want = v.payload.want;
    const row = await rowOf(wallet);
    if (row?.status !== "active") return jsonFail(409, "NOT_MEMBER", "Du bist kein Mitglied.");
    const current = await credentialOf(wallet, row.credential_requested_at);
    // Taking the wish back always works, also while the register is off.
    if (want && !current) return jsonFail(409, "NOT_AVAILABLE", "Diese Organisation stellt gerade keine Mitgliedsausweise aus.");
    if (want && current?.state !== "none") return jsonOk({ credential: current });
    const requestedAt = want ? new Date().toISOString() : null;
    const { error } = await admin.from("org_memberships").update({ credential_requested_at: requestedAt })
      .eq("id", row.id).eq("status", "active");
    if (error) return jsonFail(500, "DB_ERROR", "Das hat nicht geklappt. Bitte versuche es erneut.");
    return jsonOk({ credential: await credentialOf(wallet, requestedAt) });
  }

  if (v.action === "member_dues_start" || v.action === "member_dues_cancel") {
    const row = await rowOf(wallet);
    if (row?.status !== "active") return jsonFail(409, "NOT_MEMBER", "Du bist kein Mitglied.");
    try {
      if (v.action === "member_dues_cancel") return jsonOk({ dues: await cancelDues(admin, orgId, wallet) });
      return jsonOk(await startDuesCheckout(admin, org, wallet, await loadSettings(admin, orgId)));
    } catch (err) {
      if (err instanceof DuesError) return jsonFail(err.status, err.code, err.message);
      console.error("[org-members] dues", err);
      return jsonFail(502, "STRIPE_ERROR", "Das hat nicht geklappt. Bitte versuche es erneut.");
    }
  }

  if (v.action === "member_join") {
    const settings = await loadSettings(admin, orgId);
    if (!settings.enabled) return jsonFail(409, "NOT_OPEN", "Diese Organisation nimmt gerade keine Mitglieder auf.");
    const { data: user } = await admin.from("users").select("wallet_address").eq("wallet_address", wallet).maybeSingle();
    if (!user) return jsonFail(403, "NO_PROFILE", "Bitte lege zuerst dein Profil an.");
    const answers = parseAnswers(settings.questions, v.payload.answers);
    if (!answers.ok) return jsonFail(400, "BAD_ANSWERS", answers.message);
    const row = await rowOf(wallet);
    const outcome = joinOutcome(row?.status ?? null, settings.require_approval);
    if (!outcome.ok) return jsonFail(409, outcome.code, outcome.message);
    const now = new Date().toISOString();
    const { error } = await admin.from("org_memberships").upsert({
      account_id: orgId, wallet_address: wallet, status: outcome.status, answers: answers.value,
      created_at: now, decided_at: outcome.status === "active" ? now : null, decided_by: null,
      credential_requested_at: null,
    }, { onConflict: "account_id,wallet_address" });
    if (error) return jsonFail(500, "DB_ERROR", "Das hat nicht geklappt. Bitte versuche es erneut.");

    if (outcome.status === "pending") {
      const { data: team } = await admin.from("account_owners").select("wallet_address, role")
        .eq("account_id", orgId).in("role", ["owner", "admin"]);
      await notify(admin, (team ?? []).map((t) => String(t.wallet_address).toLowerCase()),
        "Neue Mitgliedsanfrage", `Jemand möchte Mitglied bei ${org.name} werden.`,
        { type: "org_member_request", orgId });
    }
    return jsonOk({ status: outcome.status, welcome_message: outcome.status === "active" ? settings.welcome_message : null });
  }

  if (v.action === "member_leave") {
    const row = await rowOf(wallet);
    if (!row || (row.status !== "active" && row.status !== "pending")) return jsonFail(409, "NOT_MEMBER", "Du bist kein Mitglied.");
    // A withdrawn request disappears; an ended membership is kept as 'left' so the org's list stays honest.
    const { error } = row.status === "pending"
      ? await admin.from("org_memberships").delete().eq("id", row.id)
      : await admin.from("org_memberships").update({ status: "left", decided_at: new Date().toISOString(), decided_by: wallet, credential_requested_at: null }).eq("id", row.id);
    if (error) return jsonFail(500, "DB_ERROR", "Das hat nicht geklappt. Bitte versuche es erneut.");
    // Leaving ends the dues with the paid period (no refund, no further charge).
    if (row.status === "active") await endDuesQuietly(admin, orgId, wallet);
    return jsonOk({ status: null });
  }

  // ── Admin side ───────────────────────────────────────────────────────────
  if (!canManage(await roleInAccount(admin, orgId, wallet))) {
    return jsonFail(403, "FORBIDDEN", "Nur Inhaber oder Admins können Mitgliedschaften verwalten.");
  }

  if (v.action === "admin_list") {
    const settings = await loadSettings(admin, orgId);
    const { data: rows, error } = await admin.from("org_memberships")
      .select("wallet_address, status, answers, created_at, decided_at, credential_requested_at")
      .eq("account_id", orgId).in("status", ["pending", "active"]).order("created_at", { ascending: false }).limit(1000);
    if (error) return jsonFail(500, "DB_ERROR", "Liste konnte nicht geladen werden.");
    const wallets = (rows ?? []).map((r) => r.wallet_address as string);
    const { data: users } = wallets.length
      ? await admin.from("users").select("wallet_address, username, display_name, profile_picture_url").in("wallet_address", wallets)
      : { data: [] };
    const byWallet = new Map((users ?? []).map((u) => [String(u.wallet_address).toLowerCase(), u]));
    const activeWallets = (rows ?? []).filter((r) => r.status === "active").map((r) => r.wallet_address as string);
    const dues = settings.dues_enabled ? await duesForMembers(admin, orgId, activeWallets).catch(() => null) : null;
    const credentials = await loadCredentials(admin, orgId, (rows ?? []).filter((r) => r.status === "active")
      .map((r) => ({ wallet: r.wallet_address as string, requestedAt: r.credential_requested_at as string | null })));
    const people = (rows ?? []).map((r) => {
      const u = byWallet.get(r.wallet_address as string);
      return {
        wallet: r.wallet_address, status: r.status, answers: r.answers, created_at: r.created_at, decided_at: r.decided_at,
        username: u?.username ?? null, display_name: u?.display_name ?? null, avatar_url: u?.profile_picture_url ?? null,
        dues: dues?.get(r.wallet_address as string) ?? null,
        credential: credentials?.states.get(String(r.wallet_address).toLowerCase()) ?? null,
      };
    });
    return jsonOk({
      settings,
      dues_available: await assertTicketsEnabled(admin, "org_dues_enabled", v.wallet),
      payments_ready: !!(await connectedAccountRow(admin, orgId))?.charges_enabled,
      credential_types: credentials?.types ?? [],
      requests: people.filter((p) => p.status === "pending"),
      members: people.filter((p) => p.status === "active"),
    });
  }

  if (v.action === "admin_decide") {
    const target = String(v.payload.wallet ?? "").toLowerCase();
    const decision = String(v.payload.decision ?? "") as Decision;
    if (!WALLET_RE.test(target) || !["approve", "decline", "remove"].includes(decision)) {
      return jsonFail(400, "BAD_REQUEST", "wallet oder decision fehlt");
    }
    const row = await rowOf(target);
    const next = decisionOutcome(row?.status ?? null, decision);
    if (!row || !next) return jsonFail(409, "BAD_STATE", "Diese Anfrage ist nicht mehr offen.");
    const { error } = await admin.from("org_memberships")
      .update({
        status: next, decided_at: new Date().toISOString(), decided_by: wallet,
        ...(next === "removed" ? { credential_requested_at: null } : {}),
      }).eq("id", row.id).eq("status", row.status);
    if (error) return jsonFail(500, "DB_ERROR", "Das hat nicht geklappt. Bitte versuche es erneut.");
    if (next === "removed") await endDuesQuietly(admin, orgId, target);
    if (next === "active") {
      await notify(admin, [target], `Willkommen bei ${org.name}!`, "Deine Mitgliedsanfrage wurde angenommen.",
        { type: "org_member_welcome", orgId });
    }
    // Ending the membership does not end an issued credential: the admin revokes it separately.
    const left = next === "removed" ? await credentialOf(target, null) : null;
    return jsonOk({ status: next, credential_held: left?.state === "held" || left?.state === "offered" });
  }

  // admin_settings_save
  const parsed = parseSettings(v.payload);
  if (!parsed.ok) return jsonFail(400, "BAD_SETTINGS", parsed.message);
  // Dues are a pilot of their own (app_settings.org_dues_enabled); without it the stored dues stay as they are.
  let duesFields = {};
  if (await assertTicketsEnabled(admin, "org_dues_enabled", v.wallet)) {
    const dues = parseDues(v.payload);
    if (!dues.ok) return jsonFail(400, "BAD_SETTINGS", dues.message);
    if (dues.value.dues_enabled && !(await connectedAccountRow(admin, orgId))?.charges_enabled) {
      return jsonFail(409, "PAYMENTS_UNAVAILABLE", "Richte zuerst Zahlungen für eure Organisation ein, dann könnt ihr Beiträge annehmen.");
    }
    duesFields = dues.value;
  }
  const { error } = await admin.from("org_membership_settings").upsert({
    account_id: orgId, ...parsed.value, ...duesFields, updated_at: new Date().toISOString(), updated_by: wallet,
  }, { onConflict: "account_id" });
  if (error) return jsonFail(500, "DB_ERROR", "Einstellungen konnten nicht gespeichert werden.");
  return jsonOk({ settings: await loadSettings(admin, orgId), dues_available: Object.keys(duesFields).length > 0 });
}
