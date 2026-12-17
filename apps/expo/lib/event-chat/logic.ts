// Pure helpers of the event chat (unit-tested).
import type { EventChatMessage } from './types';

/**
 * Newest page from the server + what is already on screen. The page is the truth for its whole
 * time range (so reactions, deletions and hidden messages update); only older pages are kept.
 */
export function mergeNewest(current: EventChatMessage[], page: EventChatMessage[], hasMore: boolean): EventChatMessage[] {
  if (!hasMore || page.length === 0) return page;
  const oldest = page[page.length - 1].created_at;
  const inPage = new Set(page.map((m) => m.id));
  return [...page, ...current.filter((m) => m.created_at < oldest && !inPage.has(m.id))];
}

export function appendOlder(current: EventChatMessage[], older: EventChatMessage[]): EventChatMessage[] {
  const known = new Set(current.map((m) => m.id));
  return [...current, ...older.filter((m) => !known.has(m.id))];
}

/** Local messages first (list is newest first); one that arrived on the server drops out. */
export function withPending(pending: EventChatMessage[], messages: EventChatMessage[]): EventChatMessage[] {
  const known = new Set(messages.map((m) => m.id));
  return [...pending.filter((m) => !known.has(m.id)), ...messages];
}

export function toggleReaction(m: EventChatMessage, emoji: string, on: boolean): EventChatMessage {
  const hit = m.reactions.find((r) => r.emoji === emoji);
  if ((hit?.mine ?? false) === on) return m;
  if (!hit) return { ...m, reactions: [...m.reactions, { emoji, count: 1, mine: true }] };
  const count = hit.count + (on ? 1 : -1);
  return {
    ...m,
    reactions: count <= 0
      ? m.reactions.filter((r) => r.emoji !== emoji)
      : m.reactions.map((r) => (r.emoji === emoji ? { ...r, count, mine: on } : r)),
  };
}

export type EventPhase = 'before' | 'today' | 'after';

/** `date` is a plain calendar day (YYYY-MM-DD) in the town's time. */
export function eventPhase(date: string | null | undefined, now: Date = new Date()): EventPhase {
  if (!date) return 'before';
  const pad = (n: number) => String(n).padStart(2, '0');
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const day = date.slice(0, 10);
  return day > today ? 'before' : day === today ? 'today' : 'after';
}

export const PHASE_HINT: Record<EventPhase, string> = {
  before: 'Stell Fragen, verabrede dich und lerne andere kennen.',
  today: 'Heute ist es so weit. Schreib, wo du bist, und teile deine Fotos.',
  after: 'Wie war es? Teile deine Fotos und Erlebnisse.',
};

export function peopleLabel(n: number): string {
  return n === 1 ? '1 Person' : `${n} Personen`;
}

export function summaryLabel(members: number, messages: number): string {
  if (messages === 0) return members === 0 ? 'Noch keine Nachrichten' : `${peopleLabel(members)} dabei, noch keine Nachrichten`;
  return `${peopleLabel(members)} · ${messages === 1 ? '1 Nachricht' : `${messages} Nachrichten`}`;
}

/** Text split into plain parts and web links. */
export function splitLinks(text: string): { text: string; url?: string }[] {
  const out: { text: string; url?: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    const url = m[0].replace(/[.,;:!?)\]]+$/, '');
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: url, url });
    last = m.index + url.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** An unsent message has no member id yet; all own messages belong together. */
const sender = (m: EventChatMessage) => (m.own ? 'me' : m.member_id);
const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();

/** What to draw around message `i` of a newest-first list. */
export function rowLayout(list: EventChatMessage[], i: number) {
  const m = list[i];
  const older = list[i + 1];
  const newer = list[i - 1];
  const newDay = !older || !sameDay(older.created_at, m.created_at);
  return {
    newDay,
    /** First of a run by the same person → name on top. */
    first: newDay || sender(older) !== sender(m),
    /** Last of the run → avatar and time. */
    last: !newer || sender(newer) !== sender(m) || !sameDay(newer.created_at, m.created_at),
  };
}
