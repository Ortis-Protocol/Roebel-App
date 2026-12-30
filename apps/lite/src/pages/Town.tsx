import type { ArticleRow, ProposalMetaRow } from "@ortis-protocol/record-client";
import { articles, manifest, menus, notices, profiles, proposals, topics } from "../lib/data";
import { PROPOSAL_STATES, proposalState } from "../lib/chain";
import { dateFromUnix, price } from "../lib/format";
import { href, type Route } from "../lib/router";
import { getPlace, HOME } from "../lib/place";
import { TOWN_DATA_URL } from "../lib/townData";
import { useData } from "../lib/useData";
import { Figures } from "./Figures";
import { Markdown } from "../markdown";
import { Async, Back, Empty, Img, Row, Section, Segmented, Tag, Thumb } from "../ui";

const published = (a: ArticleRow) => (a.published_at ? dateFromUnix(Date.parse(a.published_at) / 1000) : null);

/** The node publishes a status snapshot; the chain is the authority, so ask it when we can. */
function ProposalStatus({ p }: { p: ProposalMetaRow }) {
  const canAsk = !!p.governor && !!p.onchain_id;
  const live = useData(`state:${p.proposal_id}`, () => (canAsk ? proposalState(p.governor!, p.onchain_id!) : Promise.resolve(null)));
  const snapshot = p.status !== null && /^\d$/.test(p.status) ? Number(p.status) : null;
  const state = live.data ?? snapshot;
  if (state === null || state === undefined) return null;
  return <Tag>{PROPOSAL_STATES[state] ?? "Unbekannt"}</Tag>;
}

function News() {
  const state = useData("articles", articles);
  const alerts = useData("notices", notices);
  return (
    <>
      {(alerts.data ?? []).filter((n) => n.status === "active").map((n) => (
        <div className="notice" key={n.id} role="status">
          <strong>{n.title}</strong>
          <span>{n.message}</span>
        </div>
      ))}
      <Async state={state}>
        {({ news, articles: blog }) =>
          news.length + blog.length === 0 ? <Empty title="Noch keine Nachrichten">Meldungen der Stadt und der Vereine erscheinen hier.</Empty> : (
            <>
              {news.map((a) => <Row key={a.id} to={href("artikel", a.id)} thumb={<Thumb src={a.cover_image_url} />} title={a.title} meta={published(a) ?? undefined} detail={a.excerpt ?? undefined} />)}
              {blog.length > 0 && (
                <Section title="Aus den Vereinen und Betrieben">
                  {blog.map((a) => <Row key={a.id} to={href("artikel", a.id)} thumb={<Thumb src={a.cover_image_url} />} title={a.title} meta={published(a) ?? undefined} detail={a.excerpt ?? undefined} badge={a.ai_generated ? <Tag>KI</Tag> : undefined} />)}
                </Section>
              )}
            </>
          )
        }
      </Async>
    </>
  );
}

function Participation() {
  const props = useData("proposals", proposals);
  const forum = useData("topics", topics);
  return (
    <>
      <Section title="Vorschläge">
        <Async state={props} rows={2}>
          {(list) => list.length === 0 ? <p className="muted">Noch keine Vorschläge.</p> : (
            <>{list.map((p) => <Row key={p.proposal_id} to={href("vorschlag", p.proposal_id)} title={p.title} meta={p.published_at ? dateFromUnix(Date.parse(p.published_at) / 1000) : undefined} detail={p.summary} badge={<ProposalStatus p={p} />} />)}</>
          )}
        </Async>
      </Section>
      <Section title="Forum und Bürgerrat">
        <Async state={forum} rows={3}>
          {(list) => list.length === 0 ? <p className="muted">Noch keine Themen.</p> : (
            <>{list.map((t) => <Row key={t.id} to={href("thema", t.id)} title={t.title} meta={t.tags.includes("buergerrat") ? `Empfehlung des Bürgerrats${t.rank ? ` · Platz ${t.rank}` : ""}` : dateFromUnix(t.created_at)} />)}</>
          )}
        </Async>
      </Section>
    </>
  );
}

function Menus() {
  const state = useData("menus", menus);
  return (
    <Async state={state}>
      {(list) => list.length === 0 ? <Empty title="Keine Speisekarten">Sobald ein Lokal seine Karte veröffentlicht, steht sie hier.</Empty> : (
        <>{list.map((m) => <Row key={m.restaurantId} to={href("speisekarte", m.restaurantId)} thumb={<Thumb src={m.image} />} title={m.name} meta={m.location ?? undefined} detail={`${m.categories.reduce((n, c) => n + c.items.length, 0)} Gerichte`} />)}</>
      )}
    </Async>
  );
}

const TABS = [{ value: "nachrichten", label: "Nachrichten" }, { value: "beteiligung", label: "Beteiligung" }, { value: "speisekarten", label: "Speisekarten" }, { value: "zahlen", label: "Zahlen" }] as const;
type Tab = (typeof TABS)[number]["value"];

export function TownPage({ route }: { route: Route }) {
  const wanted = route.query.get("tab");
  const place = getPlace();
  const tabs = TABS.filter((t) => t.value !== "zahlen" || (place && TOWN_DATA_URL));
  // Other places have figures before anyone has published news for them.
  const tab: Tab = tabs.find((t) => t.value === wanted)?.value ?? (TOWN_DATA_URL && place && place.ags !== HOME.ags ? "zahlen" : "nachrichten");
  return (
    <>
      <Segmented label="Stadt" value={tab} options={tabs} onChange={(v) => location.replace(`#/stadt?tab=${v}`)} />
      {tab === "nachrichten" && <News />}
      {tab === "beteiligung" && <Participation />}
      {tab === "speisekarten" && <Menus />}
      {tab === "zahlen" && place && <Figures place={place} />}
    </>
  );
}

export function ArticlePage({ id }: { id: string }) {
  const state = useData("articles", articles);
  const people = useData("profiles", profiles);
  return (
    <>
      <Back to={href("stadt")} label="Nachrichten" />
      <Async state={state} rows={3}>
        {({ news, articles: blog }) => {
          const a = [...news, ...blog].find((x) => x.id === id);
          if (!a) return <Empty title="Artikel nicht gefunden">Er wurde geändert oder zurückgezogen.</Empty>;
          const org = people.data?.orgByPubkey.get(a.pubkey);
          return (
            <article className="detail">
              <Img className="hero" src={a.cover_image_url} />
              <h1>{a.title}</h1>
              <p className="muted">
                {[published(a), a.category].filter(Boolean).join(" · ")}
                {org && <> · <a href={href("ort", org.pubkey)}>{org.name}</a></>}
              </p>
              {a.ai_generated && <p className="note">Dieser Text wurde mit KI erstellt.</p>}
              <Markdown text={a.content_md} />
            </article>
          );
        }}
      </Async>
    </>
  );
}

export function ProposalPage({ id }: { id: string }) {
  const state = useData("proposals", proposals);
  const node = useData("manifest", manifest);
  return (
    <>
      <Back to="#/stadt?tab=beteiligung" label="Beteiligung" />
      <Async state={state} rows={3}>
        {(list) => {
          const p = list.find((x) => x.proposal_id === id);
          if (!p) return <Empty title="Vorschlag nicht gefunden">Er ist auf diesem Knoten nicht veröffentlicht.</Empty>;
          const chainId = (node.data?.chain as { chainId?: number } | undefined)?.chainId;
          return (
            <article className="detail">
              <h1>{p.title}</h1>
              <p><ProposalStatus p={p} /></p>
              <Markdown text={p.summary} />
              <dl className="facts">
                {p.published_at && (<><dt>Eingereicht</dt><dd>{dateFromUnix(Date.parse(p.published_at) / 1000)}</dd></>)}
                {p.budget_amount && (<><dt>Budget</dt><dd>{p.budget_amount} {p.budget_asset ?? ""}</dd></>)}
                {p.irys_tx && (<><dt>Volltext</dt><dd><a href={`https://gateway.irys.xyz/${p.irys_tx}`} target="_blank" rel="noopener noreferrer">Dauerhaft gespeicherte Fassung</a></dd></>)}
                {p.governor && chainId === 100 && (<><dt>Abstimmung</dt><dd><a href={`https://gnosisscan.io/address/${p.governor}`} target="_blank" rel="noopener noreferrer">Vertrag auf Gnosis</a></dd></>)}
              </dl>
              <p className="note">Der Status kommt direkt von der Blockchain. Abstimmen können Bürgerinnen und Bürger in der Ortis App.</p>
            </article>
          );
        }}
      </Async>
    </>
  );
}

export function TopicPage({ id }: { id: string }) {
  const state = useData("topics", topics);
  const people = useData("profiles", profiles);
  return (
    <>
      <Back to="#/stadt?tab=beteiligung" label="Beteiligung" />
      <Async state={state} rows={3}>
        {(list) => {
          const t = list.find((x) => x.id === id);
          if (!t) return <Empty title="Thema nicht gefunden">Es ist auf diesem Knoten nicht veröffentlicht.</Empty>;
          const author = people.data?.people.get(t.author)?.name;
          return (
            <article className="detail">
              <h1>{t.title}</h1>
              <p className="muted">{[author, dateFromUnix(t.created_at), t.score ? `${t.score} Stimmen im Bürgerrat` : null].filter(Boolean).join(" · ")}</p>
              <Markdown text={t.content} />
              {t.source && <p className="note">Quelle: {t.source}{t.link && /^https?:\/\//.test(t.link) && <> · <a href={t.link} target="_blank" rel="noopener noreferrer">Bericht</a></>}</p>}
            </article>
          );
        }}
      </Async>
    </>
  );
}

export function MenuPage({ id }: { id: string }) {
  const state = useData("menus", menus);
  return (
    <>
      <Back to="#/stadt?tab=speisekarten" label="Speisekarten" />
      <Async state={state} rows={4}>
        {(list) => {
          const m = list.find((x) => x.restaurantId === id);
          if (!m) return <Empty title="Speisekarte nicht gefunden">Sie ist auf diesem Knoten nicht veröffentlicht.</Empty>;
          return (
            <article className="detail">
              <Img className="hero" src={m.image} />
              <h1>{m.name}</h1>
              {m.location && <p className="muted">{m.location}</p>}
              {m.categories.map((c) => (
                <Section key={c.name} title={c.name}>
                  <ul className="menu">
                    {c.items.map((item, i) => (
                      <li key={i}>
                        <span><span className="row-title">{item.name}</span>{item.description && <span className="row-detail">{item.description}</span>}</span>
                        {item.price && <span className="menu-price">{price(item.price)}</span>}
                      </li>
                    ))}
                  </ul>
                </Section>
              ))}
            </article>
          );
        }}
      </Async>
    </>
  );
}
