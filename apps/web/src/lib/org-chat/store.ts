// Group chat of an organisation's members, server side (service role). Same engine and answer
// shapes as the event chats (lib/event-chat), so the app reuses its chat screen. The difference:
// who may read is not a join button but the org itself — the team or an active membership,
// checked live on every request (org_chat_eligible in 20261222e_org_chats.sql).
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { chatName, groupReactions, PAGE_SIZE, previewText, type ChatPhoto, type ReactionRow } from "@/lib/event-chat/rules";

/** Same private bucket as the event chats, under org/<account>/<member>/. */
export const BUCKET = "event-chat";
const SIGNED_URL_SECONDS = 24 * 60 * 60;

/** The app tells org chats from event chats by this prefix on the id. */
export const ORG_CHAT_PREFIX = "org-";
export const chatId = (orgId: string) => `${ORG_CHAT_PREFIX}${orgId}`;
export const orgPhotoFolder = (orgId: string, memberId: string) => `org/${orgId}/${memberId}`.toLowerCase();

export interface ChatOrg {
  id: string;
  name: string;
  avatar_url: string | null;
}

export interface Member {
  id: string;
  account_id: string;
  wallet: string;
  muted: boolean;
  last_read_at: string;
  left_at: string | null;
  removed_at: string | null;
}

interface MessageRow {
  id: string;
  member_id: string;
  body: string;
  photos: ChatPhoto[];
  reply_to_id: string | null;
  created_at: string;
  deleted_at: string | null;
}

const MEMBER_COLS = "id, account_id, wallet, muted, last_read_at, left_at, removed_at";
const MESSAGE_COLS = "id, member_id, body, photos, reply_to_id, created_at, deleted_at";

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export async function loadOrg(admin: SupabaseClient, id: string): Promise<ChatOrg | null> {
  const row = must(await admin.from("accounts").select("id, name, avatar_url, account_type").eq("id", id).maybeSingle()) as
    (ChatOrg & { account_type: string }) | null;
  if (!row || row.account_type !== "organisation") return null;
  return { id: row.id, name: row.name || "Organisation", avatar_url: row.avatar_url ?? null };
}

export async function eligibleWallets(admin: SupabaseClient, orgId: string): Promise<Set<string>> {
  const rows = (must(await admin.rpc("org_chat_eligible", { p_account: orgId })) ?? []) as { wallet: string }[];
  return new Set(rows.map((r) => r.wallet));
}

/** Owners and admins: they moderate (delete others' messages, remove people). */
export async function teamWallets(admin: SupabaseClient, orgId: string): Promise<Set<string>> {
  const rows = must(await admin.from("account_owners").select("wallet_address")
    .eq("account_id", orgId).in("role", ["owner", "admin"])) ?? [];
  return new Set(rows.map((r) => String(r.wallet_address).toLowerCase()));
}

export async function syncMembers(admin: SupabaseClient, orgId: string): Promise<void> {
  const { error } = await admin.rpc("org_chat_sync", { p_account: orgId });
  if (error) console.error("[org-chat] sync", error.message);
}

export async function loadMember(admin: SupabaseClient, orgId: string, wallet: string): Promise<Member | null> {
  return must(await admin.from("org_chat_members").select(MEMBER_COLS)
    .eq("account_id", orgId).eq("wallet", wallet).maybeSingle()) as Member | null;
}

export const isActive = (m: Member | null): m is Member => !!m && !m.left_at && !m.removed_at;

/** Back in after leaving. Someone the team removed stays out. */
export async function rejoin(admin: SupabaseClient, orgId: string, wallet: string): Promise<Member | "removed" | "no_user"> {
  let existing = await loadMember(admin, orgId, wallet);
  if (!existing) {
    await syncMembers(admin, orgId);
    existing = await loadMember(admin, orgId, wallet);
    if (!existing) return "no_user";
  }
  if (existing.removed_at) return "removed";
  if (!existing.left_at) return existing;
  return must(await admin.from("org_chat_members").update({ left_at: null, last_read_at: new Date().toISOString() })
    .eq("id", existing.id).select(MEMBER_COLS).single()) as Member;
}

/** People in the chat: rows that are active AND still allowed in. */
export async function activeMemberIds(admin: SupabaseClient, orgId: string, eligible: Set<string>): Promise<string[]> {
  const rows = must(await admin.from("org_chat_members").select("id, wallet").eq("account_id", orgId)
    .is("left_at", null).is("removed_at", null).order("joined_at").limit(2000)) ?? [];
  return rows.filter((r) => eligible.has(String(r.wallet))).map((r) => r.id as string);
}

export interface Person {
  member_id: string;
  name: string;
  username: string | null;
  avatar_url: string | null;
  organiser: boolean;
}

export async function loadPeople(admin: SupabaseClient, memberIds: string[], team: Set<string>): Promise<Map<string, Person>> {
  const ids = [...new Set(memberIds)];
  if (ids.length === 0) return new Map();
  const rows = must(await admin.from("org_chat_members")
    .select("id, wallet, user:users!org_chat_members_user_id_fkey(username, display_name, profile_picture_url)").in("id", ids)) ?? [];
  return new Map(rows.map((r) => {
    const u = (Array.isArray(r.user) ? r.user[0] : r.user) as
      { username: string | null; display_name: string | null; profile_picture_url: string | null } | null;
    const username = u?.username && !/^0x/i.test(u.username) ? u.username : null;
    return [r.id as string, {
      member_id: r.id as string, name: chatName(u), username,
      avatar_url: u?.profile_picture_url ?? null, organiser: team.has(String(r.wallet)),
    }];
  }));
}

async function signPhotos(admin: SupabaseClient, paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const { data, error } = await admin.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
  if (error) throw new Error(error.message);
  return new Map((data ?? []).filter((d) => d.path && d.signedUrl).map((d) => [d.path as string, d.signedUrl]));
}

export async function loadMessages(admin: SupabaseClient, orgId: string, me: Member, team: Set<string>, before?: string) {
  let q = admin.from("org_chat_messages").select(MESSAGE_COLS).eq("account_id", orgId).is("hidden_at", null)
    .order("created_at", { ascending: false }).limit(PAGE_SIZE);
  if (before) q = q.lt("created_at", before);
  const rows = (must(await q) ?? []) as MessageRow[];
  return { messages: await present(admin, rows, me, team), has_more: rows.length === PAGE_SIZE };
}

async function present(admin: SupabaseClient, rows: MessageRow[], me: Member, team: Set<string>) {
  const ids = rows.map((r) => r.id);
  const replyIds = [...new Set(rows.map((r) => r.reply_to_id).filter((x): x is string => !!x))];
  const [replies, reactions, urls] = await Promise.all([
    replyIds.length
      ? admin.from("org_chat_messages").select(MESSAGE_COLS).in("id", replyIds).is("hidden_at", null).then((r) => (must(r) ?? []) as MessageRow[])
      : Promise.resolve([] as MessageRow[]),
    ids.length
      ? admin.from("org_chat_reactions").select("message_id, member_id, emoji").in("message_id", ids).order("created_at")
          .then((r) => (must(r) ?? []) as ReactionRow[])
      : Promise.resolve([] as ReactionRow[]),
    signPhotos(admin, rows.filter((r) => !r.deleted_at).flatMap((r) => r.photos.map((p) => p.path))),
  ]);
  const people = await loadPeople(admin, [...rows, ...replies].map((r) => r.member_id), team);
  const replyById = new Map(replies.map((r) => [r.id, r]));
  const grouped = groupReactions(reactions, me.id);
  return rows.map((r) => {
    const p = people.get(r.member_id);
    const quoted = r.reply_to_id ? replyById.get(r.reply_to_id) : undefined;
    const deleted = !!r.deleted_at;
    return {
      id: r.id,
      member_id: r.member_id,
      name: p?.name ?? "Mitglied",
      username: p?.username ?? null,
      avatar_url: p?.avatar_url ?? null,
      organiser: p?.organiser ?? false,
      own: r.member_id === me.id,
      body: deleted ? "" : r.body,
      photos: deleted ? [] : r.photos.flatMap((x) => {
        const url = urls.get(x.path);
        return url ? [{ ...x, url }] : [];
      }),
      reply_to: quoted && !deleted
        ? {
            id: quoted.id,
            name: people.get(quoted.member_id)?.name ?? "Mitglied",
            text: quoted.deleted_at ? "Nachricht gelöscht" : previewText(quoted.body, quoted.photos.length),
          }
        : null,
      reactions: deleted ? [] : grouped.get(r.id) ?? [],
      created_at: r.created_at,
      deleted,
    };
  });
}

export async function loadPhotos(admin: SupabaseClient, orgId: string, team: Set<string>, before?: string) {
  let q = admin.from("org_chat_messages").select(MESSAGE_COLS).eq("account_id", orgId)
    .is("hidden_at", null).is("deleted_at", null).neq("photos", "[]")
    .order("created_at", { ascending: false }).limit(PAGE_SIZE);
  if (before) q = q.lt("created_at", before);
  const rows = (must(await q) ?? []) as MessageRow[];
  const [urls, people] = await Promise.all([
    signPhotos(admin, rows.flatMap((r) => r.photos.map((p) => p.path))),
    loadPeople(admin, rows.map((r) => r.member_id), team),
  ]);
  return {
    photos: rows.flatMap((r) => r.photos.flatMap((p) => {
      const url = urls.get(p.path);
      return url ? [{ ...p, url, name: people.get(r.member_id)?.name ?? "Mitglied", created_at: r.created_at }] : [];
    })),
    next_before: rows.length === PAGE_SIZE ? rows[rows.length - 1].created_at : null,
  };
}

/** Inbox rows in the event-chat shape (event_id carries the prefixed chat id). */
export async function loadInbox(admin: SupabaseClient, wallet: string) {
  const rows = (must(await admin.rpc("org_chat_inbox", { p_wallet: wallet })) ?? []) as {
    account_id: string; title: string; image_url: string | null; muted: boolean; unread: number;
    last_at: string; last_body: string | null; last_photos: number | null; last_member_id: string | null; last_wallet: string | null;
  }[];
  const people = await loadPeople(admin, rows.map((r) => r.last_member_id).filter((x): x is string => !!x), new Set());
  return rows.map((r) => ({
    event_id: chatId(r.account_id), title: r.title, image_url: r.image_url, event_date: null,
    muted: r.muted, unread: Number(r.unread), last_at: r.last_at,
    preview: r.last_member_id
      ? `${r.last_wallet === wallet ? "Du" : people.get(r.last_member_id)?.name ?? "Mitglied"}: ${previewText(r.last_body, r.last_photos ?? 0)}`
      : null,
  }));
}

/** Tells open chats to refetch; carries no content (the channel is public). */
export async function pingChat(orgId: string): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  try {
    const res = await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      // Same topic scheme the app's chat hook listens on: event-chat:<chat id>.
      body: JSON.stringify({ messages: [{ topic: `event-chat:${chatId(orgId)}`, event: "changed", payload: {}, private: false }] }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) console.error("[org-chat] ping", res.status);
  } catch (err) {
    console.error("[org-chat] ping failed (non-fatal)", err);
  }
}

export async function pushChat(wallets: string[], org: ChatOrg, body: string): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  // An empty list would be a broadcast to every device.
  if (!url || !key || wallets.length === 0) return;
  try {
    const res = await fetch(`${url}/functions/v1/send-notification`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        type: "direct_message", walletAddresses: wallets, title: org.name.slice(0, 60), body: body.slice(0, 180),
        data: { type: "org_chat", orgId: org.id },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error("[org-chat] push", res.status);
  } catch (err) {
    console.error("[org-chat] push failed (non-fatal)", err);
  }
}
