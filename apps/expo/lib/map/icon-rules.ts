/**
 * Which icon a place gets. The assignment lives in Supabase only (table
 * `map_icon_rules`, also read by the web admin); this is just the matching.
 */
export type IconEntityType = 'event' | 'restaurant' | 'business' | 'org' | 'poi' | 'vehicle' | 'browse';

export type IconRule = {
  entity_type: string;
  /** `category` = exact value, `keyword` = regex on slug and name, `default` = nothing else matched. */
  match: string;
  value: string;
  emoji: string;
};

export type IconQuery = {
  entityType: IconEntityType;
  category?: string | null;
  slug?: string | null;
  name?: string | null;
};

export type EmojiFor = (query: IconQuery) => string;

/** Only for a device that never reached Supabase. */
const NO_RULE_EMOJI = '📍';

function toRegExp(source: string): RegExp | null {
  try {
    return new RegExp(source);
  } catch {
    return null;
  }
}

/** `rules` in table order: the first matching keyword wins. */
export function buildEmojiFor(rules: IconRule[]): EmojiFor {
  const exact = new Map<string, string>();
  const keywords: { entityType: string; pattern: RegExp; emoji: string }[] = [];
  for (const rule of rules) {
    if (rule.match === 'keyword') {
      const pattern = toRegExp(rule.value);
      if (pattern) keywords.push({ entityType: rule.entity_type, pattern, emoji: rule.emoji });
    } else {
      exact.set(`${rule.entity_type}:${rule.match}:${rule.value}`, rule.emoji);
    }
  }
  return ({ entityType, category, slug, name }) => {
    const byCategory = category ? exact.get(`${entityType}:category:${category}`) : undefined;
    if (byCategory) return byCategory;
    const haystack = `${slug ?? ''} ${name ?? ''}`.toLowerCase();
    const byKeyword = keywords.find((k) => k.entityType === entityType && k.pattern.test(haystack));
    return byKeyword?.emoji ?? exact.get(`${entityType}:default:`) ?? NO_RULE_EMOJI;
  };
}
