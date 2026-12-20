import {
  eventEmoji,
  restaurantEmoji,
  businessEmoji,
  poiEmoji,
  markerImageForSlug,
  twemojiCodepoints,
  emojiImagesFor,
} from '@/lib/map/markers';
import { buildMarkerArt } from '@/lib/map/marker-art';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

describe('map marker emoji resolution', () => {
  it('maps event categories and falls back to 📍', () => {
    expect(eventEmoji('Musik')).toBe('🎵');
    expect(eventEmoji('Essen & Trinken')).toBe('🍴');
    expect(eventEmoji('Unbekannt')).toBe('📍');
    expect(eventEmoji(null)).toBe('📍');
  });

  it('maps business categories and falls back to 🏪', () => {
    expect(businessEmoji(null, 'gastronomie')).toBe('🍽️');
    expect(businessEmoji(null, 'handwerk')).toBe('🔨');
    expect(businessEmoji(null, null)).toBe('🏪');
  });

  it('slug overrides beat category emoji', () => {
    expect(businessEmoji('__test-doener', 'einzelhandel')).toBe('🥙');
    expect(restaurantEmoji('__test-doener')).toBe('🥙');
  });

  it('restaurants default to 🍽️', () => {
    expect(restaurantEmoji(null)).toBe('🍽️');
    expect(restaurantEmoji('unknown-slug')).toBe('🍽️');
  });

  it('maps poi types and falls back to ⭐', () => {
    expect(poiEmoji('swim_spot')).toBe('🏊');
    expect(poiEmoji('nope')).toBe('⭐');
  });

  it('resolves marker images by slug, undefined otherwise', () => {
    expect(markerImageForSlug('unknown')).toBeUndefined();
    expect(markerImageForSlug(null)).toBeUndefined();
  });
});

describe('restaurant emoji from name/slug keywords', () => {
  it('reads the kind of place off the slug or the name', () => {
    expect(restaurantEmoji('pizzeria-roma', 'Pizzeria Roma')).toBe('🍕');
    expect(restaurantEmoji('eiscafe-venezia')).toBe('🍦');
    expect(restaurantEmoji('haus-am-see', 'Döner Haus')).toBe('🥙');
    expect(restaurantEmoji('fischerhof', 'Fischerhof')).toBe('🐟');
    expect(restaurantEmoji('cafe-am-markt')).toBe('☕');
  });

  it('keeps the plain plate when nothing matches', () => {
    expect(restaurantEmoji('seeblick', 'Seeblick')).toBe('🍽️');
  });

  it('slug overrides still beat keywords', () => {
    expect(restaurantEmoji('__test-doener', 'Pizza Palace')).toBe('🥙');
  });
});

describe('emoji pin images', () => {
  it('builds Twemoji file names, dropping FE0F outside ZWJ sequences', () => {
    expect(twemojiCodepoints('🍕')).toBe('1f355');
    expect(twemojiCodepoints('🖼️')).toBe('1f5bc');
    expect(twemojiCodepoints('ℹ️')).toBe('2139');
    expect(twemojiCodepoints('🏳️‍🌈')).toBe('1f3f3-fe0f-200d-1f308');
  });

  const art = buildMarkerArt([{ emoji: '🍽', pin_url: 'https://x/pin.png', image_url: 'https://x/large.png' }]);

  it('uses our own art where there is one, with or without FE0F', () => {
    expect(art.pin('🍽️')).toBe('https://x/pin.png');
    expect(art.large('🍽')).toBe('https://x/large.png');
    expect(art.pin('🦄')).toBeUndefined();
    expect(emojiImagesFor([{ properties: { emoji: '🍽️' } }], art)).toEqual({
      '🍽️': { uri: 'https://x/pin.png', scale: 3 },
    });
  });

  it('registers nothing until the icon list is known', () => {
    expect(emojiImagesFor([{ properties: { emoji: '🍽️' } }], buildMarkerArt([], false))).toEqual({});
  });

  it('falls back to Twemoji, one entry per distinct emoji', () => {
    const images = emojiImagesFor([
      { properties: { emoji: '🦄' } },
      { properties: { emoji: '🦄' } },
      { properties: { emoji: '' } },
      { properties: null },
    ], art);
    expect(Object.keys(images)).toEqual(['🦄']);
    expect(images['🦄']).toEqual({ uri: expect.stringMatching(/\/72x72\/1f984\.png$/), scale: 2 });
  });
});
