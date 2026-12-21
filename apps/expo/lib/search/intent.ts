/**
 * Reads what a search means, not just which letters it has: "vegan essen unter 10 €",
 * "konzert am wochenende", "was ist heute los?". The engine uses the result to filter
 * by date and price, to favour the right kinds of results and to hand questions to the AI.
 */
import { fold, terms as toTerms, words } from './normalize';

export type SearchKind =
  | 'page'
  | 'event'
  | 'movie'
  | 'restaurant'
  | 'dish'
  | 'listing'
  | 'deal'
  | 'tour'
  | 'miniapp'
  | 'audio'
  | 'proposal'
  | 'post'
  | 'news'
  | 'person'
  | 'org';

export type DateRange = { from: string; to: string; label: string };

export type SearchIntent = {
  /** Words that must match the content (category and date words removed). */
  terms: string[];
  when: DateRange | null;
  /** Kinds the query hints at; their results rank higher. */
  kinds: SearchKind[];
  diet: 'vegan' | 'vegetarisch' | null;
  free: boolean;
  maxPrice: number | null;
  /** Reads like a question for the AI rather than a lookup. */
  question: boolean;
  /** Short German labels of what was understood, shown as chips under the field. */
  understood: string[];
};

/** Words that only say WHICH kind of thing is wanted; they are not matched as text. */
const GENERIC: Record<string, { kinds: SearchKind[]; label: string }> = {
  essen: { kinds: ['restaurant', 'dish'], label: 'Essen' },
  hunger: { kinds: ['restaurant', 'dish'], label: 'Essen' },
  mittag: { kinds: ['dish', 'restaurant'], label: 'Mittagstisch' },
  mittagessen: { kinds: ['dish', 'restaurant'], label: 'Mittagstisch' },
  mittagstisch: { kinds: ['dish', 'restaurant'], label: 'Mittagstisch' },
  restaurant: { kinds: ['restaurant'], label: 'Gastronomie' },
  restaurants: { kinds: ['restaurant'], label: 'Gastronomie' },
  gastronomie: { kinds: ['restaurant'], label: 'Gastronomie' },
  lokal: { kinds: ['restaurant'], label: 'Gastronomie' },
  gericht: { kinds: ['dish'], label: 'Gerichte' },
  gerichte: { kinds: ['dish'], label: 'Gerichte' },
  speisekarte: { kinds: ['dish'], label: 'Gerichte' },
  kino: { kinds: ['movie'], label: 'Kino' },
  film: { kinds: ['movie'], label: 'Kino' },
  filme: { kinds: ['movie'], label: 'Kino' },
  event: { kinds: ['event'], label: 'Veranstaltungen' },
  events: { kinds: ['event'], label: 'Veranstaltungen' },
  veranstaltung: { kinds: ['event'], label: 'Veranstaltungen' },
  veranstaltungen: { kinds: ['event'], label: 'Veranstaltungen' },
  los: { kinds: ['event'], label: 'Veranstaltungen' },
  termine: { kinds: ['event'], label: 'Veranstaltungen' },
  unternehmen: { kinds: ['event'], label: 'Veranstaltungen' },
  kaufen: { kinds: ['listing', 'deal'], label: 'Marktplatz' },
  verkaufen: { kinds: ['listing'], label: 'Marktplatz' },
  gebraucht: { kinds: ['listing'], label: 'Marktplatz' },
  marktplatz: { kinds: ['listing'], label: 'Marktplatz' },
  kleinanzeigen: { kinds: ['listing'], label: 'Marktplatz' },
  angebot: { kinds: ['deal'], label: 'Angebote' },
  angebote: { kinds: ['deal'], label: 'Angebote' },
  rabatt: { kinds: ['deal'], label: 'Angebote' },
  gutschein: { kinds: ['deal'], label: 'Angebote' },
  deal: { kinds: ['deal'], label: 'Angebote' },
  deals: { kinds: ['deal'], label: 'Angebote' },
  ausflug: { kinds: ['tour'], label: 'Ausflüge' },
  ausfluge: { kinds: ['tour'], label: 'Ausflüge' },
  tour: { kinds: ['tour'], label: 'Ausflüge' },
  touren: { kinds: ['tour'], label: 'Ausflüge' },
  radtour: { kinds: ['tour'], label: 'Radtouren' },
  radtouren: { kinds: ['tour'], label: 'Radtouren' },
  wandern: { kinds: ['tour'], label: 'Ausflüge' },
  wanderung: { kinds: ['tour'], label: 'Ausflüge' },
  sternfahrt: { kinds: ['tour'], label: 'Sternfahrten' },
  sternfahrten: { kinds: ['tour'], label: 'Sternfahrten' },
  podcast: { kinds: ['audio'], label: 'Hören' },
  horen: { kinds: ['audio'], label: 'Hören' },
  horspiel: { kinds: ['audio'], label: 'Hören' },
  app: { kinds: ['miniapp', 'page'], label: 'Apps' },
  apps: { kinds: ['miniapp', 'page'], label: 'Apps' },
  umfrage: { kinds: ['proposal'], label: 'Umfragen' },
  umfragen: { kinds: ['proposal'], label: 'Umfragen' },
  abstimmung: { kinds: ['proposal'], label: 'Umfragen' },
  abstimmen: { kinds: ['proposal'], label: 'Umfragen' },
  vorschlag: { kinds: ['proposal'], label: 'Umfragen' },
  vorschlage: { kinds: ['proposal'], label: 'Umfragen' },
  nachrichten: { kinds: ['news', 'page'], label: 'Neuigkeiten' },
  neuigkeiten: { kinds: ['news'], label: 'Neuigkeiten' },
  news: { kinds: ['news'], label: 'Neuigkeiten' },
  beitrag: { kinds: ['post'], label: 'Beiträge' },
  beitrage: { kinds: ['post'], label: 'Beiträge' },
  posts: { kinds: ['post'], label: 'Beiträge' },
  leute: { kinds: ['person'], label: 'Menschen' },
  person: { kinds: ['person'], label: 'Menschen' },
  personen: { kinds: ['person'], label: 'Menschen' },
  menschen: { kinds: ['person'], label: 'Menschen' },
  nachbar: { kinds: ['person'], label: 'Menschen' },
  nachbarn: { kinds: ['person'], label: 'Menschen' },
  verein: { kinds: ['org'], label: 'Organisationen' },
  vereine: { kinds: ['org'], label: 'Organisationen' },
  firma: { kinds: ['org'], label: 'Organisationen' },
  geschaft: { kinds: ['org'], label: 'Organisationen' },
  laden: { kinds: ['org'], label: 'Organisationen' },
  organisation: { kinds: ['org'], label: 'Organisationen' },
  organisationen: { kinds: ['org'], label: 'Organisationen' },
};

/** Words that are real content AND hint at a kind ("pizza" is a dish name and food). */
const TOPICAL: Record<string, SearchKind[]> = {
  pizza: ['dish', 'restaurant'],
  doner: ['dish', 'restaurant'],
  kebab: ['dish', 'restaurant'],
  burger: ['dish', 'restaurant'],
  schnitzel: ['dish', 'restaurant'],
  fisch: ['dish', 'restaurant'],
  suppe: ['dish'],
  salat: ['dish'],
  pasta: ['dish'],
  nudeln: ['dish'],
  kuchen: ['dish', 'restaurant'],
  kaffee: ['restaurant', 'dish'],
  cafe: ['restaurant'],
  eis: ['restaurant', 'dish'],
  fruhstuck: ['restaurant', 'dish'],
  konzert: ['event'],
  party: ['event'],
  fest: ['event'],
  feier: ['event'],
  lesung: ['event'],
  ausstellung: ['event'],
  markt: ['event', 'listing'],
  weihnachtsmarkt: ['event'],
  flohmarkt: ['event', 'listing'],
  disco: ['event'],
  tanz: ['event'],
  sport: ['event', 'org'],
  fahrrad: ['listing', 'tour'],
  rad: ['tour'],
  baden: ['tour'],
  see: ['tour'],
  bus: ['page'],
  linie: ['page'],
};

/** Synonyms a term may also match as (weaker than the word itself). */
export const SYNONYMS: Record<string, string[]> = {
  konzert: ['musik', 'band', 'live', 'chor'],
  party: ['disco', 'tanz', 'feier', 'fete'],
  feier: ['fest', 'party'],
  fest: ['feier', 'festival'],
  fahrrad: ['rad', 'bike', 'velo'],
  rad: ['fahrrad', 'bike'],
  doner: ['kebab', 'doner'],
  kebab: ['doner'],
  kaffee: ['cafe', 'kuchen'],
  cafe: ['kaffee'],
  kinder: ['familie', 'kids', 'kind'],
  familie: ['kinder', 'kids'],
  hund: ['hunde', 'tier'],
  weihnachten: ['weihnacht', 'advent', 'weihnachtsmarkt'],
  silvester: ['neujahr', 'jahreswechsel'],
  bus: ['burgerbus', 'linie'],
  mull: ['abfall', 'abfallkalender', 'tonne'],
  abfall: ['mull', 'tonne'],
  wetter: ['regen', 'sonne'],
};

const WEEKDAYS = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'];
const QUESTION_START = /^(wie|wo|wann|was|warum|wieso|weshalb|welche[rsn]?|wer|gibt es|kann ich|darf ich|muss ich|hat|haben|ist|sind)\b/;
const FREE_WORDS = new Set(['kostenlos', 'gratis', 'umsonst', 'free', 'frei', 'kostenfrei']);
const DATE_WORDS = new Set([
  'heute', 'jetzt', 'abend', 'heutabend', 'morgen', 'ubermorgen', 'wochenende', 'woche', 'diese',
  'dieses', 'diesen', 'nachste', 'nachsten', 'nachstes', 'kommende', 'kommenden', 'monat', 'bald',
  'demnachst', 'tag', 'tage', 'datum', ...WEEKDAYS,
]);
const PRICE_WORDS = new Set(['unter', 'bis', 'max', 'maximal', 'hochstens', 'euro', 'eur', 'billig', 'gunstig']);

export function ymd(d: Date): string {
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}

function range(from: Date, to: Date, label: string): DateRange {
  return { from: ymd(from), to: ymd(to), label };
}

function parseWhen(raw: string, w: string[], now: Date): DateRange | null {
  const has = (x: string) => w.includes(x);
  const today = addDays(now, 0);
  const dow = today.getDay();

  // Explicit dates: 24.12. / 24.12.2026
  const m = raw.match(/\b(\d{1,2})\.(\d{1,2})\.?(\d{2,4})?\b/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]) - 1;
    let year = m[3] ? Number(m[3]) : today.getFullYear();
    if (year < 100) year += 2000;
    let d = new Date(year, month, day);
    if (!m[3] && d < today) d = new Date(year + 1, month, day);
    if (!Number.isNaN(d.getTime()) && d.getMonth() === month) {
      return range(d, d, `${day}.${month + 1}.`);
    }
  }
  if (has('ubermorgen')) return range(addDays(today, 2), addDays(today, 2), 'Übermorgen');
  if (has('morgen')) return range(addDays(today, 1), addDays(today, 1), 'Morgen');
  if (has('heute') || has('jetzt') || has('heutabend')) return range(today, today, 'Heute');
  if (has('wochenende')) {
    // Friday evening counts: Fri–Sun from Friday on, the coming Sat–Sun otherwise.
    if (dow === 0) return range(today, today, 'Wochenende');
    if (dow === 6) return range(today, addDays(today, 1), 'Wochenende');
    if (dow === 5) return range(today, addDays(today, 2), 'Wochenende');
    return range(addDays(today, 6 - dow), addDays(today, 7 - dow), 'Wochenende');
  }
  if (has('woche')) {
    const toSunday = (7 - dow) % 7;
    if (has('nachste') || has('nachsten') || has('kommende') || has('kommenden')) {
      const monday = addDays(today, toSunday + 1);
      return range(monday, addDays(monday, 6), 'Nächste Woche');
    }
    return range(today, addDays(today, toSunday), 'Diese Woche');
  }
  if (has('monat')) return range(today, addDays(today, 30), 'Nächste 30 Tage');
  if (has('bald') || has('demnachst')) return range(today, addDays(today, 14), 'Bald');
  for (let i = 0; i < WEEKDAYS.length; i++) {
    if (has(WEEKDAYS[i])) {
      const ahead = (i - dow + 7) % 7;
      const d = addDays(today, ahead);
      const label = WEEKDAYS[i][0].toUpperCase() + WEEKDAYS[i].slice(1);
      return range(d, d, label);
    }
  }
  return null;
}

function parseMaxPrice(raw: string): number | null {
  const f = fold(raw);
  const m = f.match(/(?:unter|bis|max(?:imal)?|hochstens)\s*(\d+(?:[.,]\d+)?)\s*(?:€|euro|eur)?/) ??
    f.match(/(\d+(?:[.,]\d+)?)\s*(?:€|euro|eur)\b/);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function parseIntent(raw: string, now: Date = new Date()): SearchIntent {
  const all = words(raw);
  const content = toTerms(raw);
  const kinds: SearchKind[] = [];
  const understood: string[] = [];
  const addKinds = (ks: SearchKind[]) => {
    for (const k of ks) if (!kinds.includes(k)) kinds.push(k);
  };

  const when = parseWhen(raw, all, now);
  if (when) understood.push(when.label);

  let diet: SearchIntent['diet'] = null;
  if (all.includes('vegan')) diet = 'vegan';
  else if (all.some((w) => w === 'vegetarisch' || w === 'veggie' || w === 'vegetarische')) diet = 'vegetarisch';
  if (diet) {
    addKinds(['dish', 'restaurant']);
    understood.push(diet === 'vegan' ? 'Vegan' : 'Vegetarisch');
  }

  // "frei" alone is too common ("Freibad", "frei haben"); only "Eintritt frei" counts.
  const free =
    all.some((w) => FREE_WORDS.has(w) && w !== 'frei') || (all.includes('eintritt') && all.includes('frei'));
  if (free) understood.push('Kostenlos');

  const maxPrice = parseMaxPrice(raw);
  if (maxPrice != null) understood.push(`bis ${String(maxPrice).replace('.', ',')} €`);

  const kept: string[] = [];
  for (const w of content) {
    const generic = GENERIC[w];
    if (generic) {
      addKinds(generic.kinds);
      if (!understood.includes(generic.label)) understood.push(generic.label);
      continue;
    }
    if (DATE_WORDS.has(w) && when) continue;
    if (free && (FREE_WORDS.has(w) || w === 'eintritt')) continue;
    if (PRICE_WORDS.has(w) || (maxPrice != null && /^\d+$/.test(w))) continue;
    if (diet && (w === 'vegan' || w === 'vegetarisch' || w === 'veggie' || w === 'vegetarische')) continue;
    if (when && /^\d+$/.test(w)) continue;
    if (TOPICAL[w]) addKinds(TOPICAL[w]);
    kept.push(w);
  }
  // A date without a kind means "what's on": events and films.
  if (when && kinds.length === 0) addKinds(['event', 'movie']);

  const trimmed = fold(raw.trim());
  const question = raw.includes('?') || QUESTION_START.test(trimmed) || content.length >= 6;

  return { terms: kept, when, kinds, diet, free, maxPrice, question, understood };
}
