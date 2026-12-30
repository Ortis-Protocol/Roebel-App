import type { RecordEvent } from "@ortis-protocol/record-client";
import { DEFAULT_NODE_URL, getNodeUrl } from "./node";

/**
 * Which town the person is looking at (OSP-18 section 2). A node can serve more
 * than one: an entry names its place with a `de.ags` label, and an entry without
 * a label belongs to the node's home place.
 */
export type Place = { ags: string; name: string };

const NAMESPACE = "de.ags";
const STORE = "ortis-lite:place";

/** The places the default node serves, home first. A manifest field for this is only proposed so far. */
export const PLACES: Place[] = [
  { ags: "13071124", name: "Röbel/Müritz" },
  { ags: "01053020", name: "Büchen" },
  { ags: "13071107", name: "Neubrandenburg" },
  { ags: "12064472", name: "Strausberg" },
  { ags: "12068468", name: "Wittstock/Dosse" },
];
export const HOME = PLACES[0]!;

export const isAgs = (value: unknown): value is string => typeof value === "string" && /^\d{8}$/.test(value);

/** Null on another community's node: its places are unknown, so everything it has is shown. */
export function getPlace(): Place | null {
  if (getNodeUrl() !== DEFAULT_NODE_URL) return null;
  try {
    const stored = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<Place> | null;
    if (isAgs(stored?.ags)) return { ags: stored.ags, name: typeof stored.name === "string" && stored.name ? stored.name : `Gemeinde ${stored.ags}` };
  } catch {
    // Unreadable or blocked storage: start at home.
  }
  return HOME;
}

/** Reloads, like changing the node, so no data of the other place survives. */
export function setPlace(place: Place): void {
  localStorage.setItem(STORE, JSON.stringify(place));
  location.hash = "#/feed";
  location.reload();
}

/** Can people write for this place here? */
export const isServed = (place: Place | null): boolean => !place || PLACES.some((p) => p.ags === place.ags);

/** The tags a new post needs to belong to this place. Home needs none. */
export const placeTags = (place: Place | null): string[][] =>
  !place || place.ags === HOME.ags ? [] : [["L", NAMESPACE], ["l", place.ags, NAMESPACE]];

/** The place an entry belongs to. More than one label counts as none (OSP-18). */
export function placeOf(tags: string[][]): string {
  const labels = tags.filter((t) => t[0] === "l" && t[2] === NAMESPACE && t[1]);
  return labels.length === 1 ? labels[0]![1]! : HOME.ags;
}

/** Profiles, reactions, deletions, replies and permissions follow what they refer to, not a place. */
const PLACELESS = new Set([0, 5, 6, 7, 16, 32120]);
export function inPlace(event: Pick<RecordEvent, "kind" | "tags">, place: Place | null): boolean {
  if (!place || PLACELESS.has(event.kind)) return true;
  if (event.kind === 1 && event.tags.some((t) => t[0] === "e")) return true;
  return placeOf(event.tags) === place.ags;
}
