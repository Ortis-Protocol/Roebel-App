// What people see about each service they can connect. The server decides which ones really work
// (`services` from GET /api/chat/connectors, apps/web/…/connectors/mcp-services.ts); ids must match.
import type { ChatConnector } from './api';

export type ConnectorGroup = 'popular' | 'tasks' | 'business' | 'team' | 'forms';

export interface ConnectorService {
  id: string;
  kind: 'mcp' | 'google' | 'microsoft';
  name: string;
  group: ConnectorGroup;
  /** Disc colour behind the white glyph. */
  color: string;
  /** Dark glyph on a bright disc. */
  ink?: string;
  /** Extra search words. */
  keywords: string;
  /** What the assistant can do with it, max. 3. */
  can: string[];
  /** First message offered after connecting. */
  tryPrompt: string;
  /** Only set for a server added by address. */
  url?: string;
}

export const CONNECTOR_GROUPS: { id: ConnectorGroup; title: string }[] = [
  { id: 'popular', title: 'Beliebt' },
  { id: 'tasks', title: 'Termine und Aufgaben' },
  { id: 'business', title: 'Geschäft und Zahlungen' },
  { id: 'team', title: 'Verein und Team' },
  { id: 'forms', title: 'Formulare und Abläufe' },
];

export const CONNECTOR_SERVICES: ConnectorService[] = [
  {
    id: 'google', kind: 'google', name: 'Google', group: 'popular', color: '#FFFFFF', keywords: 'gmail mail kalender calendar drive dateien',
    can: ['Termine finden und eintragen', 'E-Mails suchen und Antworten entwerfen', 'Dateien in Drive finden'],
    tryPrompt: 'Was steht diese Woche in meinem Google Kalender?',
  },
  {
    id: 'calendly', kind: 'mcp', name: 'Calendly', group: 'popular', color: '#006BFF', keywords: 'termine buchung booking kalender',
    can: ['Gebuchte Termine anzeigen', 'Freie Zeiten finden', 'Buchungslinks verschicken'],
    tryPrompt: 'Welche Termine wurden diese Woche über Calendly gebucht?',
  },
  {
    id: 'microsoft', kind: 'microsoft', name: 'Microsoft 365', group: 'popular', color: '#2F2F2F', keywords: 'outlook mail kalender office',
    can: ['Outlook-Termine finden und eintragen', 'E-Mails suchen', 'Antworten entwerfen'],
    tryPrompt: 'Was steht diese Woche in meinem Outlook-Kalender?',
  },
  {
    id: 'notion', kind: 'mcp', name: 'Notion', group: 'popular', color: '#111111', keywords: 'notizen wissen dokumente datenbank',
    can: ['Seiten und Notizen finden', 'Neue Seiten anlegen', 'Listen aktuell halten'],
    tryPrompt: 'Suche in Notion nach meinen neuesten Notizen und fasse sie zusammen.',
  },
  {
    id: 'canva', kind: 'mcp', name: 'Canva', group: 'popular', color: '#7D2AE8', keywords: 'design flyer plakat bilder social media',
    can: ['Flyer und Beiträge entwerfen', 'Vorhandene Designs finden', 'Designs exportieren'],
    tryPrompt: 'Entwirf in Canva einen Flyer für meine nächste Veranstaltung.',
  },
  {
    id: 'paypal', kind: 'mcp', name: 'PayPal', group: 'popular', color: '#003087', keywords: 'zahlung rechnung geld',
    can: ['Rechnungen erstellen', 'Zahlungen nachsehen', 'Offene Beträge finden'],
    tryPrompt: 'Welche PayPal-Rechnungen sind noch offen?',
  },
  {
    id: 'calcom', kind: 'mcp', name: 'Cal.com', group: 'tasks', color: '#111111', keywords: 'termine buchung booking kalender',
    can: ['Buchungen anzeigen', 'Termine anlegen oder verschieben', 'Termin-Arten bearbeiten'],
    tryPrompt: 'Welche Buchungen habe ich diese Woche bei Cal.com?',
  },
  {
    id: 'todoist', kind: 'mcp', name: 'Todoist', group: 'tasks', color: '#E44332', keywords: 'aufgaben todo liste',
    can: ['Aufgaben anlegen', 'Den Tag planen', 'Erledigtes abhaken'],
    tryPrompt: 'Was steht heute in Todoist an?',
  },
  {
    id: 'ticktick', kind: 'mcp', name: 'TickTick', group: 'tasks', color: '#4772FA', keywords: 'aufgaben todo liste gewohnheiten',
    can: ['Aufgaben anlegen', 'Den Tag planen', 'Erledigtes abhaken'],
    tryPrompt: 'Was steht heute in TickTick an?',
  },
  {
    id: 'evernote', kind: 'mcp', name: 'Evernote', group: 'tasks', color: '#00A82D', keywords: 'notizen wissen',
    can: ['Notizen finden', 'Neue Notizen anlegen', 'Lange Notizen zusammenfassen'],
    tryPrompt: 'Suche in Evernote nach meinen neuesten Notizen und fasse sie zusammen.',
  },
  {
    id: 'stripe', kind: 'mcp', name: 'Stripe', group: 'business', color: '#635BFF', keywords: 'zahlung rechnung abo geld',
    can: ['Zahlungen und Kunden nachsehen', 'Rechnungen erstellen', 'Zahlungslinks anlegen'],
    tryPrompt: 'Wie liefen meine Stripe-Zahlungen in den letzten 7 Tagen?',
  },
  {
    id: 'sumup', kind: 'mcp', name: 'SumUp', group: 'business', color: '#111111', keywords: 'kasse kartenzahlung umsatz geld',
    can: ['Umsätze nachsehen', 'Auszahlungen prüfen', 'Belege finden'],
    tryPrompt: 'Wie viel Umsatz hatte ich gestern über SumUp?',
  },
  {
    id: 'wix', kind: 'mcp', name: 'Wix', group: 'business', color: '#0C6EFC', keywords: 'website webseite shop',
    can: ['Inhalte der Website nachsehen', 'Texte und Produkte ändern', 'Bestellungen finden'],
    tryPrompt: 'Welche Inhalte auf meiner Wix-Website sollte ich aktualisieren?',
  },
  {
    id: 'mailchimp', kind: 'mcp', name: 'Mailchimp', group: 'business', color: '#FFE01B', ink: '#241C15', keywords: 'newsletter email marketing',
    can: ['Newsletter entwerfen', 'Ergebnisse auswerten', 'Empfängerlisten ansehen'],
    tryPrompt: 'Wie lief mein letzter Newsletter in Mailchimp?',
  },
  {
    id: 'airtable', kind: 'mcp', name: 'Airtable', group: 'team', color: '#18BFFF', keywords: 'tabelle datenbank mitglieder',
    can: ['Einträge suchen', 'Neue Einträge anlegen', 'Listen auswerten'],
    tryPrompt: 'Welche Tabellen habe ich in Airtable?',
  },
  {
    id: 'monday', kind: 'mcp', name: 'monday', group: 'team', color: '#6161FF', keywords: 'projekt aufgaben board',
    can: ['Aufgaben und Boards nachsehen', 'Einträge anlegen', 'Den Stand zusammenfassen'],
    tryPrompt: 'Was ist in monday gerade überfällig?',
  },
  {
    id: 'clickup', kind: 'mcp', name: 'ClickUp', group: 'team', color: '#7B68EE', keywords: 'projekt aufgaben',
    can: ['Aufgaben finden', 'Aufgaben anlegen', 'Den Stand zusammenfassen'],
    tryPrompt: 'Was ist in ClickUp gerade überfällig?',
  },
  {
    id: 'miro', kind: 'mcp', name: 'Miro', group: 'team', color: '#FFD02F', ink: '#1C1C1E', keywords: 'whiteboard ideen workshop',
    can: ['Boards lesen', 'Ideen zusammenfassen', 'Notizen hinzufügen'],
    tryPrompt: 'Fasse mein neuestes Miro-Board zusammen.',
  },
  {
    id: 'tally', kind: 'mcp', name: 'Tally', group: 'forms', color: '#1C1C1E', keywords: 'formular umfrage anmeldung',
    can: ['Formulare erstellen', 'Antworten auswerten', 'Formulare ändern'],
    tryPrompt: 'Erstelle in Tally ein Anmeldeformular für unser Vereinsfest.',
  },
  {
    id: 'jotform', kind: 'mcp', name: 'Jotform', group: 'forms', color: '#FF6100', keywords: 'formular umfrage anmeldung',
    can: ['Formulare erstellen', 'Antworten auswerten', 'Formulare ändern'],
    tryPrompt: 'Erstelle in Jotform ein Anmeldeformular für unser Vereinsfest.',
  },
  {
    id: 'zapier', kind: 'mcp', name: 'Zapier', group: 'forms', color: '#FF4F00', keywords: 'automatisierung ablauf apps',
    can: ['Tausende weitere Apps erreichen', 'Aktionen in anderen Apps auslösen'],
    tryPrompt: 'Welche Aktionen kannst du über Zapier für mich ausführen?',
  },
  {
    id: 'make', kind: 'mcp', name: 'Make', group: 'forms', color: '#6D00CC', keywords: 'automatisierung ablauf szenario apps',
    can: ['Deine Szenarien starten', 'Abläufe nachsehen'],
    tryPrompt: 'Welche Szenarien habe ich in Make?',
  },
];

export const connectorServiceById = (id: string | null | undefined): ConnectorService | null =>
  CONNECTOR_SERVICES.find((s) => s.id === id) ?? null;

/** A server added by address, in the same shape as a catalogue entry. */
export function customService(name: string, url: string): ConnectorService {
  return {
    id: 'mcp', kind: 'mcp', name, url, group: 'forms', color: '#5F5F66', keywords: '', can: [],
    tryPrompt: `Was kannst du mit „${name}“ für mich tun?`,
  };
}

/** Catalogue entry for a stored connection (older servers send no `service`). */
export function serviceForConnector(c: ChatConnector): ConnectorService {
  return connectorServiceById(c.service ?? (c.kind === 'mcp' ? null : c.kind)) ?? customService(c.name, c.url ?? '');
}

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

export function searchServices(query: string): ConnectorService[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return CONNECTOR_SERVICES.filter((s) => {
    const text = fold(`${s.name} ${s.keywords} ${s.can.join(' ')}`);
    return words.every((w) => text.includes(w));
  });
}
