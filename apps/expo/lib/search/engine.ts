/**
 * The search engine behind the search dialog. Everything a small town has (events, dishes,
 * films, tours, listings, people, app pages …) fits in a few thousand records, so the
 * dialog loads a light index once and ranks on the device: instant, typo-tolerant
 * ("restuarant", "weinachtsmarkt"), German-aware and able to read intent from the query.
 */
import { editDistance, fold, typoBudget, words } from './normalize';
import { SYNONYMS, type SearchIntent, type SearchKind } from './intent';

export type SearchHref = string | { pathname: string; params: Record<string, string> };

export type SearchDocInput = {
  kind: SearchKind;
  id: string;
  title: string;
  subtitle?: string | null;
  image?: string | null;
  href: SearchHref;
  /** Weighted text besides the title (description, location, organiser …). */
  fields?: { text: string | null | undefined; weight: number }[];
  /** YYYY-MM-DD for dated things (events, films). */
  date?: string | null;
  price?: number | null;
  free?: boolean;
  vegan?: boolean;
  vegetarian?: boolean;
  placeAgs?: string | null;
  /** 0..1, how popular or featured the thing is. */
  popularity?: number;
};

export type SearchDoc = SearchDocInput & {
  key: string;
  /** Folded word → best field weight. */
  tokens: Map<string, number>;
  foldedTitle: string;
};

export type SearchHit = { doc: SearchDoc; score: number };

export function buildDoc(input: SearchDocInput): SearchDoc {
  const tokens = new Map<string, number>();
  const add = (text: string | null | undefined, weight: number) => {
    if (!text) return;
    for (const w of words(text)) {
      if ((tokens.get(w) ?? 0) < weight) tokens.set(w, weight);
    }
  };
  add(input.title, 1);
  for (const f of input.fields ?? []) add(f.text, f.weight);
  return {
    ...input,
    key: `${input.kind}:${input.id}`,
    tokens,
    foldedTitle: words(input.title).join(' '),
  };
}

/** How well one query term matches one document, 0..1. */
export function matchTerm(term: string, doc: SearchDoc): number {
  let best = 0;
  const budget = typoBudget(term.length);
  for (const [tok, weight] of doc.tokens) {
    if (weight <= best) continue;
    let s = 0;
    if (tok === term) s = 1;
    else if (term.length >= 2 && tok.startsWith(term)) s = 0.86;
    else if (term.length >= 1 && term.length < 2 && tok.startsWith(term) && weight >= 1) s = 0.5;
    else if (term.length >= 4 && tok.includes(term)) s = 0.66; // German compounds: "Weihnachts|markt"
    else if (budget > 0) {
      const d = editDistance(term, tok, budget);
      if (d <= budget) s = 0.62 - 0.12 * d;
      else if (tok.length > term.length) {
        // Typo in a word still being typed: "restuar" vs "restaurant".
        const p = editDistance(term, tok.slice(0, term.length), budget);
        if (p <= budget) s = 0.5 - 0.1 * p;
      }
    }
    s *= weight;
    if (s > best) best = s;
  }
  if (best < 0.7) {
    for (const syn of SYNONYMS[term] ?? []) {
      for (const [tok, weight] of doc.tokens) {
        if (tok === syn || (syn.length >= 4 && tok.includes(syn))) {
          best = Math.max(best, 0.7 * weight);
        }
      }
    }
  }
  return best;
}

const DATED: SearchKind[] = ['event', 'movie'];
const PRICED: SearchKind[] = ['dish', 'listing'];

/** Small prior per kind: places and plans first, chatter last. */
const KIND_PRIOR: Record<SearchKind, number> = {
  page: 1.08,
  event: 1.06,
  restaurant: 1.05,
  org: 1.04,
  person: 1,
  movie: 1,
  tour: 1,
  miniapp: 1,
  dish: 0.95,
  listing: 0.95,
  deal: 0.95,
  audio: 0.95,
  proposal: 0.95,
  news: 0.92,
  post: 0.8,
};

export type RankOptions = {
  /** Only these kinds (a tab in the dialog). */
  kinds?: SearchKind[] | null;
  /** Gemeinde keys in scope; rows without a place pass. null = everywhere. */
  placeAgs?: string[] | null;
  today?: string;
  limit?: number;
};

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export function scoreDoc(doc: SearchDoc, intent: SearchIntent, opts: RankOptions): number {
  if (opts.kinds && !opts.kinds.includes(doc.kind)) return 0;
  if (opts.placeAgs && doc.placeAgs && !opts.placeAgs.includes(doc.placeAgs)) return 0;

  const hasText = intent.terms.length > 0;
  let filterPenalty = 1;

  if (intent.when) {
    if (DATED.includes(doc.kind)) {
      if (!doc.date || doc.date < intent.when.from || doc.date > intent.when.to) return 0;
    } else if (!hasText) return 0;
    else filterPenalty *= 0.6;
  }
  if (intent.diet) {
    if (doc.kind === 'dish') {
      if (intent.diet === 'vegan' ? !doc.vegan : !(doc.vegetarian || doc.vegan)) return 0;
    } else if (!hasText) return 0; // dishes carry the restaurant name, so they answer "vegan" best
  }
  if (intent.free) {
    if (doc.kind === 'event' || doc.kind === 'listing') {
      if (!doc.free) return 0;
    } else if (!hasText) return 0;
  }
  if (intent.maxPrice != null) {
    if (PRICED.includes(doc.kind)) {
      if (doc.price == null || doc.price > intent.maxPrice) return 0;
    } else if (!hasText) return 0;
  }

  let base: number;
  if (!hasText) {
    // Pure intent ("heute", "kino", "vegan unter 10 €"): list what fits.
    if (intent.kinds.length && !intent.kinds.includes(doc.kind)) return 0;
    if (!intent.kinds.length && !intent.when && !intent.diet && !intent.free && intent.maxPrice == null) return 0;
    base = 0.5;
  } else {
    const scores = intent.terms.map((t) => matchTerm(t, doc));
    const matched = scores.filter((s) => s > 0).length;
    const need = intent.terms.length <= 2 ? intent.terms.length : Math.ceil(intent.terms.length * 0.67);
    if (matched < need) return 0;
    base = scores.reduce((a, b) => a + b, 0) / intent.terms.length;
    const phrase = intent.terms.join(' ');
    if (doc.foldedTitle === phrase) base += 0.5;
    else if (doc.foldedTitle.startsWith(phrase)) base += 0.3;
    else if (intent.terms.length > 1 && doc.foldedTitle.includes(phrase)) base += 0.2;
  }

  let score = base * KIND_PRIOR[doc.kind] * filterPenalty;
  if (intent.kinds.includes(doc.kind)) score *= 1.35;

  if (doc.date && DATED.includes(doc.kind) && opts.today) {
    const ahead = daysBetween(opts.today, doc.date);
    if (ahead < 0) score *= 0.5;
    else if (ahead <= 7) score *= 1.15;
    else if (ahead <= 30) score *= 1.05;
  }
  if (doc.popularity) score *= 1 + 0.12 * doc.popularity;
  // Ties: earlier events first, shorter titles (closer matches) first.
  if (!hasText && doc.date) score -= daysBetween(opts.today ?? doc.date, doc.date) * 0.0001;
  score -= doc.title.length * 0.00001;
  return score;
}

export function rank(docs: SearchDoc[], intent: SearchIntent, opts: RankOptions = {}): SearchHit[] {
  const hits: SearchHit[] = [];
  for (const doc of docs) {
    const score = scoreDoc(doc, intent, opts);
    if (score > 0.12) hits.push({ doc, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return opts.limit ? hits.slice(0, opts.limit) : hits;
}

// ── Vocabulary: autocomplete and "did you mean" ──────────────────────────────

export type Vocabulary = Map<string, { display: string; count: number }>;

const SPLIT = /[\s,.;:!?()"'„“”‚‘’–—\-/&+|·]+/;

/** Every word of every title, folded, with its nicest spelling and how often it appears. */
export function buildVocabulary(docs: SearchDoc[]): Vocabulary {
  const vocab: Vocabulary = new Map();
  for (const d of docs) {
    if (d.kind === 'post') continue; // free text, too noisy for suggestions
    for (const raw of d.title.split(SPLIT)) {
      if (raw.length < 3 || /^\d+$/.test(raw)) continue;
      const key = fold(raw);
      const cur = vocab.get(key);
      if (cur) cur.count += 1;
      else vocab.set(key, { display: raw, count: 1 });
    }
  }
  return vocab;
}

/**
 * Completions for what's being typed: the last word finished from the town's own words
 * ("weih" → "Weihnachtsmarkt"), plus whole titles that start like the query.
 */
export function completions(query: string, docs: SearchDoc[], vocab: Vocabulary, max = 4): string[] {
  const typed = query.replace(/\s+$/, '');
  if (!typed) return [];
  const all = words(typed);
  const last = all[all.length - 1];
  if (!last) return [];
  const head = typed.slice(0, typed.length - typed.split(/\s+/).pop()!.length);
  const out: string[] = [];
  const seen = new Set<string>([fold(typed)]);
  const push = (s: string) => {
    const k = fold(s);
    if (seen.has(k) || out.length >= max) return;
    seen.add(k);
    out.push(s);
  };

  const qFold = all.join(' ');
  for (const d of docs) {
    if (d.kind === 'post' || d.kind === 'person') continue;
    if (d.foldedTitle.startsWith(qFold) && d.title.length <= 48) push(d.title);
    if (out.length >= 2) break;
  }
  const words_ = [...vocab.entries()]
    .filter(([k]) => k.startsWith(last) && k !== last)
    .sort((a, b) => b[1].count - a[1].count || a[0].length - b[0].length);
  for (const [, v] of words_) push(`${head}${v.display}`);
  return out;
}

/** A corrected query when some words look misspelt, or null. */
export function didYouMean(intent: SearchIntent, vocab: Vocabulary): string | null {
  let changed = false;
  const fixed = intent.terms.map((t) => {
    if (vocab.has(t) || t.length < 4) return t;
    let best: { word: string; d: number; count: number } | null = null;
    const budget = typoBudget(t.length);
    for (const [k, v] of vocab) {
      const d = editDistance(t, k, budget);
      if (d > budget) continue;
      if (!best || d < best.d || (d === best.d && v.count > best.count)) best = { word: v.display, d, count: v.count };
    }
    if (best) {
      changed = true;
      return best.word;
    }
    return t;
  });
  return changed ? fixed.join(' ') : null;
}

