/**
 * Text folding for search. Both the query and the indexed text go through the same
 * functions, so "Muritz", "Mueritz" and "Müritz" all meet at "muritz".
 */

const STOPWORDS = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer',
  'und', 'oder', 'in', 'im', 'am', 'an', 'auf', 'aus', 'bei', 'beim', 'fur', 'mit',
  'von', 'vom', 'zu', 'zum', 'zur', 'es', 'ist', 'gibt', 'ich', 'mich', 'mir', 'wir',
  'was', 'wo', 'wann', 'wie', 'welche', 'welcher', 'welches', 'kann', 'man', 'hier',
  'the', 'a', 'of', 'and', 'to', 'for', 'nach', 'suche', 'suchen', 'bitte', 'gerne',
  'mal', 'so', 'etwas',
]);

/** Lower case, umlauts and accents folded, "ae/oe/ue" spelled forms folded the same way. */
export function fold(input: string): string {
  return input
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ae/g, 'a')
    .replace(/oe/g, 'o')
    .replace(/ue/g, 'u');
}

/** Folded words, punctuation removed. Keeps stop words (titles need them for phrase checks). */
export function words(input: string): string[] {
  return fold(input)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Folded words without stop words: what a query is matched with. */
export function terms(input: string): string[] {
  return words(input).filter((w) => !STOPWORDS.has(w));
}

export function isStopword(word: string): boolean {
  return STOPWORDS.has(word);
}

/**
 * Damerau–Levenshtein distance (adjacent swaps count as one edit), cut off at `max`:
 * returns max + 1 as soon as the distance can't stay within it.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prevPrev: number[] = new Array(b.length + 1).fill(0);
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = new Array(b.length + 1);
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prevPrev[j - 2] + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    for (let j = 0; j <= b.length; j++) prevPrev[j] = prev[j];
    prev = cur;
  }
  return prev[b.length];
}

/** How many typos a word of this length may carry. */
export function typoBudget(length: number): number {
  if (length >= 8) return 2;
  if (length >= 4) return 1;
  return 0;
}

/**
 * Where `query`'s words show up in `text`, as [start, end) ranges of the ORIGINAL string,
 * for bold highlighting. Matches word starts first, then anywhere.
 */
export function highlightRanges(text: string, query: string): [number, number][] {
  const q = terms(query).filter((t) => t.length >= 1);
  if (!q.length || !text) return [];
  // Fold character by character so indices map back to the original string.
  const map: number[] = [];
  let folded = '';
  for (let i = 0; i < text.length; i++) {
    const f = fold(text[i]);
    for (let k = 0; k < f.length; k++) {
      folded += f[k];
      map.push(i);
    }
  }
  const ranges: [number, number][] = [];
  for (const t of q) {
    let at = -1;
    const re = new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
    const m = re.exec(folded);
    if (m) at = m.index + m[1].length;
    else if (t.length >= 3) at = folded.indexOf(t);
    if (at < 0) continue;
    const start = map[at];
    const end = map[Math.min(at + t.length, map.length) - 1] + 1;
    ranges.push([start, end]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}
