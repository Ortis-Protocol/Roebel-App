import { after } from "next/server";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { jsonFail, jsonOk } from "@/lib/signed-request/verify";
import { bearerToken, verifySessionToken } from "@/lib/chat/session";
import { containsProfanity } from "@/components/live/profanity";
import { MINUTE_MS, takeAll } from "@/lib/rate-limit";
import { sharedLimiters } from "@/lib/rate-limit/server";
import {
  BODY_MAX, cleanBody, isEmoji, isUuid, mentionsMecky, parsePhotos, photoFolder, PHOTOS_MAX, previewText, REPORTS_TO_HIDE,
} from "@/lib/event-chat/rules";
import { answerMention } from "@/lib/event-chat/mecky";
import {
  BUCKET, chatsEnabled, isActive, joinChat, loadEvent, loadInbox, loadMember, loadMessages, loadPeople, loadPhotos,
  memberCount, organiserWallets, pingChat, pushChat,
} from "@/lib/event-chat/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Mecky's answer to an "@Mecky" message is written after the response (see `send`).
export const maxDuration = 60;

const sendLimiters = sharedLimiters([
  { name: "event-chat-burst", limit: 6, windowMs: 10_000 },
  { name: "event-chat-send", limit: 40, windowMs: 5 * MINUTE_MS },
]);
const uploadLimiters = sharedLimiters([{ name: "event-chat-upload", limit: 60, windowMs: 60 * MINUTE_MS }]);
const reactLimiters = sharedLimiters([{ name: "event-chat-react", limit: 60, windowMs: MINUTE_MS }]);

// POST { action, event_id, … }. `summary` is public (two numbers); everything else needs the chat
// session (`Authorization: Bearer <token>` from /api/chat/session) and, past `join`, membership.
//   summary {}                                  → { enabled, members, messages }
//   inbox {}                       (no event_id) → { chats }
//   open {}                                     → { event, member, organiser, muted, removed, members, messages, has_more }
//   join {} · leave {}                          → { member }
//   messages { before? }                        → { messages, has_more }      (the newest page marks the chat read)
//   photos { before? }                          → { photos, next_before }
//   members {}                                  → { people }
//   upload { count }                            → { uploads: [{ path, token }] }
//   send { id, body, photos?, reply_to_id? }    → { id }                      ("@Mecky …" gets an answer in the chat)
//   react { message_id, emoji, on }             → { on }
//   delete { message_id }                       → { deleted }                 (own message, or organiser)
//   report { message_id }                       → { reported }
//   mute { on }                                 → { muted }
//   remove { member_id }                        → { removed }                 (organiser)
export async function POST(request: Request) {
  const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    return await handle(request, b);
  } catch (err) {
    console.error("[event-chat]", String(b.action ?? ""), err);
    return jsonFail(500, "INTERNAL", "Da ist etwas schiefgelaufen. Bitte versuche es noch einmal.");
  }
}

async function handle(request: Request, b: Record<string, unknown>) {
  const action = String(b.action ?? "");
  const admin = createAdminClient();
  const enabled = await chatsEnabled(admin);

  if (action === "summary") {
    if (!isUuid(b.event_id)) return jsonFail(400, "BAD_REQUEST", "event_id fehlt");
    if (!enabled) return jsonOk({ enabled: false, members: 0, messages: 0 });
    const [members, messages] = await Promise.all([
      memberCount(admin, b.event_id),
      admin.from("event_chat_messages").select("id", { count: "exact", head: true })
        .eq("event_id", b.event_id).is("deleted_at", null).is("hidden_at", null),
    ]);
    return jsonOk({ enabled: true, members, messages: messages.count ?? 0 });
  }

  const wallet = await verifySessionToken(bearerToken(request.headers.get("authorization")));
  if (!wallet) return jsonFail(401, "SESSION_INVALID", "Bitte melde dich erneut an.");
  if (!enabled) return jsonFail(503, "DISABLED", "Event-Chats sind gerade nicht verfügbar.");
  if (action === "inbox") return jsonOk({ chats: await loadInbox(admin, wallet) });

  if (!isUuid(b.event_id)) return jsonFail(400, "BAD_REQUEST", "event_id fehlt");
  const eventId = b.event_id.toLowerCase();
  const event = await loadEvent(admin, eventId);
  if (!event) return jsonFail(404, "NOT_FOUND", "Veranstaltung nicht gefunden.");
  const [loaded, organisers] = await Promise.all([loadMember(admin, eventId, wallet), organiserWallets(admin, event)]);
  const isOrganiser = organisers.has(wallet);
  let me = loaded;

  if (action === "open" || action === "join") {
    if (action === "join" && !isActive(me)) {
      const joined = await joinChat(admin, eventId, wallet);
      if (joined === "removed") return jsonFail(403, "REMOVED", "Du wurdest aus diesem Chat entfernt.");
      if (joined === "no_user") return jsonFail(409, "NO_PROFILE", "Bitte richte zuerst dein Profil ein.");
      me = joined;
    }
    const active = isActive(me);
    const [members, page] = await Promise.all([
      memberCount(admin, eventId),
      active ? loadMessages(admin, eventId, me!, organisers) : Promise.resolve({ messages: [], has_more: false }),
    ]);
    if (active) await markRead(admin, me!.id);
    return jsonOk({
      event: { id: event.id, title: event.title, image_url: event.image_url, date: event.date },
      member: active, organiser: isOrganiser, muted: me?.muted ?? false, removed: !!me?.removed_at, members, ...page,
    });
  }

  if (!isActive(me)) return jsonFail(403, "NOT_A_MEMBER", "Tritt zuerst dem Chat bei.");
  const before = typeof b.before === "string" && !Number.isNaN(Date.parse(b.before)) ? b.before : undefined;

  switch (action) {
    case "leave":
      await admin.from("event_chat_members").update({ left_at: new Date().toISOString() }).eq("id", me.id).throwOnError();
      return jsonOk({ member: false });

    case "messages": {
      const page = await loadMessages(admin, eventId, me, organisers, before);
      if (!before) await markRead(admin, me.id);
      return jsonOk(page);
    }

    case "photos":
      return jsonOk(await loadPhotos(admin, eventId, organisers, before));

    case "members": {
      const { data } = await admin.from("event_chat_members").select("id").eq("event_id", eventId)
        .is("left_at", null).is("removed_at", null).order("joined_at").limit(500).throwOnError();
      const people = [...(await loadPeople(admin, (data ?? []).map((r) => r.id as string), organisers)).values()]
        .map((p) => ({ ...p, me: p.member_id === me.id }))
        .sort((x, y) => Number(y.organiser) - Number(x.organiser) || x.name.localeCompare(y.name, "de"));
      return jsonOk({ people });
    }

    case "mute":
      await admin.from("event_chat_members").update({ muted: b.on === true }).eq("id", me.id).throwOnError();
      return jsonOk({ muted: b.on === true });

    case "upload": {
      const count = Math.round(Number(b.count));
      if (!(count >= 1 && count <= PHOTOS_MAX)) return jsonFail(400, "BAD_REQUEST", `Höchstens ${PHOTOS_MAX} Fotos pro Nachricht.`);
      if (!(await takeAll(uploadLimiters, wallet))) return jsonFail(429, "RATE_LIMITED", "Zu viele Fotos auf einmal. Bitte warte etwas.");
      const uploads = await Promise.all(Array.from({ length: count }, async () => {
        const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(`${photoFolder(eventId, me.id)}/${randomUUID()}.jpg`);
        if (error) throw new Error(error.message);
        return { path: data.path, token: data.token };
      }));
      return jsonOk({ uploads });
    }

    case "send": {
      if (!isUuid(b.id)) return jsonFail(400, "BAD_REQUEST", "id fehlt");
      const id = b.id.toLowerCase();
      const body = cleanBody(b.body);
      const photos = parsePhotos(b.photos, photoFolder(eventId, me.id));
      if (!photos) return jsonFail(400, "BAD_PHOTOS", "Die Fotos konnten nicht gesendet werden.");
      if (!body && photos.length === 0) return jsonFail(400, "EMPTY", "Die Nachricht ist leer.");
      if (body.length > BODY_MAX) return jsonFail(400, "TOO_LONG", `Höchstens ${BODY_MAX} Zeichen.`);
      if (containsProfanity(body)) return jsonFail(400, "WORDS", "Diese Nachricht verstößt gegen unsere Chat-Regeln.");
      if (!(await takeAll(sendLimiters, wallet))) return jsonFail(429, "RATE_LIMITED", "Nicht so schnell. Bitte warte kurz.");

      let replyTo: string | null = null;
      if (isUuid(b.reply_to_id)) {
        const { data } = await admin.from("event_chat_messages").select("id").eq("id", b.reply_to_id).eq("event_id", eventId).maybeSingle();
        replyTo = data?.id ?? null;
      }
      const { error } = await admin.from("event_chat_messages")
        .insert({ id, event_id: eventId, member_id: me.id, body, photos, reply_to_id: replyTo });
      // 23505: the first attempt did arrive and only its answer was lost.
      if (error && error.code !== "23505") throw new Error(error.message);
      if (!error) {
        after(async () => {
          await announce(me.id);
          if (mentionsMecky(body)) await answerMention(admin, { eventId, messageId: id, memberId: me.id, wallet, body });
        });
      }
      return jsonOk({ id });
    }

    case "react": {
      if (!isEmoji(b.emoji)) return jsonFail(400, "BAD_REQUEST", "Emoji fehlt");
      const msg = await messageOf(b.message_id);
      if (!msg || msg.deleted_at) return jsonFail(404, "NOT_FOUND", "Nachricht nicht gefunden.");
      if (!(await takeAll(reactLimiters, wallet))) return jsonFail(429, "RATE_LIMITED", "Nicht so schnell. Bitte warte kurz.");
      const row = { message_id: msg.id, member_id: me.id, emoji: b.emoji };
      if (b.on === false) await admin.from("event_chat_reactions").delete().match(row).throwOnError();
      else await admin.from("event_chat_reactions").upsert(row, { ignoreDuplicates: true }).throwOnError();
      after(() => pingChat(eventId));
      return jsonOk({ on: b.on !== false });
    }

    case "delete": {
      const msg = await messageOf(b.message_id);
      if (!msg) return jsonFail(404, "NOT_FOUND", "Nachricht nicht gefunden.");
      // An answer from Mecky belongs to the person who asked: they may delete it, like the organiser.
      if (msg.member_id !== me.id && !isOrganiser) return jsonFail(403, "FORBIDDEN", "Das kannst du nicht löschen.");
      // The content goes, not just its visibility: text is blanked and the photo files are removed.
      const paths = ((msg.photos ?? []) as { path: string }[]).map((p) => p.path);
      if (paths.length > 0) {
        const { error } = await admin.storage.from(BUCKET).remove(paths);
        if (error) throw new Error(error.message);
      }
      await admin.from("event_chat_messages").update({ deleted_at: new Date().toISOString(), body: "", photos: [] }).eq("id", msg.id).throwOnError();
      after(() => pingChat(eventId));
      return jsonOk({ deleted: true });
    }

    case "report": {
      const msg = await messageOf(b.message_id);
      if (!msg) return jsonFail(404, "NOT_FOUND", "Nachricht nicht gefunden.");
      if (msg.member_id === me.id && !msg.bot_slug) return jsonOk({ reported: true });
      await admin.from("event_chat_reports").upsert({ message_id: msg.id, member_id: me.id }, { ignoreDuplicates: true }).throwOnError();
      const { count } = await admin.from("event_chat_reports").select("message_id", { count: "exact", head: true }).eq("message_id", msg.id);
      if ((count ?? 0) >= REPORTS_TO_HIDE) {
        await admin.from("event_chat_messages").update({ hidden_at: new Date().toISOString() }).eq("id", msg.id).is("hidden_at", null).throwOnError();
        after(() => pingChat(eventId));
      } else if (count === 1) {
        after(() => pushChat([...organisers].filter((w) => w !== wallet), event, "Eine Nachricht im Event-Chat wurde gemeldet."));
      }
      return jsonOk({ reported: true });
    }

    case "remove": {
      if (!isOrganiser) return jsonFail(403, "FORBIDDEN", "Das kann nur der Veranstalter.");
      if (!isUuid(b.member_id) || b.member_id === me.id) return jsonFail(400, "BAD_REQUEST", "member_id fehlt");
      const { data: target } = await admin.from("event_chat_members").select("id, wallet").eq("id", b.member_id).eq("event_id", eventId).maybeSingle();
      if (!target) return jsonFail(404, "NOT_FOUND", "Person nicht gefunden.");
      if (organisers.has(target.wallet)) return jsonFail(403, "FORBIDDEN", "Veranstalter können nicht entfernt werden.");
      await admin.from("event_chat_members").update({ removed_at: new Date().toISOString() }).eq("id", target.id).throwOnError();
      return jsonOk({ removed: true });
    }
  }
  return jsonFail(400, "BAD_REQUEST", "unknown action");

  async function messageOf(id: unknown) {
    if (!isUuid(id)) return null;
    const { data } = await admin.from("event_chat_messages").select("id, member_id, photos, deleted_at, bot_slug")
      .eq("id", id).eq("event_id", eventId).maybeSingle().throwOnError();
    return data;
  }

  async function announce(senderId: string) {
    await pingChat(eventId);
    const [people, claimed, sent] = await Promise.all([
      loadPeople(admin, [senderId], organisers),
      admin.rpc("event_chat_claim_push", { p_event: eventId, p_sender: senderId }),
      admin.from("event_chat_messages").select("id", { count: "exact", head: true }).eq("event_id", eventId),
    ]);
    if (claimed.error) console.error("[event-chat] claim_push", claimed.error.message);
    const name = people.get(senderId)?.name ?? "Mitglied";
    const photoCount = Array.isArray(b.photos) ? b.photos.length : 0;
    const recipients = new Set((claimed.data ?? []) as string[]);
    // The very first message also reaches the organiser, who may not have joined yet.
    if (sent.count === 1) {
      for (const w of organisers) if (w !== wallet) recipients.add(w);
    }
    await pushChat([...recipients], event!, `${name}: ${previewText(cleanBody(b.body), photoCount)}`);
  }
}

async function markRead(admin: ReturnType<typeof createAdminClient>, memberId: string) {
  const { error } = await admin.from("event_chat_members").update({ last_read_at: new Date().toISOString() }).eq("id", memberId);
  if (error) console.error("[event-chat] mark read", error.message);
}
