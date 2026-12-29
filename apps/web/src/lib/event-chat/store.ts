// Event chats, server side (service role). The route does HTTP; this file does the data.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { chatName, groupReactions, MECKY, PAGE_SIZE, previewText, type ChatPhoto, type ReactionRow } from "./rules";

export const BUCKET = "event-chat";
const SIGNED_URL_SECONDS = 24 * 60 * 60;

export interface ChatEvent {
  id: string;
  title: string;
  image_url: string | null;
  date: string | null;
  account_id: string | null;
}

export interface Member {
  id: string;
  event_id: string;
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
  /** Set on an answer from Mecky; member_id is then the person who asked. */
  bot_slug: string | null;
}

/** Shown to every app version as a normal chat member, so old versions need no update. */
const siteOrigin = (): string => (process.env.NEXT_PUBLIC_SITE_URL || "https://www.roebel.app").replace(/\/$/, "");
const botFace = () => ({ name: MECKY.name, avatar_url: `${siteOrigin()}/agents/mecky/tile.webp` });

const MEMBER_COLS = "id, event_id, wallet, muted, last_read_at, left_at, removed_at";
const MESSAGE_COLS = "id, member_id, body, photos, reply_to_id, created_at, deleted_at, bot_slug";

/** supabase-js returns errors instead of throwing; here every failed read is a failed request. */
function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export async function chatsEnabled(admin: SupabaseClient): Promise<boolean> {
  const { data, error } = await admin.from("app_settings").select("value").eq("key", "event_chats_enabled").maybeSingle();
  // No row = the migration has not run yet (or someone removed the switch): off.
  return !error && data?.value === "true";
}

export async function loadEvent(admin: SupabaseClient, id: string): Promise<ChatEvent | null> {
  return must(await admin.from("events").select("id, title, image_url, date, account_id")
    .eq("id", id).in("status", ["approved", "seeded"]).maybeSingle()) as ChatEvent | null;
}

export async function loadMember(admin: SupabaseClient, eventId: string, wallet: string): Promise<Member | null> {
  return must(await admin.from("event_chat_members").select(MEMBER_COLS)
    .eq("event_id", eventId).eq("wallet", wallet).maybeSingle()) as Member | null;
}

export const isActive = (m: Member | null): m is Member => !!m && !m.left_at && !m.removed_at;

/** Owners and admins of the organisation behind the event. */
export async function organiserWallets(admin: SupabaseClient, event: ChatEvent): Promise<Set<string>> {
  if (!event.account_id) return new Set();
  const rows = must(await admin.from("account_owners").select("wallet_address")
    .eq("account_id", event.account_id).in("role", ["owner", "admin"])) ?? [];
  return new Set(rows.map((r) => String(r.wallet_address).toLowerCase()));
}

export async function joinChat(admin: SupabaseClient, eventId: string, wallet: string): Promise<Member | "removed" | "no_user"> {
  const existing = await loadMember(admin, eventId, wallet);
  if (existing?.removed_at) return "removed";
  if (existing && !existing.left_at) return existing;
  if (existing) {
    return must(await admin.from("event_chat_members").update({ left_at: null, last_read_at: new Date().toISOString() })
      .eq("id", existing.id).select(MEMBER_COLS).single()) as Member;
  }
  const users = must(await admin.from("users").select("id").ilike("wallet_address", wallet).limit(1)) ?? [];
  if (!users[0]) return "no_user";
  // Two taps at once: the unique key keeps one row, the second reads it.
  must(await admin.from("event_chat_members")
    .upsert({ event_id: eventId, user_id: users[0].id, wallet }, { onConflict: "event_id,wallet", ignoreDuplicates: true }));
  const created = await loadMember(admin, eventId, wallet);
  if (!created) throw new Error("member missing after join");
  return created;
}

export async function memberCount(admin: SupabaseClient, eventId: string): Promise<number> {
  const { count, error } = await admin.from("event_chat_members").select("id", { count: "exact", head: true })
    .eq("event_id", eventId).is("left_at", null).is("removed_at", null);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export interface Person {
  member_id: string;
  name: string;
  username: string | null;
  avatar_url: string | null;
  organiser: boolean;
}

/** Name and picture for a set of members; people who left still own their messages. */
export async function loadPeople(admin: SupabaseClient, memberIds: string[], organisers: Set<string>): Promise<Map<string, Person>> {
  const ids = [...new Set(memberIds)];
  if (ids.length === 0) return new Map();
  const rows = must(await admin.from("event_chat_members")
    .select("id, wallet, user:users!event_chat_members_user_id_fkey(username, display_name, profile_picture_url)").in("id", ids)) ?? [];
  return new Map(rows.map((r) => {
    const u = (Array.isArray(r.user) ? r.user[0] : r.user) as
      { username: string | null; display_name: string | null; profile_picture_url: string | null } | null;
    const username = u?.username && !/^0x/i.test(u.username) ? u.username : null;
    return [r.id as string, {
      member_id: r.id as string, name: chatName(u), username,
      avatar_url: u?.profile_picture_url ?? null, organiser: organisers.has(String(r.wallet)),
    }];
  }));
}

async function signPhotos(admin: SupabaseClient, paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const { data, error } = await admin.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
  if (error) throw new Error(error.message);
  return new Map((data ?? []).filter((d) => d.path && d.signedUrl).map((d) => [d.path as string, d.signedUrl]));
}

/** One page, newest first. Deleted messages stay as a placeholder without content. */
export async function loadMessages(admin: SupabaseClient, eventId: string, me: Member, organisers: Set<string>, before?: string) {
  let q = admin.from("event_chat_messages").select(MESSAGE_COLS).eq("event_id", eventId).is("hidden_at", null)
    .order("created_at", { ascending: false }).limit(PAGE_SIZE);
  if (before) q = q.lt("created_at", before);
  const rows = (must(await q) ?? []) as MessageRow[];
  return { messages: await present(admin, rows, me, organisers), has_more: rows.length === PAGE_SIZE };
}

export async function present(admin: SupabaseClient, rows: MessageRow[], me: Member, organisers: Set<string>) {
  const ids = rows.map((r) => r.id);
  const replyIds = [...new Set(rows.map((r) => r.reply_to_id).filter((x): x is string => !!x))];
  const [replies, reactions, urls] = await Promise.all([
    replyIds.length
      ? admin.from("event_chat_messages").select(MESSAGE_COLS).in("id", replyIds).is("hidden_at", null).then((r) => (must(r) ?? []) as MessageRow[])
      : Promise.resolve([] as MessageRow[]),
    ids.length
      ? admin.from("event_chat_reactions").select("message_id, member_id, emoji").in("message_id", ids).order("created_at")
          .then((r) => (must(r) ?? []) as ReactionRow[])
      : Promise.resolve([] as ReactionRow[]),
    signPhotos(admin, rows.filter((r) => !r.deleted_at).flatMap((r) => r.photos.map((p) => p.path))),
  ]);
  const people = await loadPeople(admin, [...rows, ...replies].map((r) => r.member_id), organisers);
  const replyById = new Map(replies.map((r) => [r.id, r]));
  const grouped = groupReactions(reactions, me.id);
  const nameOf = (m: MessageRow) => (m.bot_slug ? MECKY.name : people.get(m.member_id)?.name ?? "Mitglied");
  return rows.map((r) => {
    const bot = r.bot_slug ? botFace() : null;
    const p = bot ? undefined : people.get(r.member_id);
    const quoted = r.reply_to_id ? replyById.get(r.reply_to_id) : undefined;
    const deleted = !!r.deleted_at;
    return {
      id: r.id,
      // An answer from Mecky gets its own sender id, so the app does not merge it with the asker's bubbles.
      member_id: bot ? MECKY.memberId : r.member_id,
      name: bot?.name ?? p?.name ?? "Mitglied",
      username: p?.username ?? null,
      avatar_url: bot?.avatar_url ?? p?.avatar_url ?? null,
      organiser: p?.organiser ?? false,
      own: !bot && r.member_id === me.id,
      bot: !!bot,
      body: deleted ? "" : r.body,
      photos: deleted ? [] : r.photos.flatMap((x) => (urls.has(x.path) ? [{ ...x, url: urls.get(x.path)! }] : [])),
      reply_to: quoted && !deleted
        ? {
            id: quoted.id,
            name: nameOf(quoted),
            text: quoted.deleted_at ? "Nachricht gelöscht" : previewText(quoted.body, quoted.photos.length),
          }
        : null,
      reactions: deleted ? [] : grouped.get(r.id) ?? [],
      created_at: r.created_at,
      deleted,
    };
  });
}

/** Every photo of the chat, newest first ("Fotos" view). */
export async function loadPhotos(admin: SupabaseClient, eventId: string, organisers: Set<string>, before?: string) {
  let q = admin.from("event_chat_messages").select(MESSAGE_COLS).eq("event_id", eventId)
    .is("hidden_at", null).is("deleted_at", null).neq("photos", "[]")
    .order("created_at", { ascending: false }).limit(PAGE_SIZE);
  if (before) q = q.lt("created_at", before);
  const rows = (must(await q) ?? []) as MessageRow[];
  const [urls, people] = await Promise.all([
    signPhotos(admin, rows.flatMap((r) => r.photos.map((p) => p.path))),
    loadPeople(admin, rows.map((r) => r.member_id), organisers),
  ]);
  return {
    photos: rows.flatMap((r) => r.photos.flatMap((p) =>
      urls.has(p.path) ? [{ ...p, url: urls.get(p.path)!, name: people.get(r.member_id)?.name ?? "Mitglied", created_at: r.created_at }] : [])),
    next_before: rows.length === PAGE_SIZE ? rows[rows.length - 1].created_at : null,
  };
}

export async function loadInbox(admin: SupabaseClient, wallet: string) {
  const rows = (must(await admin.rpc("event_chat_inbox", { p_wallet: wallet })) ?? []) as {
    event_id: string; title: string; image_url: string | null; event_date: string | null; muted: boolean; unread: number;
    last_at: string; last_body: string | null; last_photos: number | null; last_member_id: string | null; last_wallet: string | null; last_bot?: string | null;
  }[];
  const people = await loadPeople(admin, rows.map((r) => r.last_member_id).filter((x): x is string => !!x), new Set());
  return rows.map((r) => ({
    event_id: r.event_id, title: r.title, image_url: r.image_url, event_date: r.event_date,
    muted: r.muted, unread: Number(r.unread), last_at: r.last_at,
    preview: r.last_member_id
      ? `${r.last_bot ? MECKY.name : r.last_wallet === wallet ? "Du" : people.get(r.last_member_id)?.name ?? "Mitglied"}: ${previewText(r.last_body, r.last_photos ?? 0)}`
      : null,
  }));
}

/**
 * Tells open chats to refetch. The broadcast carries no content: the channel is public, so anyone
 * could listen; what changed is only readable through the API as a member.
 */
export async function pingChat(eventId: string): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  try {
    const res = await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ messages: [{ topic: `event-chat:${eventId}`, event: "changed", payload: {}, private: false }] }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) console.error("[event-chat] ping", res.status);
  } catch (err) {
    console.error("[event-chat] ping failed (non-fatal)", err);
  }
}

/** type 'direct_message' makes the hub respect the person's "Nachrichten" push setting; data.type routes the tap. */
export async function pushChat(wallets: string[], event: Pick<ChatEvent, "id" | "title">, body: string): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  // An empty list would be a broadcast to every device.
  if (!url || !key || wallets.length === 0) return;
  try {
    const res = await fetch(`${url}/functions/v1/send-notification`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        type: "direct_message", walletAddresses: wallets, title: event.title.slice(0, 60), body: body.slice(0, 180),
        data: { type: "event_chat", eventId: event.id },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error("[event-chat] push", res.status);
  } catch (err) {
    console.error("[event-chat] push failed (non-fatal)", err);
  }
}
