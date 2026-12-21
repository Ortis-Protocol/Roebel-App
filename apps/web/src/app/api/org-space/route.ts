import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifySignedRequest, failResponse, jsonOk, jsonFail } from "@/lib/signed-request/verify";
import { ORG_SPACE_SCOPE, type OrgSpaceAction } from "@/lib/signed-request/message";
import { roleInAccount, canManage } from "@/lib/tickets/authz";
import { assertTicketsEnabled } from "@/lib/tickets/flags";
import { createSupabaseAlertPush } from "@/lib/passkey/alert-push";
import { canRemove, parseSpaceItem, upcoming, type SpaceRole } from "@/lib/org-space";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS: readonly OrgSpaceAction[] = ["space_list", "space_post", "space_remove", "space_rsvp"];
type Admin = ReturnType<typeof createAdminClient>;

type ItemRow = {
  id: string; account_id: string; author_wallet: string; kind: "post" | "event"; title: string | null; body: string;
  starts_at: string | null; location: string | null; created_at: string;
};

const ITEM_COLS = "id, account_id, author_wallet, kind, title, body, starts_at, location, created_at";

/**
 * Who the signer is for this org's members-only area: the team (owner/admin), a member (an active
 * membership, or a staff role without admin rights), or nobody. This is the only door to the data.
 */
async function spaceRole(admin: Admin, orgId: string, wallet: string): Promise<SpaceRole | null> {
  const role = await roleInAccount(admin, orgId, wallet);
  if (canManage(role)) return "team";
  if (role) return "member";
  const { data } = await admin.from("org_memberships").select("status")
    .eq("account_id", orgId).eq("wallet_address", wallet).maybeSingle();
  return data?.status === "active" ? "member" : null;
}

async function people(admin: Admin, wallets: string[]) {
  if (!wallets.length) return new Map<string, { name: string; avatar: string | null }>();
  const { data } = await admin.from("users").select("wallet_address, display_name, username, profile_picture_url").in("wallet_address", wallets);
  return new Map((data ?? []).map((u) => [String(u.wallet_address).toLowerCase(), {
    name: (u.display_name as string | null)?.trim() || (u.username ? `@${u.username}` : "Mitglied"),
    avatar: (u.profile_picture_url as string | null) ?? null,
  }]));
}

/** Push without content: the text never leaves our server, only that something new is there. */
async function notifyMembers(admin: Admin, orgId: string, orgName: string, exceptWallet: string, kind: "post" | "event") {
  const { data } = await admin.from("org_memberships").select("wallet_address").eq("account_id", orgId).eq("status", "active").limit(2000);
  const push = createSupabaseAlertPush(admin);
  for (const row of data ?? []) {
    const w = String(row.wallet_address);
    if (w === exceptWallet) continue;
    try {
      const tokens = await push.tokensFor(w);
      if (tokens.length) {
        await push.send(tokens, {
          title: kind === "event" ? "Neuer Termin im Mitgliederbereich" : "Neuer Beitrag im Mitgliederbereich",
          body: orgName, data: { type: "org_space", orgId },
        });
      }
    } catch {
      console.warn("[org-space] push failed");
    }
  }
}

// POST signed (scope roebel-orgspace-v1); every action names { org_account_id } and needs the
// signer to be on the team or an active member:
//   space_list                                                      → { org_name, role, posts, events }
//   space_post   { kind: post|event, body, title?, starts_at?, location? } → { id }  (events: team only)
//   space_remove { id }                                             → { ok }  (author or team)
//   space_rsvp   { id, going: boolean }                             → { going_count, i_am_going }
export async function POST(request: NextRequest) {
  const v = await verifySignedRequest<OrgSpaceAction>(await request.json().catch(() => null), {
    scope: ORG_SPACE_SCOPE, actions: ACTIONS, headers: request.headers,
  });
  if (!v.ok) return failResponse(v);
  const admin = createAdminClient();
  const wallet = v.wallet.toLowerCase();
  if (!(await assertTicketsEnabled(admin, "org_space_enabled", wallet))) {
    return jsonFail(403, "NOT_ENABLED", "Der Mitgliederbereich ist noch nicht freigeschaltet.");
  }
  const orgId = String(v.payload.org_account_id ?? "");
  if (!UUID_RE.test(orgId)) return jsonFail(400, "BAD_REQUEST", "org_account_id fehlt");
  const { data: org } = await admin.from("accounts").select("id, name, account_type").eq("id", orgId).maybeSingle();
  if (!org || org.account_type !== "organisation") return jsonFail(404, "NOT_FOUND", "Organisation nicht gefunden");
  const role = await spaceRole(admin, orgId, wallet);
  if (!role) return jsonFail(403, "NOT_MEMBER", "Nur für Mitglieder.");

  if (v.action === "space_list") {
    const [posts, events] = await Promise.all([
      admin.from("org_space_items").select(ITEM_COLS)
        .eq("account_id", orgId).eq("kind", "post").is("deleted_at", null).order("created_at", { ascending: false }).limit(100),
      admin.from("org_space_items").select(ITEM_COLS)
        .eq("account_id", orgId).eq("kind", "event").is("deleted_at", null)
        .gte("starts_at", new Date(Date.now() - 6 * 3600_000).toISOString()).order("starts_at", { ascending: true }).limit(50),
    ]);
    if (posts.error || events.error) return jsonFail(500, "DB_ERROR", "Konnte nicht geladen werden.");
    const postRows = (posts.data ?? []) as ItemRow[];
    const eventRows = upcoming((events.data ?? []) as ItemRow[]);
    const { data: rsvps } = eventRows.length
      ? await admin.from("org_space_rsvps").select("item_id, wallet_address").in("item_id", eventRows.map((e) => e.id))
      : { data: [] };
    const going = new Map<string, string[]>();
    for (const r of rsvps ?? []) going.set(r.item_id as string, [...(going.get(r.item_id as string) ?? []), String(r.wallet_address)]);
    const names = await people(admin, [...new Set([
      ...[...postRows, ...eventRows].map((r) => r.author_wallet),
      ...(role === "team" ? [...going.values()].flat() : []),
    ])]);
    const view = (r: ItemRow) => {
      const g = going.get(r.id) ?? [];
      return {
        id: r.id, kind: r.kind, title: r.title, body: r.body, starts_at: r.starts_at, location: r.location, created_at: r.created_at,
        author: names.get(r.author_wallet) ?? { name: "Mitglied", avatar: null },
        mine: r.author_wallet === wallet, can_remove: canRemove(r, wallet, role),
        going_count: g.length, i_am_going: g.includes(wallet),
        // Who comes is for the people who organise it; members see the count.
        going_names: role === "team" ? g.map((w) => names.get(w)?.name ?? "Mitglied") : null,
      };
    };
    return jsonOk({ org_name: org.name, role, posts: postRows.map(view), events: eventRows.map(view) });
  }

  if (v.action === "space_post") {
    const parsed = parseSpaceItem(v.payload, role);
    if (!parsed.ok) return jsonFail(400, "BAD_ITEM", parsed.message);
    const { data, error } = await admin.from("org_space_items")
      .insert({ account_id: orgId, author_wallet: wallet, ...parsed.value }).select("id").single();
    if (error || !data) return jsonFail(500, "DB_ERROR", "Konnte nicht gespeichert werden.");
    // Only what the team posts rings the members' phones; member chatter does not.
    if (role === "team") await notifyMembers(admin, orgId, org.name as string, wallet, parsed.value.kind);
    return jsonOk({ id: data.id });
  }

  const id = String(v.payload.id ?? "");
  if (!UUID_RE.test(id)) return jsonFail(400, "BAD_REQUEST", "id fehlt");
  const { data: item } = await admin.from("org_space_items").select("id, author_wallet, kind, deleted_at")
    .eq("id", id).eq("account_id", orgId).maybeSingle();
  if (!item || item.deleted_at) return jsonFail(404, "NOT_FOUND", "Nicht mehr da.");

  if (v.action === "space_remove") {
    if (!canRemove(item as { author_wallet: string }, wallet, role)) return jsonFail(403, "FORBIDDEN", "Das darfst du nicht löschen.");
    const { error } = await admin.from("org_space_items").update({ deleted_at: new Date().toISOString(), deleted_by: wallet }).eq("id", id);
    if (error) return jsonFail(500, "DB_ERROR", "Das hat nicht geklappt.");
    return jsonOk({ ok: true });
  }

  // space_rsvp
  if (item.kind !== "event") return jsonFail(400, "BAD_REQUEST", "Nur bei Terminen.");
  const goingNow = v.payload.going === true;
  const { error } = goingNow
    ? await admin.from("org_space_rsvps").upsert({ item_id: id, wallet_address: wallet }, { onConflict: "item_id,wallet_address", ignoreDuplicates: true })
    : await admin.from("org_space_rsvps").delete().eq("item_id", id).eq("wallet_address", wallet);
  if (error) return jsonFail(500, "DB_ERROR", "Das hat nicht geklappt.");
  const { count } = await admin.from("org_space_rsvps").select("item_id", { count: "exact", head: true }).eq("item_id", id);
  return jsonOk({ going_count: count ?? 0, i_am_going: goingNow });
}
