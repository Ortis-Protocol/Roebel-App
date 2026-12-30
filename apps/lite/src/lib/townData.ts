/**
 * Optional figures about a municipality, for example from Stadtstack. Off unless
 * whoever builds the app names a source in VITE_TOWN_DATA_URL, because by default
 * this app talks to the town's node and to nobody else.
 *
 * The source answers `GET ?ags=<8 digits>` with the shape below, needs no key and
 * allows requests from browsers (CORS). A key would be readable by everyone here.
 */
export const TOWN_DATA_URL: string | null = import.meta.env.VITE_TOWN_DATA_URL || null;

export type Source = { label: string; url: string | null };
export type Indicator = {
  id: string; title: string; hint: string | null; value: number; unit: string;
  peer_median: number | null; peer_n: number | null;
  verdict: "more_favourable" | "less_favourable" | null; period: string; source: Source;
};
export type TownData = {
  ags: string;
  name: string;
  profile: { population: number; area_km2: number; district: string | null; reference_date: string | null; source: Source } | null;
  solar: { units: number; kw: number; kw_is_lower_bound: boolean; storage_units: number; new_this_year: number; year: number; source: Source; licence: string | null } | null;
  compare: { items: Indicator[]; caution: string | null } | null;
  facts: { items: Indicator[] } | null;
  heat: { deadline: string; plan_found: boolean; evidence_url: string | null; source: Source } | null;
  bus: { date: string; trips: number; lines: string[]; first: string | null; last: string | null; truncated: boolean; note: string; source: Source } | null;
  provider: Source;
};

/** `message` is a sentence for the person. */
export class TownDataError extends Error {}

export async function fetchTownData(ags: string): Promise<TownData> {
  if (!TOWN_DATA_URL) throw new TownDataError("Für diese Seite ist keine Quelle für Zahlen eingerichtet.");
  let res: Response;
  try {
    res = await fetch(`${TOWN_DATA_URL}?ags=${encodeURIComponent(ags)}`, { signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new TownDataError("Die Quelle antwortet gerade nicht. Versuche es gleich noch einmal.");
  }
  if (res.status === 429) throw new TownDataError("Gerade werden viele Gemeinden abgefragt. Versuche es in einer Minute noch einmal.");
  const body = (await res.json().catch(() => null)) as Partial<TownData> | null;
  if (!res.ok || !body || typeof body.name !== "string" || body.ags !== ags) {
    throw new TownDataError("Für diese Gemeinde gibt es keine Zahlen.");
  }
  return body as TownData;
}

const UNITS: Record<string, string> = {
  "%": "%", "per 1000 inhabitants": "je 1.000 Einwohner", "EUR per inhabitant": "€ je Einwohner", "EUR/m²": "€/m²", min: "Min.",
};
export function figure(value: number | null, unit: string): string {
  if (value === null || !Number.isFinite(value)) return "–";
  const digits = Math.abs(value) >= 100 ? 0 : 1;
  return `${value.toLocaleString("de-DE", { maximumFractionDigits: digits })} ${UNITS[unit] ?? unit}`.trim();
}
