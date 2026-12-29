/**
 * How a post written by a connected app maps to a feed post (OSP-18). Pure, no Deno APIs:
 * run the tests with `npx tsx --test rules.test.ts`.
 */

export interface IndexEvent {
  id: string;
  pubkey: string;
  kind: number;
  created_at: number;
  content: string;
  tags: string[][];
}

export interface ImportSettings {
  enabled: boolean;
  /** The node's home place: posts without a label belong here. */
  home: string;
  /** Every place the node serves, home included. */
  places: string[];
}

export interface AppPost {
  eventId: string;
  appKey: string;
  member: string;
  content: string;
  media: string[];
  category: string;
  placeAgs: string;
  createdAt: string;
}

export const MAX_CONTENT = 500; // posts_content_check
const MAX_MEDIA = 4;
const MAX_NAME = 40;
const PLACE_NAMESPACE = "de.ags";

const values = (e: IndexEvent, name: string) => e.tags.filter((t) => t[0] === name && t[1]).map((t) => t[1]);

/** The member an app wrote for, or null when this is not exactly one delegated author. */
export function memberOf(e: IndexEvent): string | null {
  const members = values(e, "onbehalf");
  return members.length === 1 && /^[0-9a-f]{64}$/.test(members[0]) ? members[0] : null;
}

/** OSP-18 section 2. Null = labelled with a place this node does not serve: show it nowhere. */
export function placeOf(e: IndexEvent, settings: ImportSettings): string | null {
  const labels = e.tags.filter((t) => t[0] === "l" && t[2] === PLACE_NAMESPACE && t[1]).map((t) => t[1]);
  if (labels.length !== 1) return settings.home;
  return settings.places.includes(labels[0]) ? labels[0] : null;
}

export function categoryOf(e: IndexEvent): string {
  const topics = values(e, "t").map((t) => t.toLowerCase());
  if (topics.includes("lost-and-found")) return "verloren_gefunden";
  if (topics.includes("help-wanted")) return "hilfe_gebraucht";
  return "generell";
}

/**
 * Pictures from the node's own media store only. Its URLs name the file's hash, so a picture
 * cannot be swapped after moderation, and no foreign server learns who reads the feed.
 */
export function mediaOf(e: IndexEvent, mediaBase: string): string[] {
  const urls = e.tags
    .filter((t) => t[0] === "imeta")
    .flatMap((t) => t.slice(1).filter((part) => part.startsWith("url ")).map((part) => part.slice(4).trim()));
  const own = urls.filter(
    (u) => u.startsWith(`${mediaBase}/`) && /^[0-9a-f]{64}(\.(jpe?g|png|webp|gif))?$/.test(u.slice(mediaBase.length + 1)),
  );
  return [...new Set(own)].slice(0, MAX_MEDIA);
}

function clip(text: string, max: number): string {
  const chars = [...text]; // code points, as Postgres char_length counts them
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}

/** The app's name from the grant's tags, made safe for one line of UI. Empty when it has none. */
export function appName(grant: IndexEvent | undefined): string {
  const name = grant ? (values(grant, "name")[0] ?? "") : "";
  // Control, zero-width and direction characters could disguise a name.
  return clip(name.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim(), MAX_NAME);
}

/** The feed post for an event, or null when it does not belong in a feed. */
export function toAppPost(e: IndexEvent, settings: ImportSettings, mediaBase: string): AppPost | null {
  if (e.kind !== 1) return null;
  const member = memberOf(e);
  if (!member) return null;
  if (values(e, "e").length > 0) return null; // a reply
  const placeAgs = placeOf(e, settings);
  if (!placeAgs) return null;

  const media = mediaOf(e, mediaBase);
  let content = e.content;
  for (const url of media) content = content.split(url).join("");
  content = clip(content.replaceAll("\u0000", "").trim(), MAX_CONTENT);
  if (!content && media.length === 0) return null;

  return {
    eventId: e.id,
    appKey: e.pubkey,
    member,
    content,
    media,
    category: categoryOf(e),
    placeAgs,
    createdAt: new Date(e.created_at * 1000).toISOString(),
  };
}

export function parseSettings(value: unknown): ImportSettings {
  const v = (typeof value === "string" ? safeJson(value) : value) as Partial<ImportSettings> | null;
  const isAgs = (p: unknown): p is string => typeof p === "string" && /^\d{8}$/.test(p);
  const home = isAgs(v?.home) ? v.home : "13071124";
  const places = Array.isArray(v?.places) ? v.places.filter(isAgs) : [];
  return { enabled: v?.enabled === true, home, places: [...new Set([home, ...places])] };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
