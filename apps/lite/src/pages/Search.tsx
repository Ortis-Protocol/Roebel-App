import { useState } from "react";
import { dSuffix, tagValue, type RecordEvent } from "@ortis-protocol/record-client";
import { search } from "../lib/data";
import { href, type Route } from "../lib/router";
import { useData } from "../lib/useData";
import { Async, Empty, Row, Tag } from "../ui";

type Hit = { key: string; label: string; title: string; detail?: string; to?: string };

function toHit(ev: RecordEvent): Hit | null {
  const title = tagValue(ev, "title");
  const text = ev.content.replace(/\s+/g, " ").slice(0, 140);
  switch (ev.kind) {
    case 1:
      return ev.tags.some((t) => t[0] === "e") ? null : { key: ev.id, label: "Beitrag", title: text || "Beitrag", to: href("beitrag", ev.id) };
    case 31923: {
      const id = dSuffix(ev, "event");
      return id ? { key: ev.id, label: "Termin", title: title ?? "Termin", detail: text, to: href("termin", id) }
        : { key: ev.id, label: "Kino", title: title ?? "Film", detail: text, to: "#/termine?tab=kino" };
    }
    case 30023: {
      const id = dSuffix(ev, "news") ?? dSuffix(ev, "article");
      return id ? { key: ev.id, label: "Artikel", title: title ?? "Artikel", detail: tagValue(ev, "summary") ?? undefined, to: href("artikel", id) } : null;
    }
    case 30018: {
      const id = dSuffix(ev, "listing");
      return id && tagValue(ev, "status") === "active" ? { key: ev.id, label: "Anzeige", title: title ?? "Anzeige", to: href("angebot", id) } : null;
    }
    case 32100: {
      const id = dSuffix(ev, "proposal");
      return id ? { key: ev.id, label: "Vorschlag", title: title ?? "Vorschlag", detail: text, to: href("vorschlag", id) } : null;
    }
    case 32101: {
      const id = dSuffix(ev, "restaurant");
      return id ? { key: ev.id, label: "Speisekarte", title: title ?? "Speisekarte", to: href("speisekarte", id) } : null;
    }
    case 11:
      return { key: ev.id, label: "Thema", title: title ?? "Thema", detail: text, to: href("thema", ev.id) };
    case 0: {
      if (!ev.tags.some((t) => t[0] === "netizen_org")) return null;
      try {
        const name = (JSON.parse(ev.content) as { name?: string }).name;
        return name ? { key: ev.id, label: "Ort", title: name, to: href("ort", ev.pubkey) } : null;
      } catch {
        return null;
      }
    }
    default:
      return null;
  }
}

function Results({ q }: { q: string }) {
  const state = useData(`search:${q}`, () => search(q));
  return (
    <Async state={state}>
      {(events) => {
        const hits = events.map(toHit).filter((h): h is Hit => h !== null);
        if (hits.length === 0) return <Empty title={`Nichts zu „${q}“ gefunden`}>Versuche ein anderes Wort oder einen Teil davon.</Empty>;
        return <>{hits.map((h) => <Row key={h.key} to={h.to} title={h.title} detail={h.detail} badge={<Tag>{h.label}</Tag>} />)}</>;
      }}
    </Async>
  );
}

export function SearchPage({ route }: { route: Route }) {
  const q = route.query.get("q") ?? "";
  const [draft, setDraft] = useState(q);
  return (
    <>
      <form role="search" onSubmit={(e) => { e.preventDefault(); location.hash = `#/suche?q=${encodeURIComponent(draft.trim())}`; }}>
        <input className="field" type="search" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Termine, Orte, Nachrichten durchsuchen" aria-label="Im Register suchen" />
      </form>
      {q ? <Results q={q} /> : <Empty title="Im Register suchen">Die Suche läuft über alles, was dieser Knoten veröffentlicht hat.</Empty>}
    </>
  );
}
