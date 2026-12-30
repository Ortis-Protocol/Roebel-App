// Council feed and next meeting of the Heimatort, from Stadtstack through POST /api/town-council.
// The server decides who may see it (place_agents_council_enabled); everyone else sees nothing.
import { callPrivate, PrivateApiError } from '@/lib/private-api';

export type CouncilMeeting = {
  id: string;
  title: string;
  date: string;
  url: string;
  cancelled: boolean;
  topics: string[];
};

export type CouncilPaper = { id: string; title: string; date: string | null; url: string };

export type TownCouncil = {
  ags: string;
  next_meeting: CouncilMeeting | null;
  last_meeting: CouncilMeeting | null;
  papers: CouncilPaper[];
  sources: { label: string; url: string }[];
  provider: { label: string; url: string };
  fetched_at: string;
  stale: boolean;
};

export type TownCouncilState =
  | { kind: 'hidden' }
  | { kind: 'error' }
  | { kind: 'ready'; data: TownCouncil };

/** Codes for which there is nothing a retry could change: the cards stay away. */
const HIDDEN_CODES = new Set(['FEATURE_OFF', 'not_signed_in', 'SESSION_INVALID', 'BAD_REQUEST', 'http_404']);

export async function loadTownCouncil(ags: string): Promise<TownCouncilState> {
  try {
    const data = await callPrivate<TownCouncil>('council', { ags }, { path: '/api/town-council' });
    const empty = !data.next_meeting && !data.last_meeting && data.papers.length === 0;
    return empty ? { kind: 'hidden' } : { kind: 'ready', data };
  } catch (e) {
    if (e instanceof PrivateApiError && !HIDDEN_CODES.has(e.code)) return { kind: 'error' };
    return { kind: 'hidden' };
  }
}

const WEEKDAYS = ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'];

/** "2026-12-01" → "Di., 01.12.2026" (calendar day, independent of the device time zone). */
export function formatCouncilDay(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  const weekday = WEEKDAYS[new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))).getUTCDay()];
  return `${weekday}, ${d}.${m}.${y}`;
}
