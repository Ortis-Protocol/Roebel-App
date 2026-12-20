/**
 * Marker appearance for the main map: how an emoji becomes a picture, and the
 * custom PNG registry. Which emoji a place gets is decided in icon-rules.ts.
 */

import type { MarkerArt } from './marker-art';

export type MarkerSize = 'sm' | 'md' | 'lg';

/**
 * Per-pin override from the `map_marker_icons` table (set in the web admin
 * under Karten-Icons): an emoji instead of the computed default and/or a
 * custom circular PNG. Keyed by the feature fid (`<entityType>-<id>`).
 */
export type MapMarkerIcon = { emoji: string | null; image_url: string | null };
export type MapMarkerIcons = Map<string, MapMarkerIcon>;

/** Custom marker PNGs are rendered at 288 px; scale 3 makes them 96 "points"
 *  before ICON_SCALE, i.e. the same pixel budget as a bundled @3x asset. */
export const MARKER_IMAGE_SCALE = 3;

// Custom PNG pins: registry key → bundled asset (128×128 recommended).
// Keys are referenced from GeoJSON feature `markerImage` properties and
// registered on the map via <Mapbox.Images images={MARKER_IMAGES} />.
export const MARKER_IMAGES: Record<string, number> = {
  // muehle: require('@/assets/map-markers/muehle.png'),
};

// Per-place PNG pin by slug. Beats emoji entirely when set.
export const SLUG_MARKER_IMAGE_OVERRIDES: Record<string, string> = {
  // 'muehle-roebel': 'muehle',
};

export function markerImageForSlug(slug: string | null): string | undefined {
  if (!slug) return undefined;
  return SLUG_MARKER_IMAGE_OVERRIDES[slug];
}

// Mapbox draws symbol text from SDF glyph fonts that contain no emoji, so an
// emoji `textField` renders as nothing. Pins therefore draw each emoji as an
// image registered under the emoji string itself — the layers use
// `iconImage: ['get', 'emoji']`. The image is our own illustration
// (Supabase `map_icons`, see marker-art.ts) or, for an emoji without one, the 72 px Twemoji PNG.
const TWEMOJI_BASE = 'https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/72x72/';

/** 72 px Twemoji at scale 2 = 36 pt at iconSize 1, the same as our 108 px art at scale 3. */
export const EMOJI_IMAGE_SCALE = 2;
export const MARKER_ART_SCALE = 3;
export const EMOJI_IMAGE_POINTS = 36;

/** Twemoji file name: hex code points joined by '-'; U+FE0F is dropped
 *  unless the sequence is a ZWJ sequence (Twemoji's own convention). */
export function twemojiCodepoints(emoji: string): string {
  const points = Array.from(emoji).map((c) => c.codePointAt(0)!);
  const kept = points.includes(0x200d) ? points : points.filter((p) => p !== 0xfe0f);
  return kept.map((p) => p.toString(16)).join('-');
}

export function emojiImageUrl(emoji: string): string {
  return `${TWEMOJI_BASE}${twemojiCodepoints(emoji)}.png`;
}

/** Map image registry for every distinct emoji in the given features. */
export function emojiImagesFor(
  features: { properties: { emoji?: string | null } | null }[],
  art: MarkerArt
): Record<string, { uri: string; scale: number }> {
  const images: Record<string, { uri: string; scale: number }> = {};
  // Registering Twemoji first would leave them on the map: a name is drawn once.
  if (!art.ready) return images;
  for (const f of features) {
    const emoji = f.properties?.emoji;
    if (emoji && !images[emoji]) {
      const own = art.pin(emoji);
      images[emoji] = own
        ? { uri: own, scale: MARKER_ART_SCALE }
        : { uri: emojiImageUrl(emoji), scale: EMOJI_IMAGE_SCALE };
    }
  }
  return images;
}
