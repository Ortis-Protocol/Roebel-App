import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { manifest } from "./lib/data";
import { getPlace } from "./lib/place";
import { verificationStore } from "./lib/record";
import { useRoute, type Route } from "./lib/router";
import { deliverPending, refreshStatus } from "./lib/session";
import { useData } from "./lib/useData";
import { CalendarPage, EventPage } from "./pages/Calendar";
import { FeedPage, PostPage } from "./pages/Feed";
import { ListingPage, MarketPage } from "./pages/Market";
import { AccountPage } from "./pages/Account";
import { NodePage } from "./pages/Node";
import { PlaceChoicePage } from "./pages/PlaceChoice";
import { PlacePage, PlacesPage } from "./pages/Places";
import { SearchPage } from "./pages/Search";
import { ArticlePage, MenuPage, ProposalPage, TopicPage, TownPage } from "./pages/Town";

const icon = (d: string) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

const TABS = [
  { path: "feed", label: "Beiträge", icon: icon("M4 5h16v11H9l-5 4V5z") },
  { path: "termine", label: "Termine", icon: icon("M4 6h16v14H4zM4 10h16M8 3v4M16 3v4") },
  { path: "orte", label: "Orte", icon: icon("M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z") },
  { path: "markt", label: "Markt", icon: icon("M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6") },
  { path: "stadt", label: "Stadt", icon: icon("M3 21h18M5 21V10l7-5 7 5v11M10 21v-6h4v6") },
];

/** Which tab a route belongs to, so detail pages keep their tab highlighted. */
const OWNER: Record<string, string> = {
  feed: "feed", beitrag: "feed", termine: "termine", termin: "termine", orte: "orte", ort: "orte",
  markt: "markt", angebot: "markt", stadt: "stadt", artikel: "stadt", vorschlag: "stadt", thema: "stadt", speisekarte: "stadt",
};

function page(route: Route): { title: string; body: ReactNode } {
  const [head = "feed", id] = route.parts;
  switch (head) {
    case "feed": return { title: "Beiträge", body: <FeedPage /> };
    case "beitrag": return { title: "Beitrag", body: <PostPage id={id} /> };
    case "termine": return { title: "Termine", body: <CalendarPage route={route} /> };
    case "termin": return { title: "Termin", body: <EventPage id={id} /> };
    case "orte": return { title: "Orte", body: <PlacesPage /> };
    case "ort": return { title: "Ort", body: <PlacePage pubkey={id} /> };
    case "markt": return { title: "Markt", body: <MarketPage /> };
    case "angebot": return { title: "Anzeige", body: <ListingPage id={id} /> };
    case "stadt": return { title: "Stadt", body: <TownPage route={route} /> };
    case "artikel": return { title: "Artikel", body: <ArticlePage id={id} /> };
    case "vorschlag": return { title: "Vorschlag", body: <ProposalPage id={id} /> };
    case "thema": return { title: "Thema", body: <TopicPage id={id} /> };
    case "speisekarte": return { title: "Speisekarte", body: <MenuPage id={id} /> };
    case "suche": return { title: "Suche", body: <SearchPage route={route} /> };
    case "gemeinde": return { title: "Gemeinde", body: <PlaceChoicePage /> };
    case "knoten": return { title: "Knoten", body: <NodePage /> };
    case "konto": return { title: "Konto", body: <AccountPage /> };
    default: return { title: "Beiträge", body: <FeedPage /> };
  }
}

export function App() {
  const route = useRoute();
  const node = useData("manifest", manifest);
  const checks = useSyncExternalStore(verificationStore.subscribe, verificationStore.get);
  const { title, body } = page(route);

  // The member may have ended our permission in the Ortis app since the last visit.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible") void refreshStatus();
    };
    check();
    void deliverPending();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, []);
  const active = OWNER[route.parts[0] ?? "feed"];
  const place = getPlace();
  const town = place?.name ?? (node.data as { name?: string } | undefined)?.name;

  return (
    <div className="app">
      <header className="top">
        <div className="top-title">
          <span className="top-page">{title}</span>
          {town && (place
            ? <a className="top-town" href="#/gemeinde" aria-label={`${town}, Gemeinde wechseln`}>{town}<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></a>
            : <span className="top-town">{town}</span>)}
        </div>
        <a className="check" href="#/knoten" title="Im Browser geprüfte Einträge">
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          {checks.verified} geprüft
        </a>
        <a className="icon-button" href="#/konto" aria-label="Konto und Schreiben">{icon("M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0")}</a>
        <a className="icon-button" href="#/suche" aria-label="Suchen">{icon("M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4")}</a>
      </header>
      <main key={route.parts.join("/")}>{body}</main>
      <nav className="tabs" aria-label="Bereiche">
        {TABS.map((t) => (
          <a key={t.path} href={`#/${t.path}`} className={t.path === active ? "is-active" : ""} aria-current={t.path === active ? "page" : undefined}>
            {t.icon}
            <span>{t.label}</span>
          </a>
        ))}
      </nav>
    </div>
  );
}
