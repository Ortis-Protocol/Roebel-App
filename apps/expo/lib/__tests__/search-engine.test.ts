import { buildDoc, buildVocabulary, completions, didYouMean, rank, type SearchDocInput } from '../search/engine';
import { parseIntent } from '../search/intent';
import { fold, highlightRanges } from '../search/normalize';
import { pageDocs } from '../search/pages';

// Wednesday 2026-12-23
const NOW = new Date(2026, 11, 23, 10, 0, 0);
const TODAY = '2026-12-23';

const inputs: SearchDocInput[] = [
  ...pageDocs(),
  { kind: 'event', id: 'e1', title: 'Weihnachtsmarkt am Marktplatz', href: '/event/e1', date: '2026-12-23', free: true, fields: [{ text: 'Glühwein und Musik', weight: 0.45 }] },
  { kind: 'event', id: 'e2', title: 'Silvesterparty im Hafen', href: '/event/e2', date: '2026-12-31', free: false, price: 15, fields: [{ text: 'party', weight: 0.8 }] },
  { kind: 'event', id: 'e3', title: 'Chorkonzert in der Marienkirche', href: '/event/e3', date: '2026-12-26', free: true, fields: [{ text: 'musik', weight: 0.8 }] },
  { kind: 'restaurant', id: 'r1', title: 'Restaurant Seeblick', href: '/restaurant/seeblick' },
  { kind: 'dish', id: 'd1', title: 'Pizza Margherita', href: '/restaurant/dish/d1', price: 8.5, vegetarian: true },
  { kind: 'dish', id: 'd2', title: 'Gemüsecurry', href: '/restaurant/dish/d2', price: 11, vegan: true, vegetarian: true },
  { kind: 'dish', id: 'd3', title: 'Schnitzel Wiener Art', href: '/restaurant/dish/d3', price: 14 },
  { kind: 'listing', id: 'l1', title: 'Damenfahrrad 28 Zoll', href: '/marketplace/l1', price: 60 },
  { kind: 'person', id: 'p1', title: 'Jürgen Müller', href: '/user/juergen' },
];
const docs = inputs.map(buildDoc);
const vocab = buildVocabulary(docs);
const search = (q: string, kinds?: any) =>
  rank(docs, parseIntent(q, NOW), { today: TODAY, kinds }).map((h) => h.doc.id);

describe('normalize', () => {
  it('folds umlauts and their spelled forms the same way', () => {
    expect(fold('Müritz')).toBe(fold('Mueritz'));
    expect(fold('Straße')).toBe('strasse');
  });
  it('finds highlight ranges in the original text', () => {
    expect(highlightRanges('Sports and Socials', 'social')).toEqual([[11, 17]]);
  });
});

describe('intent', () => {
  it('reads dates', () => {
    expect(parseIntent('heute', NOW).when).toMatchObject({ from: TODAY, to: TODAY });
    expect(parseIntent('konzert am wochenende', NOW).when).toMatchObject({ from: '2026-12-26', to: '2026-12-27' });
    expect(parseIntent('31.12.', NOW).when).toMatchObject({ from: '2026-12-31' });
  });
  it('reads diet, price and kind words and drops them from the text', () => {
    const i = parseIntent('vegan essen unter 12 €', NOW);
    expect(i.diet).toBe('vegan');
    expect(i.maxPrice).toBe(12);
    expect(i.kinds).toContain('dish');
    expect(i.terms).toEqual([]);
  });
  it('spots questions', () => {
    expect(parseIntent('wann fährt der bus nach waren?', NOW).question).toBe(true);
    expect(parseIntent('pizza', NOW).question).toBe(false);
  });
});

describe('rank', () => {
  it('matches word starts, compounds and typos', () => {
    expect(search('weihn')[0]).toBe('e1');
    expect(search('markt')).toContain('e1');
    expect(search('weinachtsmarkt')[0]).toBe('e1');
    expect(search('restuarant')).toContain('r1');
    expect(search('juergen')).toContain('p1');
  });
  it('uses synonyms', () => {
    expect(search('konzert')).toContain('e3');
    expect(search('fahrrad')).toContain('l1');
  });
  it('filters by intent without text', () => {
    expect(search('heute')).toEqual(['e1']);
    expect(search('vegan')).toEqual(['d2']);
    expect(search('vegetarisch unter 10 euro')).toEqual(['d1']);
    expect(search('kostenlos am wochenende')).toEqual(['e3']);
  });
  it('finds app pages by keyword', () => {
    expect(search('müll')[0]).toBe('abfall');
    expect(search('busfahrplan').length).toBeGreaterThan(0);
  });
  it('respects a kind filter', () => {
    expect(search('markt', ['page'])).not.toContain('e1');
  });
});

describe('suggestions', () => {
  it('completes the word being typed from the town’s words', () => {
    expect(completions('weih', docs, vocab)).toContain('Weihnachtsmarkt am Marktplatz');
  });
  it('suggests a spelling', () => {
    expect(didYouMean(parseIntent('silvesterpary', NOW), vocab)).toBe('Silvesterparty');
  });
});
