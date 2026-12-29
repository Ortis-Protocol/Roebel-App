// Pure rules of the event chats (no I/O, unit-tested). The stateful part is in store.ts.

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const BODY_MAX = 2000;
export const PHOTOS_MAX = 6;
export const PAGE_SIZE = 40;
/** Distinct reporters that hide a message. */
export const REPORTS_TO_HIDE = 3;

export interface ChatPhoto {
  path: string;
  w: number;
  h: number;
}

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

export function cleanBody(v: unknown): string {
  return typeof v === "string" ? v.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
}

/** Folder a member uploads into. Photos are only accepted from the sender's own folder. */
export function photoFolder(eventId: string, memberId: string): string {
  return `${eventId}/${memberId}`.toLowerCase();
}

/** Validates the photos of a send; null = refuse the message. */
export function parsePhotos(v: unknown, folder: string): ChatPhoto[] | null {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > PHOTOS_MAX) return null;
  const out: ChatPhoto[] = [];
  for (const raw of v) {
    const p = (raw ?? {}) as Record<string, unknown>;
    const path = typeof p.path === "string" ? p.path : "";
    const file = path.slice(folder.length + 1);
    if (!path.startsWith(`${folder}/`) || !/^[0-9a-f-]{36}\.jpg$/.test(file)) return null;
    const dim = (n: unknown) => Math.min(8000, Math.max(1, Math.round(Number(n) || 1)));
    out.push({ path, w: dim(p.w), h: dim(p.h) });
  }
  return out;
}

/** One emoji (with modifiers / joiners), not free text. */
export function isEmoji(v: unknown): v is string {
  return typeof v === "string" && v.length <= 16 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(v) && !/[\p{L}\s<>]/u.test(v);
}

export interface ReactionRow {
  message_id: string;
  member_id: string;
  emoji: string;
}

export function groupReactions(rows: ReactionRow[], myMemberId: string) {
  const byMessage = new Map<string, { emoji: string; count: number; mine: boolean }[]>();
  for (const r of rows) {
    const list = byMessage.get(r.message_id) ?? [];
    const hit = list.find((x) => x.emoji === r.emoji);
    if (hit) {
      hit.count += 1;
      hit.mine = hit.mine || r.member_id === myMemberId;
    } else list.push({ emoji: r.emoji, count: 1, mine: r.member_id === myMemberId });
    byMessage.set(r.message_id, list);
  }
  return byMessage;
}

/** Text for pushes, quotes and the inbox. */
export function previewText(body: string | null, photoCount: number, max = 140): string {
  const text = (body ?? "").replace(/\s+/g, " ").trim();
  if (text) return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  return photoCount > 1 ? `📷 ${photoCount} Fotos` : photoCount === 1 ? "📷 Foto" : "";
}

/** Name shown in the chat. Never a wallet address. */
export function chatName(user: { username?: string | null; display_name?: string | null } | null | undefined): string {
  for (const v of [user?.username, user?.display_name]) {
    const name = (v ?? "").trim();
    if (name && !/^0x[0-9a-f]{4,}/i.test(name)) return name.slice(0, 60);
  }
  return "Mitglied";
}

/** The one agent people can address in an event chat. */
export const MECKY = { slug: "mecky", name: "Mecky", memberId: "bot:mecky" } as const;

/** "@Mecky" as a word of its own, any case; "@meckyfan" or a mail address does not count. */
export function mentionsMecky(body: string): boolean {
  return /(^|[^\p{L}\p{N}_.@])@mecky(?![\p{L}\p{N}_])/iu.test(body);
}

/** The question without the address, for the model. */
export function withoutMention(body: string): string {
  return body.replace(/(^|[^\p{L}\p{N}_.@])@mecky(?![\p{L}\p{N}_])[,:]?/giu, "$1").replace(/[ \t]{2,}/g, " ").trim();
}
