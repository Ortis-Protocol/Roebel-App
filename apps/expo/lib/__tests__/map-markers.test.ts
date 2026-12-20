import {
  markerImageForSlug,
  twemojiCodepoints,
  emojiImagesFor,
} from '@/lib/map/markers';
import { buildMarkerArt } from '@/lib/map/marker-art';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

describe('markerImageForSlug', () => {
  it('resolves marker images by slug, undefined otherwise', () => {
    expect(markerImageForSlug('unknown')).toBeUndefined();
    expect(markerImageForSlug(null)).toBeUndefined();
  });
});

describe('emoji pin images', () => {
  it('builds Twemoji file names, dropping FE0F outside ZWJ sequences', () => {
    expect(twemojiCodepoints('🍕')).toBe('1f355');
    expect(twemojiCodepoints('🖼️')).toBe('1f5bc');
    expect(twemojiCodepoints('ℹ️')).toBe('2139');
    expect(twemojiCodepoints('🏳️‍🌈')).toBe('1f3f3-fe0f-200d-1f308');
  });

  const art = buildMarkerArt({
    icons: [{ emoji: '🍽', pin_url: 'https://x/pin.png', image_url: 'https://x/large.png' }],
    rules: [],
  });

  it('uses our own art where there is one, with or without FE0F', () => {
    expect(art.pin('🍽️')).toBe('https://x/pin.png');
    expect(art.large('🍽')).toBe('https://x/large.png');
    expect(art.pin('🦄')).toBeUndefined();
    expect(emojiImagesFor([{ properties: { emoji: '🍽️' } }], art)).toEqual({
      '🍽️': { uri: 'https://x/pin.png', scale: 3 },
    });
  });

  it('registers nothing until the icon list is known', () => {
    expect(emojiImagesFor([{ properties: { emoji: '🍽️' } }], buildMarkerArt({ icons: [], rules: [] }, false))).toEqual({});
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
