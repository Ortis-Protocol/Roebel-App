// Council feed and next meeting of one municipality, shaped for the app's "<Ort> in Zahlen" tab.
// Data: Stadtstack `council_items`. A paper title is not a decision, so nothing here claims one.
import { callStadtstack, TTL, type StadtstackResult } from "./client";

const PAGE_SIZE = 20;
const MAX_FEED_PAGES = 3;
const FEED_DAYS_BACK = 90;
const MAX_PAPERS = 15;

export interface CouncilMeeting {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  url: string;
  cancelled: boolean;
  /** Titles of the papers known for this day. */
  topics: string[];
}

export interface CouncilPaper {
  id: string;
  title: string;
  /** YYYY-MM-DD of the consultation, or of the paper when no consultation is known. */
  date: string | null;
  url: string;
}

export interface TownCouncil {
  ags: string;
  next_meeting: CouncilMeeting | null;
  last_meeting: CouncilMeeting | null;
  papers: CouncilPaper[];
  sources: { label: string; url: string }[];
  provider: { label: string; url: string };
  fetched_at: string;
  stale: boolean;
}

export type TownCouncilResult = { ok: true; data: TownCouncil } | { ok: false; reason: "busy" | "unavailable" };

type CallFn = (tool: string, args: Record<string, unknown>, opts: { ttlMs: number }) => Promise<StadtstackResult>;
type Row = Record<string, unknown>;

export function berlinDay(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(d);
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function day(v: unknown): string | null {
  const m = str(v)?.match(/^\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : null;
}

function webUrl(row: Row): string | null {
  for (const v of [row.web_url, row.source_url]) {
    const s = str(v);
    if (s && /^https?:\/\//i.test(s)) return s;
  }
  return null;
}

/** The council systems lose a line break before "hier:" ("Umgebunghier: Kiefernweg"). */
function cleanTitle(s: string): string {
  return s.replace(/([a-zäöüß\d])hier: /g, "$1, hier: ").replace(/\s+/g, " ");
}

function rowsOf(data: unknown): Row[] {
  const items = (data as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? items.filter((i): i is Row => Boolean(i) && typeof i === "object") : [];
}

export function shapeCouncil(ags: string, rows: Row[], today: string): Omit<TownCouncil, "fetched_at" | "stale"> {
  const papers = new Map<string, CouncilPaper>();
  const meetings = new Map<string, CouncilMeeting>();
  for (const row of rows) {
    const url = webUrl(row);
    const rawTitle = str(row.name) ?? str(row.title);
    if (!url || !rawTitle) continue; // no source link, no display
    const title = cleanTitle(rawTitle);
    if (row.kind === "meeting") {
      const date = day(row.start) ?? day(row.meeting_date);
      const id = str(row.meeting_id) ?? url;
      if (date) meetings.set(id, { id, title, date, url, cancelled: row.cancelled === true, topics: [] });
    } else if (row.kind === "paper") {
      const id = str(row.paper_id) ?? url;
      const date = day(row.matched_date) ?? day(row.consultation_date) ?? day(row.paper_date) ?? day(row.date);
      papers.set(id, { id, title, date, url });
    }
  }
  const byDate = [...meetings.values()].sort((a, b) => a.date.localeCompare(b.date));
  const sortedPapers = [...papers.values()].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  // Papers carry a day, not a meeting: only attach them when that day has a single meeting.
  const withTopics = (m: CouncilMeeting | undefined): CouncilMeeting | null => {
    if (!m) return null;
    const alone = byDate.filter((o) => o.date === m.date).length === 1;
    return { ...m, topics: alone ? sortedPapers.filter((p) => p.date === m.date).map((p) => p.title).slice(0, 5) : [] };
  };
  const next = withTopics(byDate.find((m) => m.date >= today && !m.cancelled));
  const last = withTopics(byDate.filter((m) => m.date < today && !m.cancelled).pop());

  const shown = sortedPapers.slice(0, MAX_PAPERS);
  const sources = new Map<string, string>();
  for (const { url } of [...(next ? [next] : []), ...(last ? [last] : []), ...shown]) {
    const u = new URL(url);
    if (!sources.has(u.host)) sources.set(u.host, u.origin);
  }
  return {
    ags,
    next_meeting: next,
    last_meeting: last,
    papers: shown,
    sources: [...sources].map(([host, url]) => ({ label: `Ratsinformationssystem (${host})`, url })),
    provider: { label: "Aufbereitet von Stadtstack", url: "https://stadtstack.eu" },
  };
}

/** Upcoming rows and recent rows are asked for separately: papers come first in the list and would push meetings out. */
export async function loadTownCouncil(
  ags: string,
  deps: { call?: CallFn; now?: () => Date } = {},
): Promise<TownCouncilResult> {
  const call: CallFn = deps.call ?? ((tool, args, opts) => callStadtstack(tool, args, opts));
  const now = (deps.now ?? (() => new Date()))();
  const today = berlinDay(now);
  const since = berlinDay(new Date(now.getTime() - FEED_DAYS_BACK * 86_400_000));
  const page = (from: string, offset: number) =>
    call("council_items", { ags, since: from, limit: PAGE_SIZE, offset }, { ttlMs: TTL.council });

  const recentPages = async (): Promise<StadtstackResult[]> => {
    const out: StadtstackResult[] = [];
    let offset = 0;
    for (let i = 0; i < MAX_FEED_PAGES; i++) {
      const r = await page(since, offset);
      out.push(r);
      const next = r.ok ? (r.data as { next_offset?: unknown }).next_offset : null;
      if (typeof next !== "number" || next <= offset) break;
      offset = next;
    }
    return out;
  };
  const [upcoming, recent] = await Promise.all([page(today, 0), recentPages()]);
  // Without the upcoming rows the app would wrongly say that no meeting is planned.
  const failed = !upcoming.ok ? upcoming : !recent[0].ok ? recent[0] : null;
  if (failed && !failed.ok) return { ok: false, reason: failed.reason === "busy" ? "busy" : "unavailable" };

  const ok = [upcoming, ...recent].filter((r): r is Extract<StadtstackResult, { ok: true }> => r.ok);
  return {
    ok: true,
    data: {
      ...shapeCouncil(ags, ok.flatMap((r) => rowsOf(r.data)), today),
      fetched_at: ok.map((r) => r.fetchedAt).sort()[0],
      stale: ok.some((r) => r.stale),
    },
  };
}
