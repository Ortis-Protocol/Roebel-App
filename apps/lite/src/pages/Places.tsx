import { useState } from "react";
import type { OrgRow } from "@ortis-protocol/record-client";
import { articles, calendar, deals, listings, menus, profiles } from "../lib/data";
import { price, shortTime, todayBerlin, longDate } from "../lib/format";
import { href } from "../lib/router";
import { getPlace } from "../lib/place";
import { useData } from "../lib/useData";
import { Text } from "../markdown";
import { Async, Avatar, Back, Empty, Img, Row, Section, Tag, Thumb } from "../ui";

const KINDS: Record<string, string> = {
  verein: "Verein",
  restaurant: "Gastronomie",
  unternehmen: "Unternehmen",
  business: "Unternehmen",
  stadt: "Stadt",
  fraktion: "Fraktion",
  journalist: "Presse",
};
const kindOf = (o: OrgRow) => KINDS[o.category ?? ""] ?? "Weitere";

export function PlacesPage() {
  const state = useData("profiles", profiles);
  const [filter, setFilter] = useState("Alle");
  const [q, setQ] = useState("");
  const place = getPlace();
  return (
    <Async state={state}>
      {({ orgs }) => {
        if (orgs.length === 0) return <Empty title="Noch keine Orte">Für {place?.name ?? "diese Stadt"} ist noch kein Verein, Laden oder Lokal veröffentlicht.</Empty>;
        const groups = ["Alle", ...new Set(orgs.map(kindOf))];
        const needle = q.trim().toLowerCase();
        const shown = orgs.filter((o) => (filter === "Alle" || kindOf(o) === filter) && (!needle || o.name.toLowerCase().includes(needle)));
        return (
          <>
            <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Verein, Laden oder Lokal suchen" aria-label="Orte durchsuchen" />
            <div className="chips" role="group" aria-label="Art">
              {groups.map((g) => <button key={g} className={"chip" + (g === filter ? " is-active" : "")} aria-pressed={g === filter} onClick={() => setFilter(g)}>{g}</button>)}
            </div>
            {shown.length === 0 ? <Empty title="Nichts gefunden">Ändere die Suche oder wähle eine andere Art.</Empty> : shown.map((o) => (
              <Row key={o.pubkey} to={href("ort", o.pubkey)} thumb={<Avatar src={o.avatar_url} name={o.name} square />} title={o.name}
                meta={[kindOf(o), o.address].filter(Boolean).join(" · ")} detail={o.bio ?? undefined} />
            ))}
          </>
        );
      }}
    </Async>
  );
}

export function PlacePage({ pubkey }: { pubkey: string }) {
  const people = useData("profiles", profiles);
  const cal = useData("calendar", calendar);
  const arts = useData("articles", articles);
  const market = useData("listings", listings);
  const offers = useData("deals", deals);
  const cards = useData("menus", menus);
  const today = todayBerlin();
  return (
    <>
      <Back to={href("orte")} label="Orte" />
      <Async state={people} rows={3}>
        {({ orgByPubkey }) => {
          const o = orgByPubkey.get(pubkey);
          if (!o) return <Empty title="Ort nicht gefunden">Dieses Profil ist auf dem Knoten nicht mehr veröffentlicht.</Empty>;
          const events = (cal.data?.events ?? []).filter((e) => e.pubkey === pubkey && e.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
          const posts = [...(arts.data?.articles ?? []), ...(arts.data?.news ?? [])].filter((a) => a.pubkey === pubkey).slice(0, 6);
          const items = (market.data ?? []).filter((l) => l.pubkey === pubkey);
          const ownDeals = (offers.data ?? []).filter((d) => d.pubkey === pubkey);
          const menu = (cards.data ?? []).find((m) => m.pubkey === pubkey);
          return (
            <article className="detail">
              <Img className="hero hero-banner" src={o.cover_url} />
              <div className="place-head">
                <Avatar src={o.avatar_url} name={o.name} square />
                <div>
                  <h1>{o.name}</h1>
                  <p className="muted">{kindOf(o)}{o.business_category ? ` · ${o.business_category}` : ""}</p>
                </div>
              </div>
              {o.bio && <Text text={o.bio} />}
              <dl className="facts">
                {o.address && (<><dt>Adresse</dt><dd>{o.address}</dd></>)}
                {o.opening_hours && (<><dt>Geöffnet</dt><dd className="pre">{o.opening_hours}</dd></>)}
                {o.website && /^https?:\/\//.test(o.website) && (<><dt>Web</dt><dd><a href={o.website} target="_blank" rel="noopener noreferrer">{o.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a></dd></>)}
              </dl>
              {menu && <p><a href={href("speisekarte", menu.restaurantId)}>Speisekarte ansehen</a></p>}
              {events.length > 0 && (
                <Section title="Kommende Termine">
                  {events.map((e) => <Row key={e.id} to={href("termin", e.id)} thumb={<Thumb src={e.image_url} />} title={e.title} meta={[longDate(e.date), shortTime(e.time)].filter(Boolean).join(" · ")} />)}
                </Section>
              )}
              {ownDeals.length > 0 && (
                <Section title="Angebote">
                  {ownDeals.map((d) => <Row key={d.id} thumb={<Thumb src={d.image_url} />} title={d.title} meta={price(d.deal_value) ?? undefined} detail={d.description ?? undefined} />)}
                </Section>
              )}
              {items.length > 0 && (
                <Section title="Im Markt">
                  {items.map((l) => <Row key={l.id} to={href("angebot", l.id)} thumb={<Thumb src={l.media_urls[0]} />} title={l.title} meta={price(l.price) ?? undefined} />)}
                </Section>
              )}
              {posts.length > 0 && (
                <Section title="Artikel">
                  {posts.map((a) => <Row key={a.id} to={href("artikel", a.id)} thumb={<Thumb src={a.cover_image_url} />} title={a.title} detail={a.excerpt ?? undefined} badge={a.ai_generated ? <Tag>KI</Tag> : undefined} />)}
                </Section>
              )}
            </article>
          );
        }}
      </Async>
    </>
  );
}
