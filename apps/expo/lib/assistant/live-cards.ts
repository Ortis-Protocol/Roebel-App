/** Data rules of the two live cards on the Suche page (waste collection, Bürgerumfrage). Pure. */
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { ProposalState } from '@/lib/governance-types';
import type { AbfallFraction } from '@/lib/abfallkalender-reminders';

export type PickupRow = { pickup_date: string; fraction: AbfallFraction };
export type PickupDay = { date: string; fractions: AbfallFraction[] };

/** Upcoming collections grouped by day, soonest first. Several bins can go out on one day. */
export function pickupDays(rows: PickupRow[], now: Date): PickupDay[] {
  const today = format(now, 'yyyy-MM-dd');
  const byDate = new Map<string, AbfallFraction[]>();
  for (const r of rows) {
    if (r.pickup_date < today) continue;
    const list = byDate.get(r.pickup_date) ?? [];
    if (!list.includes(r.fraction)) list.push(r.fraction);
    byDate.set(r.pickup_date, list);
  }
  return [...byDate].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, fractions]) => ({ date, fractions }));
}

/** What matters about the date right now; `urgent` when the bins go out today or tonight. */
export function pickupTiming(date: string, now: Date): { headline: string; detail: string; urgent: boolean } {
  const day = format(parseISO(date), 'EEEE, d. MMMM', { locale: de });
  const days = differenceInCalendarDays(parseISO(date), now);
  if (days <= 0) return { headline: 'Heute ist Abholung', detail: day, urgent: true };
  if (days === 1) return { headline: 'Heute Abend rausstellen', detail: `Abholung morgen, ${day}`, urgent: true };
  return { headline: `Abholung in ${days} Tagen`, detail: day, urgent: false };
}

/** The reminder fires at 19:00 the evening before; later than that it cannot help any more. */
export function canStillRemind(date: string, now: Date): boolean {
  const at = addDays(parseISO(date), -1);
  at.setHours(19, 0, 0, 0);
  return at.getTime() > now.getTime();
}

export type SurveyRow = {
  proposal_id: string;
  blockchain_proposal_id: string | null;
  title: string | null;
  summary: string | null;
  state: number;
  for_votes: string | null;
  against_votes: string | null;
  abstain_votes: string | null;
};

/**
 * The survey to show: one that is open for voting, else the newest. `rows` is newest first.
 * Only the state read from the chain counts as open, because the stored one can be out of date.
 */
export function pickSurvey(
  rows: SurveyRow[],
  live: Record<string, number>,
): { row: SurveyRow; state: ProposalState; open: boolean } | null {
  const open = rows.find((r) => live[r.proposal_id] === ProposalState.Active);
  const row = open ?? rows[0];
  if (!row) return null;
  return { row, state: (live[row.proposal_id] ?? row.state) as ProposalState, open: !!open };
}

/** Published votes, or null while nothing is counted (ballots stay secret until the tally). */
export function surveyResult(row: SurveyRow): { yes: number; no: number; abstain: number; total: number } | null {
  const yes = Number(row.for_votes ?? 0) || 0;
  const no = Number(row.against_votes ?? 0) || 0;
  const abstain = Number(row.abstain_votes ?? 0) || 0;
  const total = yes + no + abstain;
  return total > 0 ? { yes, no, abstain, total } : null;
}

/** Summary as one run of plain text. */
export function plainSummary(text: string | null): string {
  return (text ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
