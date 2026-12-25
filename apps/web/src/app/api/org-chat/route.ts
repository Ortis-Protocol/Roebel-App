import { after } from "next/server";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { jsonFail, jsonOk } from "@/lib/signed-request/verify";
import { bearerToken, verifySessionToken } from "@/lib/chat/session";
import { containsProfanity } from "@/components/live/profanity";
import { MINUTE_MS, takeAll } from "@/lib/rate-limit";
import { sharedLimiters } from "@/lib/rate-limit/server";
import { assertTicketsEnabled } from "@/lib/tickets/flags";
import { BODY_MAX, cleanBody, isEmoji, isUuid, parsePhotos, PHOTOS_MAX, previewText, REPORTS_TO_HIDE } from "@/lib/event-chat/rules";
import {
  BUCKET, chatId, eligibleWallets, isActive, loadInbox, loadMember, loadMessages, loadOrg, loadPeople, loadPhotos,
  activeMemberIds, orgPhotoFolder, pingChat, pushChat, rejoin, syncMembers, teamWallets,
} from "@/lib/org-chat/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sendLimiters = sharedLimiters([
  { name: "org-chat-burst", limit: 6, windowMs: 10_000 },
  { name: "org-chat-send", limit: 40, windowMs: 5 * MINUTE_MS },
]);
const uploadLimiters = sharedLimiters([{ name: "org-chat-upload", limit: 60, windowMs: 60 * MINUTE_MS }]);
const reactLimiters = sharedLimiters([{ name: "org-chat-react", limit: 60, windowMs: MINUTE_MS }]);

// POST { action, org_id, … } with the chat session (`Authorization: Bearer <token>` from
// /api/chat/session), like /api/event-chat and with the same answers, so the app's chat screen
// serves both. Only the org's team and active members get in; that is checked on every request.
//   inbox {}                (no org_id) → { chats }
//   open {}                             → { event, member, organiser, muted, removed, members, messages, has_more }
//   join {} · leave {}                  → open's answer · { member }
//   messages { before? } · photos { before? } · members {} · faces {} (any eligible person)
//   upload { count } · send { id, body, photos?, reply_to_id? }
//   react { message_id, emoji, on } · delete { message_id } · report { message_id } · mute { on }
//   remove { member_id }                (owner/admin)
export async function POST(request: Request) {
  const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    return await handle(request, b);
  } catch (err) {
    console.error("[org-chat]", String(b.action ?? ""), err);
    return jsonFail(500, "INTERNAL", "Da ist etwas schiefgelaufen. Bitte versuche es noch einmal.");
  }
}

async function handle(request: Request, b: Record<string, unknown>) {
  const action = String(b.action ?? "");
  const admin = createAdminClient();
  const wallet = await verifySessionToken(bearerToken(request.headers.get("authorization")));
  if (!wallet) return jsonFail(401, "SESSION_INVALID", "Bitte melde dich erneut an.");
  const enabled = await assertTicketsEnabled(admin, "org_chat_enabled", wallet);

  if (action === "inbox") return jsonOk({ chats: enabled ? await loadInbox(admin, wallet) : [] });
  if (!enabled) return jsonFail(503, "DISABLED", "Der Gruppenchat ist noch nicht freigeschaltet.");

  if (!isUuid(b.org_id)) return jsonFail(400, "BAD_REQUEST", "org_id fehlt");
  const orgId = b.org_id.toLowerCase();
  const org = await loadOrg(admin, orgId);
  if (!org) return jsonFail(404, "NOT_FOUND", "Organisation nicht gefunden.");
  const [eligible, team] = await Promise.all([eligibleWallets(admin, orgId), teamWallets(admin, orgId)]);
  if (!eligible.has(wallet)) return jsonFail(403, "NOT_ELIGIBLE", "Der Gruppenchat ist nur für Mitglieder.");
  const isTeam = team.has(wallet);
  let me = await loadMember(admin, orgId, wallet);

  if (action === "open" || action === "join") {
    // Every eligible person gets a row, so the chat is in their inbox before anyone writes.
    if (!me) {
      await syncMembers(admin, orgId);
      me = await loadMember(admin, orgId, wallet);
    }
    if (action === "join" && !isActive(me)) {
      const joined = await rejoin(admin, orgId, wallet);
      if (joined === "removed") return jsonFail(403, "REMOVED", "Du wurdest aus diesem Chat entfernt.");
      if (joined === "no_user") return jsonFail(409, "NO_PROFILE", "Bitte richte zuerst dein Profil ein.");
      me = joined;
    }
    const active = isActive(me);
    const [ids, page] = await Promise.all([
      activeMemberIds(admin, orgId, eligible),
      active ? loadMessages(admin, orgId, me as NonNullable<typeof me>, team) : Promise.resolve({ messages: [], has_more: false }),
    ]);
    if (active && me) await markRead(admin, me.id);
    return jsonOk({
      event: { id: chatId(orgId), title: org.name, image_url: org.avatar_url, date: null },
      member: active, organiser: isTeam, muted: me?.muted ?? false, removed: !!me?.removed_at, members: ids.length, ...page,
    });
  }

  // Faces for the stacked-picture preview (tools grid, member card, start screen): up to three
  // people in the chat, the ones with a photo first. Reads only; marks nothing as read.
  if (action === "faces") {
    if (!me) await syncMembers(admin, orgId);
    const ids = await activeMemberIds(admin, orgId, eligible);
    const people = [...(await loadPeople(admin, ids.slice(0, 40), team)).values()]
      .sort((x, y) => Number(!!y.avatar_url) - Number(!!x.avatar_url) || Number(y.organiser) - Number(x.organiser));
    return jsonOk({
      faces: people.slice(0, 3).map((p) => ({ id: p.member_id, name: p.name, avatar_url: p.avatar_url })),
      total: ids.length,
    });
  }

  if (!isActive(me)) return jsonFail(403, "NOT_A_MEMBER", "Tritt zuerst dem Chat bei.");
  const self = me;
  const before = typeof b.before === "string" && !Number.isNaN(Date.parse(b.before)) ? b.before : undefined;

  switch (action) {
    case "leave":
      await admin.from("org_chat_members").update({ left_at: new Date().toISOString() }).eq("id", self.id).throwOnError();
      return jsonOk({ member: false });

    case "messages": {
      const page = await loadMessages(admin, orgId, self, team, before);
      if (!before) await markRead(admin, self.id);
      return jsonOk(page);
    }

    case "photos":
      return jsonOk(await loadPhotos(admin, orgId, team, before));

    case "members": {
      const ids = await activeMemberIds(admin, orgId, eligible);
      const people = [...(await loadPeople(admin, ids, team)).values()]
        .map((p) => ({ ...p, me: p.member_id === self.id }))
        .sort((x, y) => Number(y.organiser) - Number(x.organiser) || x.name.localeCompare(y.name, "de"));
      return jsonOk({ people });
    }

    case "mute":
      await admin.from("org_chat_members").update({ muted: b.on === true }).eq("id", self.id).throwOnError();
      return jsonOk({ muted: b.on === true });

    case "upload": {
      const count = Math.round(Number(b.count));
      if (!(count >= 1 && count <= PHOTOS_MAX)) return jsonFail(400, "BAD_REQUEST", `Höchstens ${PHOTOS_MAX} Fotos pro Nachricht.`);
      if (!(await takeAll(uploadLimiters, wallet))) return jsonFail(429, "RATE_LIMITED", "Zu viele Fotos auf einmal. Bitte warte etwas.");
      const uploads = await Promise.all(Array.from({ length: count }, async () => {
        const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(`${orgPhotoFolder(orgId, self.id)}/${randomUUID()}.jpg`);
        if (error) throw new Error(error.message);
        return { path: data.path, token: data.token };
      }));
      return jsonOk({ uploads });
    }

    case "send": {
      if (!isUuid(b.id)) return jsonFail(400, "BAD_REQUEST", "id fehlt");
      const id = b.id.toLowerCase();
      const body = cleanBody(b.body);
      const photos = parsePhotos(b.photos, orgPhotoFolder(orgId, self.id));
      if (!photos) return jsonFail(400, "BAD_PHOTOS", "Die Fotos konnten nicht gesendet werden.");
      if (!body && photos.length === 0) return jsonFail(400, "EMPTY", "Die Nachricht ist leer.");
      if (body.length > BODY_MAX) return jsonFail(400, "TOO_LONG", `Höchstens ${BODY_MAX} Zeichen.`);
      if (containsProfanity(body)) return jsonFail(400, "WORDS", "Diese Nachricht verstößt gegen unsere Chat-Regeln.");
      if (!(await takeAll(sendLimiters, wallet))) return jsonFail(429, "RATE_LIMITED", "Nicht so schnell. Bitte warte kurz.");

      let replyTo: string | null = null;
      if (isUuid(b.reply_to_id)) {
        const { data } = await admin.from("org_chat_messages").select("id").eq("id", b.reply_to_id).eq("account_id", orgId).maybeSingle();
        replyTo = data?.id ?? null;
      }
      const { error } = await admin.from("org_chat_messages")
        .insert({ id, account_id: orgId, member_id: self.id, body, photos, reply_to_id: replyTo });
      // 23505: the first attempt did arrive and only its answer was lost.
      if (error && error.code !== "23505") throw new Error(error.message);
      if (!error) after(() => announce(self.id, body, photos.length));
      return jsonOk({ id });
    }

    case "react": {
      if (!isEmoji(b.emoji)) return jsonFail(400, "BAD_REQUEST", "Emoji fehlt");
      const msg = await messageOf(b.message_id);
      if (!msg || msg.deleted_at) return jsonFail(404, "NOT_FOUND", "Nachricht nicht gefunden.");
      if (!(await takeAll(reactLimiters, wallet))) return jsonFail(429, "RATE_LIMITED", "Nicht so schnell. Bitte warte kurz.");
      const row = { message_id: msg.id, member_id: self.id, emoji: b.emoji };
      if (b.on === false) await admin.from("org_chat_reactions").delete().match(row).throwOnError();
      else await admin.from("org_chat_reactions").upsert(row, { ignoreDuplicates: true }).throwOnError();
      after(() => pingChat(orgId));
      return jsonOk({ on: b.on !== false });
    }

    case "delete": {
      const msg = await messageOf(b.message_id);
      if (!msg) return jsonFail(404, "NOT_FOUND", "Nachricht nicht gefunden.");
      if (msg.member_id !== self.id && !isTeam) return jsonFail(403, "FORBIDDEN", "Das kannst du nicht löschen.");
      const paths = ((msg.photos ?? []) as { path: string }[]).map((p) => p.path);
      if (paths.length > 0) {
        const { error } = await admin.storage.from(BUCKET).remove(paths);
        if (error) throw new Error(error.message);
      }
      await admin.from("org_chat_messages").update({ deleted_at: new Date().toISOString(), body: "", photos: [] }).eq("id", msg.id).throwOnError();
      after(() => pingChat(orgId));
      return jsonOk({ deleted: true });
    }

    case "report": {
      const msg = await messageOf(b.message_id);
      if (!msg) return jsonFail(404, "NOT_FOUND", "Nachricht nicht gefunden.");
      if (msg.member_id === self.id) return jsonOk({ reported: true });
      await admin.from("org_chat_reports").upsert({ message_id: msg.id, member_id: self.id }, { ignoreDuplicates: true }).throwOnError();
      const { count } = await admin.from("org_chat_reports").select("message_id", { count: "exact", head: true }).eq("message_id", msg.id);
      if ((count ?? 0) >= REPORTS_TO_HIDE) {
        await admin.from("org_chat_messages").update({ hidden_at: new Date().toISOString() }).eq("id", msg.id).is("hidden_at", null).throwOnError();
        after(() => pingChat(orgId));
      } else if (count === 1) {
        after(() => pushChat([...team].filter((w) => w !== wallet), org, "Eine Nachricht im Gruppenchat wurde gemeldet."));
      }
      return jsonOk({ reported: true });
    }

    case "remove": {
      if (!isTeam) return jsonFail(403, "FORBIDDEN", "Das können nur Inhaber und Admins.");
      if (!isUuid(b.member_id) || b.member_id === self.id) return jsonFail(400, "BAD_REQUEST", "member_id fehlt");
      const { data: target } = await admin.from("org_chat_members").select("id, wallet").eq("id", b.member_id).eq("account_id", orgId).maybeSingle();
      if (!target) return jsonFail(404, "NOT_FOUND", "Person nicht gefunden.");
      if (team.has(target.wallet)) return jsonFail(403, "FORBIDDEN", "Inhaber und Admins können nicht entfernt werden.");
      await admin.from("org_chat_members").update({ removed_at: new Date().toISOString() }).eq("id", target.id).throwOnError();
      return jsonOk({ removed: true });
    }
  }
  return jsonFail(400, "BAD_REQUEST", "unknown action");

  async function messageOf(id: unknown) {
    if (!isUuid(id)) return null;
    const { data } = await admin.from("org_chat_messages").select("id, member_id, photos, deleted_at")
      .eq("id", id).eq("account_id", orgId).maybeSingle().throwOnError();
    return data;
  }

  async function announce(senderId: string, body: string, photoCount: number) {
    await pingChat(orgId);
    // People who became members since the last message get their row (and so the push) now.
    await syncMembers(admin, orgId);
    const [people, claimed] = await Promise.all([
      loadPeople(admin, [senderId], team),
      admin.rpc("org_chat_claim_push", { p_account: orgId, p_sender: senderId }),
    ]);
    if (claimed.error) console.error("[org-chat] claim_push", claimed.error.message);
    const name = people.get(senderId)?.name ?? "Mitglied";
    await pushChat((claimed.data ?? []) as string[], org!, `${name}: ${previewText(body, photoCount)}`);
  }
}

async function markRead(admin: ReturnType<typeof createAdminClient>, memberId: string) {
  const { error } = await admin.from("org_chat_members").update({ last_read_at: new Date().toISOString() }).eq("id", memberId);
  if (error) console.error("[org-chat] mark read", error.message);
}
