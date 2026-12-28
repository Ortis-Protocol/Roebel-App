import type { EventRow, MovieRow } from "@ortis-protocol/record-client";
import { calendar, profiles } from "../lib/data";
import { dayHeading, longDate, shortTime, todayBerlin } from "../lib/format";
import { href, type Route } from "../lib/router";
import { useData } from "../lib/useData";
import { Text } from "../markdown";
import { Async, Back, Empty, Img, Row, Segmented, Tag, Thumb } from "../ui";

function byDay<T extends { date: string; time: string | null }>(rows: T[]): [string, T[]][] {
  const today = todayBerlin();
  const groups = new Map<string, T[]>();
  for (const row of rows.filter((r) => r.date >= today).sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")))) {
    groups.set(row.date, [...(groups.get(row.date) ?? []), row]);
  }
  return [...groups.entries()];
}

function EventList({ events }: { events: EventRow[] }) {
  const days = byDay(events);
  if (days.length === 0) return <Empty title="Keine kommenden Termine">Neue Termine erscheinen hier, sobald sie veröffentlicht sind.</Empty>;
  return (
    <>
      {days.map(([date, rows]) => (
        <section className="day" key={date}>
          <h2>{dayHeading(date)}</h2>
          {rows.map((e) => (
            <Row key={e.id} to={href("termin", e.id)} thumb={<Thumb src={e.image_url} />} title={e.title}
              meta={[shortTime(e.time), e.location].filter(Boolean).join(" · ")} badge={e.category ? <Tag>{e.category}</Tag> : undefined} />
          ))}
        </section>
      ))}
    </>
  );
}

function MovieList({ movies }: { movies: MovieRow[] }) {
  const days = byDay(movies);
  if (days.length === 0) return <Empty title="Kein Kinoprogramm">Für die nächsten Tage sind keine Vorstellungen veröffentlicht.</Empty>;
  return (
    <>
      {days.map(([date, rows]) => (
        <section className="day" key={date}>
          <h2>{dayHeading(date)}</h2>
          {rows.map((m) => (
            <Row key={m.id + m.time} thumb={<span className="thumb thumb-poster"><Img src={m.cover_image_url} /></span>} title={m.title}
              meta={[shortTime(m.time), m.fsk ? `FSK ${m.fsk}` : null].filter(Boolean).join(" · ")} detail={m.description ?? undefined} />
          ))}
        </section>
      ))}
    </>
  );
}

export function CalendarPage({ route }: { route: Route }) {
  const tab = route.query.get("tab") === "kino" ? "kino" : "termine";
  const state = useData("calendar", calendar);
  return (
    <>
      <Segmented label="Kalender" value={tab} onChange={(v) => location.replace(`#/termine?tab=${v}`)}
        options={[{ value: "termine", label: "Termine" }, { value: "kino", label: "Kino" }]} />
      <Async state={state}>{(cal) => (tab === "kino" ? <MovieList movies={cal.movies} /> : <EventList events={cal.events} />)}</Async>
    </>
  );
}

export function EventPage({ id }: { id: string }) {
  const state = useData("calendar", calendar);
  const people = useData("profiles", profiles);
  return (
    <>
      <Back to={href("termine")} label="Termine" />
      <Async state={state} rows={3}>
        {(cal) => {
          const e = cal.events.find((x) => x.id === id);
          if (!e) return <Empty title="Termin nicht gefunden">Er wurde geändert oder zurückgezogen.</Empty>;
          const org = people.data?.orgByPubkey.get(e.pubkey);
          const map = e.latitude !== null && e.longitude !== null
            ? `https://www.openstreetmap.org/?mlat=${e.latitude}&mlon=${e.longitude}#map=17/${e.latitude}/${e.longitude}`
            : null;
          return (
            <article className="detail">
              <Img className="hero" src={e.image_url} />
              <h1>{e.title}</h1>
              <dl className="facts">
                <dt>Wann</dt>
                <dd>{longDate(e.date)}{e.time ? `, ${e.time.slice(0, 5)}` : ""}{e.end_time ? ` bis ${e.end_time.slice(0, 5)}` : ""}{e.time ? " Uhr" : ""}</dd>
                {(e.location || e.address) && (<><dt>Wo</dt><dd>{e.location ?? e.address}{map && <> · <a href={map} target="_blank" rel="noopener noreferrer">Karte</a></>}</dd></>)}
                {e.ticket_price && (<><dt>Eintritt</dt><dd>{e.ticket_price}</dd></>)}
                {org && (<><dt>Von</dt><dd><a href={href("ort", org.pubkey)}>{org.name}</a></dd></>)}
                {e.category && (<><dt>Art</dt><dd>{e.category}</dd></>)}
              </dl>
              {e.description && <Text text={e.description} />}
              {e.website_url && /^https?:\/\//.test(e.website_url) && <p><a href={e.website_url} target="_blank" rel="noopener noreferrer">Zur Website</a></p>}
            </article>
          );
        }}
      </Async>
    </>
  );
}
