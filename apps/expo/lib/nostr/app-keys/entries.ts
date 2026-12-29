import { type NostrEvent, buildDeletionEvent } from '@ortis-protocol/nostr';
import { formatDay } from './grants';
import type { RelayPort } from './session';

/**
 * What one connected app wrote in the member's name (OSP-16), read from the
 * node's relay: the list per app, and deleting a single entry from it.
 */

export interface AppEntry {
  id: string;
  kind: number;
  createdAt: number;
  /** What it is, in the member's words: "Beitrag", "Gefällt mir", … */
  label: string;
  /** What the app wrote. Empty for reactions. */
  text: string;
  /** Beginning of the post a reaction or answer belongs to, when the node still has it. */
  target: string | null;
}

export interface EntryPage {
  entries: AppEntry[];
  /** Pass as `until` to read older entries; null when there are none. */
  older: number | null;
}

export const PAGE_SIZE = 50;

/** Only well-formed ids: the relay refuses a whole query over one bad id, and apps write these tags. */
const refs = (e: NostrEvent) => e.tags.filter((t) => t[0] === 'e' && /^[0-9a-f]{64}$/.test(t[1] ?? ''));

function labelOf(event: NostrEvent): string {
  switch (event.kind) {
    case 1:
      return refs(event).length > 0 ? 'Antwort' : 'Beitrag';
    case 6:
    case 16:
      return 'Geteilter Beitrag';
    case 7:
      return event.content === '' || event.content === '+' ? 'Gefällt mir' : `Reaktion ${event.content.slice(0, 16)}`;
    case 11:
      return 'Thema im Forum';
    case 1111:
      return 'Antwort im Forum';
    default:
      return `Eintrag der Art ${event.kind}`;
  }
}

/** The event this one belongs to: the one marked as reply, else the last one named (NIP-10, NIP-25). */
function targetId(event: NostrEvent): string | null {
  const tags = refs(event);
  return (tags.find((t) => t[3] === 'reply') ?? tags[tags.length - 1])?.[1] ?? null;
}

/** Shared posts carry the whole signed original as their text; that is not something to read. */
const ownText = (event: NostrEvent) => (event.kind === 6 || event.kind === 7 || event.kind === 16 ? '' : event.content.trim());

const excerpt = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
};

export async function loadAppEntries(
  member: string,
  appKey: string,
  relay: RelayPort,
  until?: number,
): Promise<EntryPage> {
  const pk = member.toLowerCase();
  const page = await relay.query([
    { authors: [appKey], limit: PAGE_SIZE, ...(until === undefined ? {} : { until }) },
  ]);
  const own = page.filter((e) => e.pubkey === appKey && e.tags.some((t) => t[0] === 'onbehalf' && t[1] === pk));
  const targets = [...new Set(own.map(targetId).filter((id): id is string => id !== null))];

  const [deletions, targetEvents] = await Promise.all([
    // The node deletes within minutes. Until then the member's own request already counts.
    own.length > 0 ? relay.query([{ kinds: [5], authors: [pk], '#e': own.map((e) => e.id), limit: 500 }]) : [],
    targets.length > 0 ? relay.query([{ ids: targets, limit: targets.length }]) : [],
  ]);
  const deleted = new Set(deletions.filter((e) => e.pubkey === pk).flatMap((e) => refs(e).map((t) => t[1])));
  const targetText = new Map(targetEvents.map((e) => [e.id, excerpt(e.content)]));

  const entries = own
    .filter((e) => !deleted.has(e.id))
    .sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
    .map((e): AppEntry => ({
      id: e.id,
      kind: e.kind,
      createdAt: e.created_at,
      label: labelOf(e),
      text: ownText(e),
      target: targetText.get(targetId(e) ?? '') || null,
    }));

  let older: number | null = null;
  if (page.length >= PAGE_SIZE) {
    const times = page.map((e) => e.created_at);
    const oldest = Math.min(...times);
    // `until` includes its second, so nothing written in the same second is skipped
    // (see mergeEntries); a page that is one single second must still move on.
    older = oldest === Math.max(...times) ? oldest - 1 : oldest;
  }
  return { entries, older };
}

/** Append an older page; the second where two pages meet is in both. */
export function mergeEntries(shown: AppEntry[], next: AppEntry[]): AppEntry[] {
  const known = new Set(shown.map((e) => e.id));
  return [...shown, ...next.filter((e) => !known.has(e.id))];
}

/** Delete one entry with the member's own key. The app stays connected. */
export function deleteAppEntry(
  secretKey: Uint8Array,
  entryId: string,
  relay: RelayPort,
): Promise<{ ok: boolean; message: string }> {
  return relay.publish(buildDeletionEvent(secretKey, [entryId], { reason: 'Beitrag gelöscht' }));
}

export function formatDayTime(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${formatDay(unixSeconds)}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}
