import { useState } from "react";
import type { Place } from "../lib/place";
import { fetchTownData, figure, type Indicator, type Source, type TownData } from "../lib/townData";
import { useData } from "../lib/useData";
import { Empty, Section, Skeleton } from "../ui";

const whole = (n: number) => n.toLocaleString("de-DE");
const day = (iso: string) => iso.slice(0, 10).split("-").reverse().join(".");
const safe = (url: string | null) => (url && /^https?:\/\//.test(url) ? url : null);

function SourceLine({ source, note }: { source: Source; note?: string | null }) {
  const url = safe(source.url);
  return <p className="muted small">Quelle: {url ? <a href={url} target="_blank" rel="noopener noreferrer">{source.label}</a> : source.label}{note && ` · ${note}`}</p>;
}

function Indicators({ items }: { items: Indicator[] }) {
  return (
    <>
      {items.map((i) => (
        <div className="figure" key={i.id}>
          <span className="row-body">
            <span className="row-title">{i.title}</span>
            <span className="row-meta">
              {[i.peer_median !== null && `Vergleichbare Orte: ${figure(i.peer_median, i.unit)}`, `Stand ${/^\d{4}-\d{2}-\d{2}$/.test(i.period) ? day(i.period) : i.period}`].filter(Boolean).join(" · ")}
            </span>
            <span className="row-meta">Quelle: {safe(i.source.url) ? <a href={i.source.url!} target="_blank" rel="noopener noreferrer">{i.source.label}</a> : i.source.label}</span>
          </span>
          <span className="figure-value">{figure(i.value, i.unit)}</span>
        </div>
      ))}
    </>
  );
}

function Town({ d }: { d: TownData }) {
  const { profile, solar, heat, bus, compare, facts, provider } = d;
  return (
    <>
      <h1>{d.name}</h1>
      {profile && (
        <Section title="Gemeinde">
          <dl className="facts">
            <dt>Einwohner</dt><dd>{whole(profile.population)}</dd>
            <dt>Fläche</dt><dd>{figure(profile.area_km2, "km²")}</dd>
            {profile.district && (<><dt>Landkreis</dt><dd>{profile.district}</dd></>)}
          </dl>
          <SourceLine source={profile.source} note={profile.reference_date && `Stand ${day(profile.reference_date)}`} />
        </Section>
      )}
      {compare && compare.items.length > 0 && (
        <Section title="Im Vergleich">
          <Indicators items={compare.items} />
          {compare.caution && <p className="muted small">{compare.caution}</p>}
        </Section>
      )}
      {facts && facts.items.length > 0 && <Section title="Weitere Zahlen"><Indicators items={facts.items} /></Section>}
      {solar && (
        <Section title="Solarstrom">
          <dl className="facts">
            <dt>Anlagen</dt><dd>{whole(solar.units)}</dd>
            <dt>Leistung</dt><dd>{solar.kw_is_lower_bound && "mindestens "}{whole(Math.round(solar.kw))} kW</dd>
            <dt>Neu {solar.year}</dt><dd>{whole(solar.new_this_year)}</dd>
            <dt>Speicher</dt><dd>{whole(solar.storage_units)}</dd>
          </dl>
          <SourceLine source={solar.source} note={solar.licence} />
        </Section>
      )}
      {bus && (
        <Section title="Bus und Bahn">
          <dl className="facts"><dt>Linien</dt><dd>{bus.lines.join(", ") || "Keine gefunden"}</dd><dt>Tag</dt><dd>{day(bus.date)}</dd></dl>
          <p className="muted small">{bus.note}</p>
          <SourceLine source={bus.source} />
        </Section>
      )}
      {heat && (
        <Section title="Wärmeplan">
          <dl className="facts">
            <dt>Fällig bis</dt><dd>{day(heat.deadline)}</dd>
            <dt>Plan</dt><dd>{heat.plan_found ? (safe(heat.evidence_url) ? <a href={heat.evidence_url!} target="_blank" rel="noopener noreferrer">Gefunden</a> : "Gefunden") : "Noch keiner gefunden"}</dd>
          </dl>
          <SourceLine source={heat.source} />
        </Section>
      )}
      <p className="note">{safe(provider.url) ? <a href={provider.url!} target="_blank" rel="noopener noreferrer">{provider.label}</a> : provider.label}. Diese Zahlen kommen nicht vom Knoten und tragen keine Unterschrift.</p>
    </>
  );
}

export function Figures({ place }: { place: Place }) {
  const [attempt, setAttempt] = useState(0);
  const state = useData(`town-data:${place.ags}:${attempt}`, () => fetchTownData(place.ags));
  if (state.error) {
    return (
      <>
        <Empty title="Zahlen nicht verfügbar">{state.error.message}</Empty>
        <div className="form-actions" style={{ justifyContent: "center" }}><button className="button" onClick={() => setAttempt(attempt + 1)}>Erneut versuchen</button></div>
      </>
    );
  }
  if (!state.data) return <Skeleton rows={6} />;
  return <Town d={state.data} />;
}
