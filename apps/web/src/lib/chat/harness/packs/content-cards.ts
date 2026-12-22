// Pack 'roebel' (risk 'read') — show_cards: shows events, news, deals, listings and orgs from the
// app as a slider of the app's own cards. The model passes the `url` values the read tools returned;
// the part carries only ids of records that exist and are public. Only offered to clients that list
// 'cards' in the send body's partTypes.
import { z } from "zod";
import type { ChatPart, ContentCardKind } from "../../types";
import type { Db } from "../../../roebel-data/tenant";
import { ROEBEL_AGS } from "../tenants";
import type { HarnessTool, ToolRegistry } from "../types";

const MAX_CARDS = 10;

/** App path segment → card kind and the column its last url segment refers to. */
const ROUTES: Record<string, { kind: ContentCardKind; key: "id" | "slug" }> = {
  events: { kind: "events", key: "id" },
  news: { kind: "news", key: "slug" },
  angebote: { kind: "deals", key: "id" },
  marktplatz: { kind: "listings", key: "id" },
  orgs: { kind: "orgs", key: "slug" },
};
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export interface CardRef { kind: ContentCardKind; ref: string }

/** "https://www.roebel.app/app/events/<id>" → { kind: 'events', ref: '<id>' }; null when there is no card for it. */
export function cardRefOf(url: string): CardRef | null {
  const m = /\/app\/([a-z]+)\/([^/?#\s]+)/.exec(url);
  const route = m ? ROUTES[m[1]] : undefined;
  if (!m || !route) return null;
  let ref: string;
  try {
    ref = decodeURIComponent(m[2]);
  } catch {
    return null;
  }
  if (route.key === "id" && !UUID.test(ref)) return null;
  return { kind: route.kind, ref };
}

/** Refs per kind, kinds and refs in order of first mention, no duplicates. */
export function groupRefs(urls: string[]): Map<ContentCardKind, string[]> {
  const groups = new Map<ContentCardKind, string[]>();
  for (const url of urls) {
    const r = cardRefOf(url);
    if (!r) continue;
    const refs = groups.get(r.kind) ?? [];
    if (!refs.includes(r.ref)) refs.push(r.ref);
    groups.set(r.kind, refs);
  }
  return groups;
}

async function db(): Promise<Db> {
  const { createAdminClient } = await import("../../../supabase/admin");
  return createAdminClient();
}

/** DB seam (tests replace it): the public records behind the refs as ref → id. */
export const contentCardDeps = {
  async resolve(kind: ContentCardKind, refs: string[]): Promise<Map<string, string>> {
    const d = await db();
    const query = () => {
      switch (kind) {
        case "events": return d.from("events").select("id").eq("status", "approved").eq("place_ags", ROEBEL_AGS).in("id", refs);
        case "news": return d.from("news_articles").select("id, slug").eq("status", "published").in("slug", refs);
        case "deals": return d.from("business_deals").select("id").eq("is_active", true).in("id", refs);
        case "listings": return d.from("marketplace_listings").select("id").eq("status", "active").in("id", refs);
        case "orgs":
          return d.from("accounts").select("id, slug").eq("account_type", "organisation")
            .or("extern_status.is.null,extern_status.eq.approved").in("slug", refs);
      }
    };
    const { data, error } = await query();
    if (error) throw new Error(error.message);
    return new Map(((data ?? []) as { id: string; slug?: string }[]).map((r) => [r.slug ?? r.id, r.id]));
  },
};

const cardsInput = z.object({
  urls: z.array(z.string().max(400)).min(1).max(MAX_CARDS)
    .describe("url-Werte der Einträge aus den Werkzeug-Ergebnissen, unverändert und in der Reihenfolge, in der sie gezeigt werden sollen"),
});
type CardsInput = z.infer<typeof cardsInput>;

export const showCards: HarnessTool<CardsInput> = {
  name: "show_cards",
  pack: "roebel",
  risk: "read",
  description:
    "Zeigt Veranstaltungen, Nachrichten, Angebote, Marktplatz-Anzeigen oder Organisationen aus der Röbel-App als Karten mit Bild zum Wischen und Antippen. " +
    "Nutze das IMMER, wenn deine Antwort solche Einträge nennt, auch bei nur einem, statt sie als Textliste aufzuzählen. " +
    "Hol die Einträge zuerst mit list_events, search_roebel usw. und übergib nur die, die zur Frage passen. " +
    "Schreib deine ein, zwei Sätze VOR diesem Aufruf im selben Schritt: danach ist die Antwort fertig, ohne weiteren Text.",
  inputSchema: cardsInput,
  summarize: () => "Passende Karten zeigen",
  available: (ctx) => ctx.tenant.id === "roebel" && Boolean(ctx.turn?.partTypes?.includes("cards")),
  execute: async ({ urls }, ctx) => {
    let shown = 0;
    for (const [kind, refs] of groupRefs(urls)) {
      const found = await contentCardDeps.resolve(kind, refs);
      const ids = refs.map((r) => found.get(r)).filter((id): id is string => Boolean(id));
      if (!ids.length) continue;
      const part: ChatPart = { type: "cards", kind, ids };
      ctx.emitPart(part);
      shown += ids.length;
    }
    if (!shown) return { error: "Für diese Einträge gibt es keine Karten. Nenn sie kurz im Text, mit Link." };
    return {
      angezeigt: shown,
      ...(shown < urls.length ? { ohne_karte: urls.length - shown } : {}),
      hinweis:
        "Der Mensch sieht Titel, Datum, Ort und Bild auf den Karten. Schreib höchstens zwei kurze Sätze dazu und wiederhole die Angaben nicht.",
    };
  },
};

export function register(registry: ToolRegistry): void {
  registry.registerTool(showCards);
}
