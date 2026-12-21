/**
 * App screens as search results, so "müll", "bus", "wallet" or "einstellungen" jump straight
 * to the right place. Keywords are matched like any other text (typos included).
 */
import type { ImageSourcePropType } from 'react-native';
import type { SearchDocInput } from './engine';

type Page = {
  id: string;
  title: string;
  subtitle: string;
  route: string;
  keywords: string;
  illustration?: ImageSourcePropType;
};

export const PAGE_ILLUSTRATIONS: Record<string, ImageSourcePropType> = {
  events: require('@/assets/illustration/collections/events.png'),
  kino: require('@/assets/illustration/collections/kino.png'),
  gastronomie: require('@/assets/illustration/collections/gastronomie.png'),
  neuigkeiten: require('@/assets/illustration/collections/neuigkeiten.png'),
  sternfahrten: require('@/assets/illustration/collections/sternfahrt.png'),
  wildtiere: require('@/assets/illustration/collections/wildtriere.png'),
  buergerbus: require('@/assets/illustration/collections/buergerbus.png'),
  linie12: require('@/assets/illustration/collections/linie12.png'),
  umfragen: require('@/assets/illustration/collections/buergerumfragen.png'),
  unternehmen: require('@/assets/illustration/collections/unternehmen.png'),
  marktplatz: require('@/assets/illustration/collections/marktplatz.png'),
  angebote: require('@/assets/illustration/collections/angebote.png'),
};

export const PAGES: Page[] = [
  { id: 'events', title: 'Veranstaltungen', subtitle: 'Kalender mit Filtern', route: '/events', keywords: 'events termine kalender was ist los konzert party fest', illustration: PAGE_ILLUSTRATIONS.events },
  { id: 'kino', title: 'Kino', subtitle: 'Filme und Spielzeiten', route: '/movies', keywords: 'filme film kinoprogramm spielzeiten', illustration: PAGE_ILLUSTRATIONS.kino },
  { id: 'gastro', title: 'Gastronomie', subtitle: 'Restaurants, Cafés, Mittagstisch', route: '/restaurant', keywords: 'restaurants essen cafe mittagstisch speisekarte imbiss', illustration: PAGE_ILLUSTRATIONS.gastronomie },
  { id: 'news', title: 'Neuigkeiten', subtitle: 'Nachrichten aus dem Ort', route: '/news', keywords: 'nachrichten news zeitung artikel', illustration: PAGE_ILLUSTRATIONS.neuigkeiten },
  { id: 'tours', title: 'Sternfahrten & Touren', subtitle: 'Rad- und Wandertouren', route: '/tours', keywords: 'touren radtour wandern ausflug fahrrad sternfahrt route', illustration: PAGE_ILLUSTRATIONS.sternfahrten },
  { id: 'wildlife', title: 'Wildtiere', subtitle: 'Sichtungen melden und ansehen', route: '/wildlife', keywords: 'tiere natur sichtung vogel reh wolf', illustration: PAGE_ILLUSTRATIONS.wildtiere },
  { id: 'bus', title: 'Bürgerbus', subtitle: 'Fahrplan und Haltestellen', route: '/transit', keywords: 'bus fahrplan haltestelle nahverkehr abfahrt', illustration: PAGE_ILLUSTRATIONS.buergerbus },
  { id: 'linie12', title: 'Linie 12', subtitle: 'Busfahrplan', route: '/transit/line/12', keywords: 'bus fahrplan linie zwolf', illustration: PAGE_ILLUSTRATIONS.linie12 },
  { id: 'governance', title: 'Bürgerumfragen', subtitle: 'Abstimmen und mitreden', route: '/governance', keywords: 'umfragen abstimmung abstimmen vorschlag wahl dao mitbestimmen', illustration: PAGE_ILLUSTRATIONS.umfragen },
  { id: 'businesses', title: 'Unternehmen', subtitle: 'Geschäfte und Betriebe', route: '/businesses', keywords: 'firmen geschafte laden handwerk betriebe', illustration: PAGE_ILLUSTRATIONS.unternehmen },
  { id: 'marketplace', title: 'Marktplatz', subtitle: 'Kaufen, verkaufen, verschenken', route: '/marketplace', keywords: 'kleinanzeigen kaufen verkaufen gebraucht flohmarkt verschenken', illustration: PAGE_ILLUSTRATIONS.marktplatz },
  { id: 'deals', title: 'Angebote', subtitle: 'Rabatte der Geschäfte', route: '/deals', keywords: 'rabatt gutschein sale deals prozente', illustration: PAGE_ILLUSTRATIONS.angebote },
  { id: 'map', title: 'Karte', subtitle: 'Alles auf der Karte', route: '/location', keywords: 'karte map stadtplan wo navigation' },
  { id: 'abfall', title: 'Abfallkalender', subtitle: 'Wann welche Tonne kommt', route: '/abfallkalender', keywords: 'mull abfall tonne mullabfuhr gelber sack papier biotonne' },
  { id: 'weather', title: 'Wetter', subtitle: 'Vorhersage für den Ort', route: '/weather', keywords: 'wetter regen sonne temperatur vorhersage' },
  { id: 'ferienwohnungen', title: 'Ferienwohnungen', subtitle: 'Unterkünfte im Ort', route: '/ferienwohnungen', keywords: 'ubernachten unterkunft urlaub zimmer hotel pension' },
  { id: 'miniapps', title: 'Mini-Apps', subtitle: 'Alle Apps im Ort', route: '/mini-apps', keywords: 'apps anwendungen spiele tools' },
  { id: 'forum', title: 'Forum', subtitle: 'Diskussionen', route: '/forum', keywords: 'diskussion fragen austausch' },
  { id: 'messages', title: 'Nachrichten', subtitle: 'Deine Chats', route: '/messages', keywords: 'chat chats nachrichten schreiben direktnachricht' },
  { id: 'notifications', title: 'Mitteilungen', subtitle: 'Was zuletzt passiert ist', route: '/notifications', keywords: 'benachrichtigungen mitteilungen glocke' },
  { id: 'tickets', title: 'Meine Tickets', subtitle: 'Gekaufte Tickets', route: '/tickets', keywords: 'tickets karten eintritt qr' },
  { id: 'my-events', title: 'Meine Veranstaltungen', subtitle: 'Gemerkt und zugesagt', route: '/my-events', keywords: 'zusagen gemerkt merkliste' },
  { id: 'calendar', title: 'Kalender', subtitle: 'Deine Termine', route: '/calendar', keywords: 'termine kalender planen' },
  { id: 'wallet', title: 'Wallet', subtitle: 'Röbel Münzen und Zahlungen', route: '/wallet', keywords: 'wallet munzen guthaben bezahlen geld uberweisen' },
  { id: 'rewards', title: 'Belohnungen', subtitle: 'Sammeln und einlösen', route: '/rewards', keywords: 'belohnungen punkte rewards stempel' },
  { id: 'badges', title: 'Abzeichen', subtitle: 'Deine Badges', route: '/badges', keywords: 'badges abzeichen sticker' },
  { id: 'submit-event', title: 'Veranstaltung eintragen', subtitle: 'Event für alle veröffentlichen', route: '/submit-event', keywords: 'event erstellen eintragen veroffentlichen neu anlegen' },
  { id: 'create-listing', title: 'Anzeige aufgeben', subtitle: 'Etwas verkaufen oder verschenken', route: '/create-listing', keywords: 'anzeige verkaufen inserat erstellen' },
  { id: 'create-org', title: 'Organisation gründen', subtitle: 'Verein, Firma oder Gruppe', route: '/create-org', keywords: 'organisation verein firma grunden anlegen gruppe' },
  { id: 'edit-profile', title: 'Profil bearbeiten', subtitle: 'Name, Bild, Beschreibung', route: '/edit-profile', keywords: 'profil bild name andern bearbeiten avatar' },
  { id: 'settings', title: 'Einstellungen', subtitle: 'App und Konto', route: '/settings', keywords: 'einstellungen konto settings datenschutz' },
  { id: 'darstellung', title: 'Darstellung', subtitle: 'Hell, dunkel, Navigationsleiste', route: '/settings/darstellung', keywords: 'dark mode dunkel hell theme design farben' },
  { id: 'place', title: 'Mein Ort', subtitle: 'Heimatort und Gebiet ändern', route: '/settings/place', keywords: 'ort heimatort gebiet umkreis region wohnort' },
  { id: 'help', title: 'Hilfe', subtitle: 'Fragen und Antworten', route: '/help', keywords: 'hilfe faq support problem frage' },
  { id: 'feedback', title: 'Feedback', subtitle: 'Sag uns, was fehlt', route: '/feedback', keywords: 'feedback fehler bug idee wunsch' },
  { id: 'unterstuetzen', title: 'App unterstützen', subtitle: 'Die App mitfinanzieren', route: '/unterstuetzen', keywords: 'unterstutzen spende beitrag helfen' },
];

export function pageDocs(): SearchDocInput[] {
  return PAGES.map((p) => ({
    kind: 'page' as const,
    id: p.id,
    title: p.title,
    subtitle: p.subtitle,
    href: p.route,
    fields: [
      { text: p.keywords, weight: 0.8 },
      { text: p.subtitle, weight: 0.5 },
    ],
  }));
}

export function pageIllustration(id: string): ImageSourcePropType | undefined {
  return PAGES.find((p) => p.id === id)?.illustration;
}
