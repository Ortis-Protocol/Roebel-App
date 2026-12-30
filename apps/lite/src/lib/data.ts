import {
  dSuffix,
  getThread,
  listArticles,
  listDeals,
  listEvents,
  listListings,
  listMovies,
  listNews,
  listNotices,
  listOrgs,
  listPosts,
  listProposals,
  tagValue,
  tagValues,
  type ArticleRow,
  type EventRow,
  type MenuData,
  type MovieRow,
  type OrgRow,
  type RecordEvent,
} from "@ortis-protocol/record-client";
import { getPlace, placeOf } from "./place";
import { client, fetchAll, fromEvents } from "./record";
import { load } from "./useData";

/** Every loader goes through `load`, so pages that need the same dataset share one download. */

export const feed = () => load("feed", () => listPosts(client, { limit: 200 }));
export const thread = (eventId: string) => load(`thread:${eventId}`, () => getThread(client, eventId));

export type Calendar = { events: EventRow[]; movies: MovieRow[] };
export const calendar = () =>
  load("calendar", async (): Promise<Calendar> => {
    const source = fromEvents(await fetchAll({ kinds: [31923] }));
    const [events, movies] = await Promise.all([listEvents(source), listMovies(source)]);
    return { events, movies };
  });

export type Person = { name: string | null; picture: string | null; bot: boolean };
export type Profiles = { orgs: OrgRow[]; orgByPubkey: Map<string, OrgRow>; people: Map<string, Person> };
export const profiles = () =>
  load("profiles", async (): Promise<Profiles> => {
    const raw = await fetchAll({ kinds: [0] });
    const place = getPlace();
    // Profiles are loaded for every place, because names are needed everywhere. The list of organisations is not.
    const here = place ? raw.filter((ev) => placeOf(ev.tags) === place.ags) : raw;
    const orgs = (await listOrgs(fromEvents(here))).sort((a, b) => a.name.localeCompare(b.name, "de"));
    const people = new Map<string, Person>();
    for (const ev of raw) {
      try {
        const c = JSON.parse(ev.content) as Record<string, unknown>;
        people.set(ev.pubkey, {
          name: typeof c.name === "string" ? c.name : null,
          picture: typeof c.picture === "string" ? c.picture : null,
          bot: c.bot === true,
        });
      } catch {
        // A profile with unreadable content is simply nameless.
      }
    }
    return { orgs, orgByPubkey: new Map(orgs.map((o) => [o.pubkey, o])), people };
  });

export type Articles = { news: ArticleRow[]; articles: ArticleRow[] };
export const articles = () =>
  load("articles", async (): Promise<Articles> => {
    const source = fromEvents(await fetchAll({ kinds: [30023] }));
    const [news, blog] = await Promise.all([listNews(source), listArticles(source)]);
    const newest = (a: ArticleRow, b: ArticleRow) => (b.published_at ?? "").localeCompare(a.published_at ?? "");
    return { news: news.sort(newest), articles: blog.sort(newest) };
  });

export const listings = () => load("listings", async () => listListings(fromEvents(await fetchAll({ kinds: [30018] }))));
export const deals = () => load("deals", () => listDeals(client, { limit: 200 }));
export const proposals = () => load("proposals", () => listProposals(client, { limit: 200 }));
export const notices = () => load("notices", () => listNotices(client));

export const menus = () =>
  load("menus", async (): Promise<MenuData[]> => {
    const raw = await client.events({ kinds: [32101], limit: 200 });
    const out: MenuData[] = [];
    for (const ev of raw) {
      const restaurantId = dSuffix(ev, "restaurant");
      if (!restaurantId) continue;
      let categories: MenuData["categories"] = [];
      try {
        const parsed = JSON.parse(ev.content) as { categories?: MenuData["categories"] };
        if (Array.isArray(parsed.categories)) categories = parsed.categories.filter((c) => Array.isArray(c.items) && c.items.length > 0);
      } catch {
        continue;
      }
      // A card without a single dish is not worth a row.
      if (categories.length === 0) continue;
      out.push({
        restaurantId,
        name: tagValue(ev, "title") ?? "Restaurant",
        slug: tagValue(ev, "slug"),
        location: tagValue(ev, "location"),
        image: tagValue(ev, "image"),
        categories,
        pubkey: ev.pubkey,
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, "de"));
  });

export type Topic = {
  id: string;
  title: string;
  content: string;
  tags: string[];
  author: string;
  created_at: number;
  source: string | null;
  link: string | null;
  rank: number | null;
  score: string | null;
};
export const topics = () =>
  load("topics", async (): Promise<Topic[]> => {
    const raw = await client.events({ kinds: [11], limit: 200 });
    return raw
      .map((ev: RecordEvent): Topic => {
        const rank = Number(tagValue(ev, "rank"));
        return {
          id: ev.id,
          title: tagValue(ev, "title") ?? "Thema",
          content: ev.content,
          tags: tagValues(ev, "t"),
          author: ev.pubkey,
          created_at: ev.created_at,
          source: tagValue(ev, "source"),
          link: tagValue(ev, "r"),
          rank: Number.isFinite(rank) && rank > 0 ? rank : null,
          score: tagValue(ev, "score"),
        };
      })
      .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || b.created_at - a.created_at);
  });

export const search = (q: string) => load(`search:${q}`, () => client.events({ q, limit: 60 }));
export const manifest = () => load("manifest", () => client.manifest());
