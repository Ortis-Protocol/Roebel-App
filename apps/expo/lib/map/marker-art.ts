/**
 * Illustrated map icons (miniature-model style, kie.ai, 2026-12-20), keyed by
 * the emoji they stand in for. The emoji stays the data format (category
 * tables, admin overrides); an emoji without a picture here falls back to
 * Twemoji in emojiImagesFor(). Files are 108 px @3x = 36 pt, transparent.
 * Made with apps/expo/scripts/gen-map-icons.mjs.
 */
export const MARKER_ART: Record<string, number> = {
  '🎵': require('@/assets/map-markers/musik.png'),
  '🎭': require('@/assets/map-markers/kultur.png'),
  '⚽': require('@/assets/map-markers/sport.png'),
  '🎉': require('@/assets/map-markers/fest.png'),
  '🌳': require('@/assets/map-markers/natur.png'),
  '🏰': require('@/assets/map-markers/burg.png'),
  '📖': require('@/assets/map-markers/lesung.png'),
  '⛪': require('@/assets/map-markers/kirche.png'),
  '🖼️': require('@/assets/map-markers/ausstellung.png'),
  '🏛️': require('@/assets/map-markers/rathaus.png'),
  '🍴': require('@/assets/map-markers/besteck.png'),
  '📍': require('@/assets/map-markers/pin.png'),
  '🍽️': require('@/assets/map-markers/restaurant.png'),
  '🛍️': require('@/assets/map-markers/einkaufen.png'),
  '🔨': require('@/assets/map-markers/handwerk.png'),
  '🤝': require('@/assets/map-markers/dienstleistung.png'),
  '💊': require('@/assets/map-markers/gesundheit.png'),
  '📚': require('@/assets/map-markers/bildung.png'),
  '⛵': require('@/assets/map-markers/segeln.png'),
  '🏠': require('@/assets/map-markers/haus.png'),
  '🏪': require('@/assets/map-markers/laden.png'),
  '🎗️': require('@/assets/map-markers/verein.png'),
  '🗳️': require('@/assets/map-markers/wahl.png'),
  '🚻': require('@/assets/map-markers/wc.png'),
  '🚰': require('@/assets/map-markers/trinkwasser.png'),
  '🔧': require('@/assets/map-markers/werkzeug.png'),
  '🚲': require('@/assets/map-markers/fahrrad.png'),
  '🏊': require('@/assets/map-markers/badestelle.png'),
  'ℹ️': require('@/assets/map-markers/info.png'),
  '🦅': require('@/assets/map-markers/adler.png'),
  '🔭': require('@/assets/map-markers/aussicht.png'),
  '⭐': require('@/assets/map-markers/stern.png'),
  '🕐': require('@/assets/map-markers/uhr.png'),
  '🍕': require('@/assets/map-markers/pizza.png'),
  '🥙': require('@/assets/map-markers/doener.png'),
  '🍔': require('@/assets/map-markers/burger.png'),
  '🍣': require('@/assets/map-markers/sushi.png'),
  '🍛': require('@/assets/map-markers/curry.png'),
  '🍦': require('@/assets/map-markers/eis.png'),
  '🥐': require('@/assets/map-markers/baecker.png'),
  '☕': require('@/assets/map-markers/cafe.png'),
  '🐟': require('@/assets/map-markers/fisch.png'),
  '🥩': require('@/assets/map-markers/steak.png'),
  '🍺': require('@/assets/map-markers/bier.png'),
  '🍷': require('@/assets/map-markers/wein.png'),
  '🍟': require('@/assets/map-markers/pommes.png'),
  '🏨': require('@/assets/map-markers/hotel.png'),
  '🚌': require('@/assets/map-markers/bus.png'),
  '🚐': require('@/assets/map-markers/stadtbus.png'),
  '🌲': require('@/assets/map-markers/nationalparkbus.png'),
  '💛': require('@/assets/map-markers/buergerbus.png'),
  '⛴️': require('@/assets/map-markers/faehre.png'),
  '🚆': require('@/assets/map-markers/zug.png'),
};

export const MARKER_ART_LARGE: Record<string, number> = {
  '🎵': require('@/assets/map-markers/large/musik.webp'),
  '🎭': require('@/assets/map-markers/large/kultur.webp'),
  '⚽': require('@/assets/map-markers/large/sport.webp'),
  '🎉': require('@/assets/map-markers/large/fest.webp'),
  '🌳': require('@/assets/map-markers/large/natur.webp'),
  '🏰': require('@/assets/map-markers/large/burg.webp'),
  '📖': require('@/assets/map-markers/large/lesung.webp'),
  '⛪': require('@/assets/map-markers/large/kirche.webp'),
  '🖼️': require('@/assets/map-markers/large/ausstellung.webp'),
  '🏛️': require('@/assets/map-markers/large/rathaus.webp'),
  '🍴': require('@/assets/map-markers/large/besteck.webp'),
  '📍': require('@/assets/map-markers/large/pin.webp'),
  '🍽️': require('@/assets/map-markers/large/restaurant.webp'),
  '🛍️': require('@/assets/map-markers/large/einkaufen.webp'),
  '🔨': require('@/assets/map-markers/large/handwerk.webp'),
  '🤝': require('@/assets/map-markers/large/dienstleistung.webp'),
  '💊': require('@/assets/map-markers/large/gesundheit.webp'),
  '📚': require('@/assets/map-markers/large/bildung.webp'),
  '⛵': require('@/assets/map-markers/large/segeln.webp'),
  '🏠': require('@/assets/map-markers/large/haus.webp'),
  '🏪': require('@/assets/map-markers/large/laden.webp'),
  '🎗️': require('@/assets/map-markers/large/verein.webp'),
  '🗳️': require('@/assets/map-markers/large/wahl.webp'),
  '🚻': require('@/assets/map-markers/large/wc.webp'),
  '🚰': require('@/assets/map-markers/large/trinkwasser.webp'),
  '🔧': require('@/assets/map-markers/large/werkzeug.webp'),
  '🚲': require('@/assets/map-markers/large/fahrrad.webp'),
  '🏊': require('@/assets/map-markers/large/badestelle.webp'),
  'ℹ️': require('@/assets/map-markers/large/info.webp'),
  '🦅': require('@/assets/map-markers/large/adler.webp'),
  '🔭': require('@/assets/map-markers/large/aussicht.webp'),
  '⭐': require('@/assets/map-markers/large/stern.webp'),
  '🕐': require('@/assets/map-markers/large/uhr.webp'),
  '🍕': require('@/assets/map-markers/large/pizza.webp'),
  '🥙': require('@/assets/map-markers/large/doener.webp'),
  '🍔': require('@/assets/map-markers/large/burger.webp'),
  '🍣': require('@/assets/map-markers/large/sushi.webp'),
  '🍛': require('@/assets/map-markers/large/curry.webp'),
  '🍦': require('@/assets/map-markers/large/eis.webp'),
  '🥐': require('@/assets/map-markers/large/baecker.webp'),
  '☕': require('@/assets/map-markers/large/cafe.webp'),
  '🐟': require('@/assets/map-markers/large/fisch.webp'),
  '🥩': require('@/assets/map-markers/large/steak.webp'),
  '🍺': require('@/assets/map-markers/large/bier.webp'),
  '🍷': require('@/assets/map-markers/large/wein.webp'),
  '🍟': require('@/assets/map-markers/large/pommes.webp'),
  '🏨': require('@/assets/map-markers/large/hotel.webp'),
  '🚌': require('@/assets/map-markers/large/bus.webp'),
  '🚐': require('@/assets/map-markers/large/stadtbus.webp'),
  '🌲': require('@/assets/map-markers/large/nationalparkbus.webp'),
  '💛': require('@/assets/map-markers/large/buergerbus.webp'),
  '⛴️': require('@/assets/map-markers/large/faehre.webp'),
  '🚆': require('@/assets/map-markers/large/zug.webp'),
};

/** U+FE0F is optional in stored emoji, so look both spellings up. */
const bare = (emoji: string) => emoji.replace(/\uFE0F/g, '');
const byBase = (art: Record<string, number>) =>
  new Map(Object.entries(art).map(([emoji, file]) => [bare(emoji), file]));
const ART_BY_BASE = byBase(MARKER_ART);
const LARGE_ART_BY_BASE = byBase(MARKER_ART_LARGE);

/** Pin-sized art (36 pt). */
export function markerArt(emoji: string | null | undefined): number | undefined {
  return emoji ? ART_BY_BASE.get(bare(emoji)) : undefined;
}

/** The same picture at 216 px, for anything drawn larger than a pin. */
export function markerArtLarge(emoji: string | null | undefined): number | undefined {
  return emoji ? LARGE_ART_BY_BASE.get(bare(emoji)) : undefined;
}
