import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifySignedRequest, failResponse, jsonOk, jsonFail } from "@/lib/signed-request/verify";
import { ORG_HANDOVER_SCOPE, type OrgHandoverAction } from "@/lib/signed-request/message";
import { roleInAccount } from "@/lib/tickets/authz";
import { assertTicketsEnabled } from "@/lib/tickets/flags";
import { pushToWallets } from "@/lib/live/server";
import { acceptFailure, effectiveStatus, parseHandoverStart, type HandoverStatus } from "@/lib/org-handover";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS: readonly OrgHandoverAction[] = [
  "handover_status", "handover_start", "handover_cancel", "handover_view", "handover_accept", "handover_decline",
];
type Admin = ReturnType<typeof createAdminClient>;
type HandoverRow = {
  id: string; account_id: string; from_wallet: string; to_wallet: string; from_after: string;
  message: string | null; status: HandoverStatus; created_at: string; expires_at: string; decided_at: string | null;
};
type Person = { wallet_address: string; username: string | null; avatar_url: string | null };

/** Username and picture per wallet (lowercase keys). Wallets go to the app only to pick a person. */
async function people(admin: Admin, wallets: string[]): Promise<Map<string, Person>> {
  const unique = [...new Set(wallets.map((w) => w.toLowerCase()))];
  if (!unique.length) return new Map();
  const { data } = await admin.from("users").select("wallet_address, username, profile_picture_url").in("wallet_address", unique);
  return new Map((data ?? []).map((u) => {
    const w = String(u.wallet_address).toLowerCase();
    return [w, { wallet_address: w, username: (u.username as string | null) ?? null, avatar_url: (u.profile_picture_url as string | null) ?? null }];
  }));
}

const personOf = (map: Map<string, Person>, wallet: string): Person =>
  map.get(wallet) ?? { wallet_address: wallet, username: null, avatar_url: null };

async function orgOf(admin: Admin, id: string) {
  const { data } = await admin.from("accounts").select("id, name, avatar_url").eq("id", id).maybeSingle();
  return data ? { id: data.id as string, name: (data.name as string) ?? "Organisation", avatar_url: (data.avatar_url as string | null) ?? null } : null;
}

async function loadHandover(admin: Admin, id: string): Promise<HandoverRow | null> {
  const { data } = await admin.from("org_handovers").select("*").eq("id", id).maybeSingle();
  return (data as HandoverRow | null) ?? null;
}

// POST signed (scope roebel-orghandover-v1):
//   owner of { org_account_id }:
//     handover_status                               → { handover, candidates, enabled }
//     handover_start  { to_wallet, from_after, message? } → { id }   (needs the pilot flag)
//     handover_cancel                               → { ok }
//   successor (or the owner who asked), by { id }:
//     handover_view                                 → { handover, org, from, to, role }
//     handover_accept                               → { ok, org_account_id }
//     handover_decline                              → { ok }
export async function POST(request: NextRequest) {
  const v = await verifySignedRequest<OrgHandoverAction>(await request.json().catch(() => null), {
    scope: ORG_HANDOVER_SCOPE, actions: ACTIONS, headers: request.headers,
  });
  if (!v.ok) return failResponse(v);
  const admin = createAdminClient();
  const wallet = v.wallet.toLowerCase();

  // ── Successor side ────────────────────────────────────────────────────────
  if (v.action === "handover_view" || v.action === "handover_accept" || v.action === "handover_decline") {
    const id = String(v.payload.id ?? "");
    if (!UUID_RE.test(id)) return jsonFail(400, "BAD_REQUEST", "id fehlt");
    const h = await loadHandover(admin, id);
    if (!h || (h.to_wallet !== wallet && h.from_wallet !== wallet)) {
      return jsonFail(404, "NOT_FOUND", "Diese Anfrage gibt es nicht.");
    }
    const org = await orgOf(admin, h.account_id);

    if (v.action === "handover_view") {
      const map = await people(admin, [h.from_wallet, h.to_wallet]);
      return jsonOk({
        handover: { id: h.id, status: effectiveStatus(h), from_after: h.from_after, message: h.message, created_at: h.created_at, expires_at: h.expires_at },
        org, from: personOf(map, h.from_wallet), to: personOf(map, h.to_wallet),
        role: h.to_wallet === wallet ? "successor" : "owner",
      });
    }

    if (h.to_wallet !== wallet) return jsonFail(403, "FORBIDDEN", "Diese Anfrage ist nicht an dich gerichtet.");
    const map = await people(admin, [wallet]);
    const who = personOf(map, wallet).username ?? "Die Person";

    if (v.action === "handover_decline") {
      if (effectiveStatus(h) !== "pending") return jsonFail(409, "NOT_PENDING", acceptFailure(effectiveStatus(h) === "expired" ? "expired" : "not_pending"));
      const { error } = await admin.from("org_handovers").update({ status: "declined", decided_at: new Date().toISOString() })
        .eq("id", id).eq("status", "pending");
      if (error) return jsonFail(500, "DB_ERROR", "Das hat nicht geklappt.");
      await pushToWallets([h.from_wallet], "Übergabe abgelehnt", `${who} übernimmt ${org?.name ?? "die Organisation"} nicht.`,
        { type: "org_handover", handoverId: h.id });
      return jsonOk({ ok: true });
    }

    // handover_accept
    const { data: result, error } = await admin.rpc("accept_org_handover", { p_id: id, p_wallet: wallet });
    if (error) return jsonFail(500, "DB_ERROR", "Das hat nicht geklappt.");
    if (result !== "ok") return jsonFail(409, "NOT_ACCEPTED", acceptFailure(String(result)));
    await pushToWallets([h.from_wallet], "Übergabe angenommen", `${who} ist jetzt Inhaber von ${org?.name ?? "eurer Organisation"}.`,
      { type: "org_handover", handoverId: h.id });
    return jsonOk({ ok: true, org_account_id: h.account_id });
  }

  // ── Owner side ────────────────────────────────────────────────────────────
  const orgId = String(v.payload.org_account_id ?? "");
  if (!UUID_RE.test(orgId)) return jsonFail(400, "BAD_REQUEST", "org_account_id fehlt");
  if ((await roleInAccount(admin, orgId, wallet)) !== "owner") {
    return jsonFail(403, "FORBIDDEN", "Nur Inhaber können die Organisation übergeben.");
  }
  const enabled = await assertTicketsEnabled(admin, "org_handover_enabled", wallet);
  const { data: openRow } = await admin.from("org_handovers").select("*").eq("account_id", orgId).eq("status", "pending").maybeSingle();
  let open = openRow as HandoverRow | null;
  if (open && effectiveStatus(open) === "expired") {
    await admin.from("org_handovers").update({ status: "expired", decided_at: new Date().toISOString() }).eq("id", open.id);
    open = null;
  }

  if (v.action === "handover_status") {
    const [{ data: team }, { data: members }] = await Promise.all([
      admin.from("account_owners").select("wallet_address, role").eq("account_id", orgId),
      admin.from("org_memberships").select("wallet_address").eq("account_id", orgId).eq("status", "active").limit(500),
    ]);
    const roles = new Map<string, string>();
    for (const t of team ?? []) roles.set(String(t.wallet_address).toLowerCase(), String(t.role));
    for (const m of members ?? []) {
      const w = String(m.wallet_address).toLowerCase();
      if (!roles.has(w)) roles.set(w, "club");
    }
    roles.delete(wallet);
    const map = await people(admin, [...roles.keys(), ...(open ? [open.to_wallet] : [])]);
    const rank: Record<string, number> = { owner: 0, admin: 1, member: 2, club: 3 };
    const candidates = [...roles.entries()]
      .map(([w, role]) => ({ ...personOf(map, w), role }))
      .filter((c) => c.username) // nobody without a name: we never show a wallet instead
      .sort((a, b) => (rank[a.role] ?? 9) - (rank[b.role] ?? 9) || a.username!.localeCompare(b.username!, "de"));
    return jsonOk({
      enabled, candidates,
      handover: open ? {
        id: open.id, status: "pending", from_after: open.from_after, message: open.message,
        created_at: open.created_at, expires_at: open.expires_at, to: personOf(map, open.to_wallet),
      } : null,
    });
  }

  if (v.action === "handover_cancel") {
    if (!open) return jsonOk({ ok: true });
    const { error } = await admin.from("org_handovers").update({ status: "cancelled", decided_at: new Date().toISOString() })
      .eq("id", open.id).eq("status", "pending");
    if (error) return jsonFail(500, "DB_ERROR", "Das hat nicht geklappt.");
    return jsonOk({ ok: true });
  }

  // handover_start
  if (!enabled) return jsonFail(403, "NOT_ENABLED", "Die Übergabe ist für dich noch nicht freigeschaltet.");
  if (open) return jsonFail(409, "ALREADY_OPEN", "Es läuft schon eine Anfrage. Zieh sie zurück, um jemand anderen zu fragen.");
  const parsed = parseHandoverStart(v.payload, wallet);
  if (!parsed.ok) return jsonFail(400, "BAD_HANDOVER", parsed.message);
  const map = await people(admin, [parsed.value.to_wallet, wallet]);
  if (!map.get(parsed.value.to_wallet)?.username) return jsonFail(400, "BAD_HANDOVER", "Diese Person ist nicht auf Ortis.");
  const { data, error } = await admin.from("org_handovers")
    .insert({ account_id: orgId, from_wallet: wallet, ...parsed.value }).select("id").single();
  if (error?.code === "23505") return jsonFail(409, "ALREADY_OPEN", "Es läuft schon eine Anfrage.");
  if (error || !data) return jsonFail(500, "DB_ERROR", "Konnte nicht gesendet werden.");
  const org = await orgOf(admin, orgId);
  const from = personOf(map, wallet).username ?? "Jemand";
  await pushToWallets([parsed.value.to_wallet], "Möchtest du übernehmen?",
    `${from} möchte dir ${org?.name ?? "eine Organisation"} übergeben.`, { type: "org_handover", handoverId: data.id as string });
  return jsonOk({ id: data.id });
}
