import { buildEmojiFor, type IconRule } from '@/lib/map/icon-rules';

const rule = (entity_type: string, match: string, value: string, emoji: string): IconRule => ({
  entity_type,
  match,
  value,
  emoji,
});

const emojiFor = buildEmojiFor([
  rule('restaurant', 'keyword', 'pizz', '🍕'),
  rule('restaurant', 'keyword', 'd(ö|oe)ner|kebap', '🥙'),
  rule('restaurant', 'keyword', '(broken', '💥'),
  rule('restaurant', 'keyword', 'bar\\b|pub\\b', '🍺'),
  rule('restaurant', 'default', '', '🍽'),
  rule('event', 'category', 'Musik', '🎵'),
  rule('event', 'default', '', '📍'),
  rule('poi', 'category', 'swim_spot', '🏊'),
  rule('poi', 'default', '', '⭐'),
]);

describe('icon rules', () => {
  it('matches a category exactly and falls back to the default of its type', () => {
    expect(emojiFor({ entityType: 'event', category: 'Musik' })).toBe('🎵');
    expect(emojiFor({ entityType: 'event', category: 'Unbekannt' })).toBe('📍');
    expect(emojiFor({ entityType: 'poi', category: 'Musik' })).toBe('⭐');
    expect(emojiFor({ entityType: 'poi' })).toBe('⭐');
  });

  it('reads keywords off slug and name, first match wins', () => {
    expect(emojiFor({ entityType: 'restaurant', slug: 'haus-am-see', name: 'Döner Haus' })).toBe('🥙');
    expect(emojiFor({ entityType: 'restaurant', slug: 'pizza-doener' })).toBe('🍕');
    expect(emojiFor({ entityType: 'restaurant', name: 'Die Bar' })).toBe('🍺');
    expect(emojiFor({ entityType: 'restaurant', name: 'Barbara' })).toBe('🍽');
  });

  it('keeps keywords to their own entity type', () => {
    expect(emojiFor({ entityType: 'event', name: 'Pizza backen' })).toBe('📍');
  });

  it('answers with a pin when there are no rules', () => {
    expect(buildEmojiFor([])({ entityType: 'business', category: 'handwerk' })).toBe('📍');
  });
});
