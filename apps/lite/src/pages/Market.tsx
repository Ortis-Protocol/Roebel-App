import { deals, listings, profiles } from "../lib/data";
import { ago, price } from "../lib/format";
import { href } from "../lib/router";
import { useData } from "../lib/useData";
import { Text } from "../markdown";
import { Async, Back, Empty, Img, Row, Section, Tag, Thumb } from "../ui";

const TYPES: Record<string, string> = { product: "Artikel", service: "Dienstleistung", schwarzes_brett: "Schwarzes Brett" };

export function MarketPage() {
  const market = useData("listings", listings);
  const offers = useData("deals", deals);
  return (
    <>
      <Async state={market}>
        {(items) =>
          items.length === 0 ? <Empty title="Der Markt ist leer">Angebote erscheinen hier, sobald jemand sie öffentlich einstellt.</Empty> : (
            <Section title="Kleinanzeigen" count={items.length}>
              {[...items].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((l) => (
                <Row key={l.id} to={href("angebot", l.id)} thumb={<Thumb src={l.media_urls[0]} />} title={l.title}
                  meta={[price(l.price) ?? (l.listing_type === "schwarzes_brett" ? null : "Preis auf Anfrage"), l.location].filter(Boolean).join(" · ")}
                  badge={l.listing_type && TYPES[l.listing_type] ? <Tag>{TYPES[l.listing_type]}</Tag> : undefined} />
              ))}
            </Section>
          )
        }
      </Async>
      {offers.data && offers.data.length > 0 && (
        <Section title="Angebote der Geschäfte" count={offers.data.length}>
          {offers.data.map((d) => <Row key={d.id} to={href("ort", d.pubkey)} thumb={<Thumb src={d.image_url} />} title={d.title} meta={[price(d.deal_value), d.business_name].filter(Boolean).join(" · ")} detail={d.description ?? undefined} />)}
        </Section>
      )}
    </>
  );
}

export function ListingPage({ id }: { id: string }) {
  const market = useData("listings", listings);
  const people = useData("profiles", profiles);
  return (
    <>
      <Back to={href("markt")} label="Markt" />
      <Async state={market} rows={3}>
        {(items) => {
          const l = items.find((x) => x.id === id);
          if (!l) return <Empty title="Anzeige nicht gefunden">Sie wurde zurückgezogen oder ist verkauft.</Empty>;
          const org = people.data?.orgByPubkey.get(l.pubkey);
          const seller = org?.name ?? (l.seller_npub ? people.data?.people.get(l.seller_npub)?.name : null);
          return (
            <article className="detail">
              {l.media_urls.length > 0 && <div className={"media media-" + Math.min(l.media_urls.length, 2)}>{l.media_urls.slice(0, 4).map((u) => <Img key={u} src={u} />)}</div>}
              <h1>{l.title}</h1>
              <p className="price">{price(l.price) ?? "Preis auf Anfrage"}</p>
              <dl className="facts">
                {seller && (<><dt>Von</dt><dd>{org ? <a href={href("ort", org.pubkey)}>{seller}</a> : seller}</dd></>)}
                {l.location && (<><dt>Ort</dt><dd>{l.location}</dd></>)}
                {l.condition && (<><dt>Zustand</dt><dd>{l.condition}</dd></>)}
                <dt>Eingestellt</dt><dd>{ago(l.created_at)}</dd>
              </dl>
              {l.description && <Text text={l.description} />}
              <p className="note">Kontakt zum Anbieter gibt es in der Ortis App. Dieses Register zeigt nur, was öffentlich ist.</p>
            </article>
          );
        }}
      </Async>
    </>
  );
}
