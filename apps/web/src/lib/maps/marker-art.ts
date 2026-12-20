// Illustrated map icons. The pictures live in Supabase only (table `map_icons`),
// which the Expo app reads too.

export type MapIcon = { id: string; emoji: string; label: string; imageUrl: string };

/** U+FE0F is optional in typed and stored emoji, so both spellings match. */
const bare = (emoji: string) => emoji.replace(/\uFE0F/g, "");

export function findMapIcon(icons: MapIcon[], emoji: string | null | undefined): MapIcon | undefined {
  return emoji ? icons.find((icon) => bare(icon.emoji) === bare(emoji)) : undefined;
}

/** A logo as the app draws it on the pin (see api/map-pin). */
export function logoPinUrl(logoUrl: string): string {
  return `/api/map-pin?src=${encodeURIComponent(logoUrl)}`;
}
