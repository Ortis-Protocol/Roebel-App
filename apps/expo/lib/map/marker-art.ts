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

/** U+FE0F is optional in stored emoji, so look both spellings up. */
const ART_BY_BASE = new Map(
  Object.entries(MARKER_ART).map(([emoji, art]) => [emoji.replace(/\uFE0F/g, ''), art])
);

export function markerArt(emoji: string | null | undefined): number | undefined {
  return emoji ? ART_BY_BASE.get(emoji.replace(/\uFE0F/g, '')) : undefined;
}
