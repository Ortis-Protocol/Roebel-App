// apps/web/src/lib/maps/marker-emoji.ts
// Default icon per map entity for the Karten-Icons admin. Which icon belongs to
// which category is stored in Supabase (map_icon_rules), not here.

export type MapMarkerEntityType = "event" | "restaurant" | "business" | "poi" | "org";

/** One row of `map_icon_rules`, the assignment the app and this admin share. */
export type MapIconRule = { entityType: string; match: string; value: string; emoji: string };

/**
 * The icon a pin gets without an override. Same matching as buildEmojiFor in
 * apps/expo/lib/map/icon-rules.ts: exact category, then the first keyword found
 * in slug or name, then the default of the entity type.
 */
export function defaultMarkerEmoji(
  rules: MapIconRule[],
  input: {
    entityType: MapMarkerEntityType;
    category?: string | null;
    slug?: string | null;
    name?: string | null;
  },
): string {
  const own = rules.filter((rule) => rule.entityType === input.entityType);
  const haystack = `${input.slug ?? ""} ${input.name ?? ""}`.toLowerCase();
  const found =
    own.find((rule) => rule.match === "category" && rule.value === input.category) ??
    own.find((rule) => rule.match === "keyword" && matches(rule.value, haystack)) ??
    own.find((rule) => rule.match === "default");
  return found?.emoji ?? "📍";
}

function matches(source: string, text: string): boolean {
  try {
    return new RegExp(source).test(text);
  } catch {
    return false;
  }
}

/**
 * True when a business belongs to the org by name.
 * SOURCE OF TRUTH: belongsToOrg in apps/expo/lib/map/org-lookup.ts.
 */
export function belongsToOrg(orgName: string, businessName: string): boolean {
  const normalize = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");
  const org = normalize(orgName);
  const biz = normalize(businessName);
  return org === biz || org.startsWith(`${biz} `);
}

/** One pinned thing on the Expo map, with what the pin currently shows.
 *  Lives here (not in the "use server" actions file) because server-action
 *  modules may only export async functions. */
export type MapMarkerEntity = {
  entityType: MapMarkerEntityType;
  entityId: string;
  name: string;
  /** Category / type / sub_type the default emoji is matched from. */
  category: string | null;
  defaultEmoji: string;
  /** Admin override, null = default. */
  emoji: string | null;
  /** Custom circular pin image, null = emoji pin. */
  imageUrl: string | null;
  /** Logo the app puts on the pin when nothing is set here (own logo, else the org's avatar). */
  logoUrl: string | null;
  /** The entity's own picture (logo/avatar/cover) — a handy source to crop from. */
  sourceImageUrl: string | null;
};

export const ENTITY_TYPE_LABELS: Record<MapMarkerEntityType, string> = {
  event: "Veranstaltung",
  restaurant: "Restaurant",
  business: "Gewerbe",
  poi: "POI",
  org: "Organisation",
};
