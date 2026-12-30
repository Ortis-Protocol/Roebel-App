// Pure shaping of the Stadtstack answers for the solar and bus cards (no Deno APIs, so jest can test it).

export type Source = { label: string; url: string | null };

// deno-lint-ignore no-explicit-any
type Row = any;

/**
 * Solar + storage (Marktstammdatenregister). `summary` holds the totals per technology and status,
 * `cohorts` the units per commissioning year. Returns null when the year list was cut: bars with
 * missing years would read as "nothing was built".
 */
export function shapeSolar(res: Row, today: string, label: string) {
  const summary: Row[] = Array.isArray(res?.summary) ? res.summary : [];
  const total = (tech: string): Row | undefined =>
    summary.find((r) => r.technology === tech && r.status === 'in_operation');
  const solar = total('solar');
  if (!solar?.units || res.cohorts_truncated) return null;

  const units = new Map<number, number>();
  for (const r of (res.cohorts ?? []) as Row[]) {
    if (r.technology === 'solar' && r.status === 'in_operation' && typeof r.year === 'number') {
      units.set(r.year, (units.get(r.year) ?? 0) + (r.units ?? 0));
    }
  }
  const year = Number(today.slice(0, 4));
  const by_year = [];
  for (let y = year - 7; y <= year; y++) by_year.push({ year: y, units: units.get(y) ?? 0 });
  return {
    units: solar.units as number,
    kw: Math.round(Number(solar.net_kw) || 0),
    kw_is_lower_bound: (solar.units_missing_kw ?? 0) > 0,
    storage_units: (total('storage')?.units ?? 0) as number,
    new_this_year: units.get(year) ?? 0,
    year,
    by_year,
    source: { label, url: res.provenance?.source_url ?? null } as Source,
    licence: (res.provenance?.licence ?? null) as string | null,
  };
}

/**
 * Timetable of the day. Stadtstack cuts long lists (`departures_truncated`) and offers no paging:
 * then only the start of the day is known. `last` stays null, so the app shows no wrong last
 * departure, and the note carries what is certain (all departures counted, the first one).
 */
export function shapeBus(res: Row, today: string) {
  const deps: Row[] = Array.isArray(res?.departures) ? res.departures : [];
  const cut = Boolean(res?.truncated || res?.departures_truncated);
  const times = deps.map((d) => String(d.departure_time).slice(0, 5)).sort();
  const first = times[0] ?? null;
  const total = Number(res?.departures_total ?? res?.count) || 0;
  const plan = 'Sollfahrplan, keine Echtzeit.';
  const feed = res?.feeds?.[0];
  return {
    date: (res?.date ?? today) as string,
    trips: new Set(deps.map((d) => `${d.feed_id}|${d.trip_id}`)).size,
    lines: [...new Set(deps.map((d) => d.route_short_name).filter(Boolean))].sort() as string[],
    first,
    last: cut ? null : (times[times.length - 1] ?? null),
    truncated: cut,
    note:
      cut && first && total > deps.length
        ? `${total.toLocaleString('de-DE')} Abfahrten an allen Haltestellen zusammen, die erste um ${first} Uhr. Weitere Linien möglich. ${plan}`
        : plan,
    source: { label: 'GTFS.DE, Daten: DELFI e. V. · CC BY 4.0', url: feed?.source_url ?? 'https://gtfs.de/de/feeds/de_nv/' } as Source,
  };
}
