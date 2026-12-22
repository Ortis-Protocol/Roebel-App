// Ortis shop, slice 1 (2026-12-21): "Hier ist meine Website/mein Shop – stell das in
// meinen Heimatort." The agent reads the business's own source (read_business_source),
// shows ONE review card with every listing (create_shop_listings), and afterwards answers
// questions about orders (list_shop_orders) and marks them shipped (mark_order_shipped).
//
// Rules: listings belong to an organisation the person owns/administers; pictures are
// copied only from a domain the organisation has VERIFIED (code to the Impressum e-mail,
// verify_business_website → confirm_business_website) or from the chat; buying is online via /kaufen/<id> (Stripe Connect direct charge, platform
// fee 2 % + 0,10 €) once the org can take payments and app_settings.shop_checkout_enabled
// lets the seller in. Wallet addresses never appear in previews or outputs.
import { z } from "zod";
import { ToolInputError } from "../errors";
import type { HarnessContext, HarnessTool, ToolRegistry } from "../types";
import {
  actionsDeps, allowedImageHost, assertNoAddress, checkLimit, clip, contentPlace, durableImageUrl,
  formatEuro, listingFields, managedOrgs, pickManagedOrg, PRODUCT_CATEGORIES, SERVICE_CATEGORIES, TOOL_DAILY_LIMITS,
} from "./actions";
import { FetchUrlError, guardedFetch, guardedFetchRaw } from "./web";
import {
  businessFromJsonLd, detectPlatform, fromShopifyProducts, fromWooProducts, chooseImpressumEmail, impressumEmails, impressumLink, jsonLdBlocks,
  mailtoAddresses, productFromOpenGraph, productsFromJsonLd, type ImportedProduct,
} from "../../../shop/extract";
import {
  CODE_TTL_MINUTES, MAX_ATTEMPTS, codeHash, codeMatches, isBusinessSite, maskEmail, newCode, ownerKey, verifiedDomains,
} from "../../../shop/verify";

TOOL_DAILY_LIMITS.create_shop_listings = 3;
TOOL_DAILY_LIMITS.mark_order_shipped = 30;
TOOL_DAILY_LIMITS.verify_business_website = 3;

const MAX_ITEMS = 20;
const MAX_IMAGE_BYTES = 8_000_000;
const CATEGORIES = [...new Set<string>([...PRODUCT_CATEGORIES, ...SERVICE_CATEGORIES])];

async function adminDb() {
  const { createAdminClient } = await import("../../../supabase/admin");
  return createAdminClient();
}

/** DB/Stripe seam (tests replace these). */
export const shopDeps = {
  async org(orgId: string): Promise<{ id: string; name: string; website_url: string | null; contact_email: string | null } | null> {
    const res = await (await adminDb()).from("accounts").select("id, name, website_url, contact_email").eq("id", orgId).maybeSingle();
    if (res.error) throw new Error(`[shop] accounts: ${res.error.message}`);
    return res.data as never;
  },
  async paymentsReady(orgId: string): Promise<boolean> {
    const { connectedAccountRow } = await import("../../../tickets/connect-status");
    return Boolean((await connectedAccountRow(await adminDb(), orgId))?.charges_enabled);
  },
  /** Base domains this organisation has proven to own (org_domain_verifications). */
  async verifiedDomains(orgId: string): Promise<string[]> {
    return verifiedDomains(await adminDb(), orgId);
  },
  async sellingAllowed(wallet: string): Promise<boolean> {
    const { assertTicketsEnabled } = await import("../../../tickets/flags");
    return assertTicketsEnabled(await adminDb(), "shop_checkout_enabled", wallet);
  },
};

export function buyUrl(listingId: string): string {
  return `${(process.env.NEXT_PUBLIC_WEB_BASE_URL ?? "https://www.roebel.app").replace(/\/$/, "")}/kaufen/${listingId}`;
}

// ---- ownership of a source -------------------------------------------------------------

export function hostOf(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function isOwnedUrl(url: string, owned: string[], sourceHosts: string[] = []): boolean {
  const h = hostOf(url);
  if (!h) return false;
  if (owned.includes(ownerKey(h))) return true;
  // Images of a verified source shop may sit on its platform CDN.
  return /(^|\.)cdn\.shopify\.com$/.test(h) && sourceHosts.some((s) => owned.includes(ownerKey(s)));
}

// ---- read_business_source ---------------------------------------------------------------

const readInput = z.object({
  url: z.string().min(8).max(2000).describe("https-Adresse der eigenen Website, des Shops (Shopify, WooCommerce) oder einer Produktseite"),
});

async function fetchJson(url: string): Promise<unknown | null> {
  try {
    // Shop APIs (Shopify) answer an HTML-first Accept header with 403: ask for JSON only.
    const r = await guardedFetchRaw(url, { maxBytes: 3_000_000, accept: "application/json" });
    if (r.status >= 400 || r.capped || !/json/i.test(r.contentType)) return null;
    return JSON.parse(new TextDecoder("utf-8").decode(r.body));
  } catch {
    return null;
  }
}

function shapeProduct(p: ImportedProduct, i: number) {
  return {
    nr: i + 1,
    titel: p.title,
    beschreibung: p.description || undefined,
    preisEuro: p.priceEuro ?? undefined,
    waehrung: p.currency && p.currency !== "EUR" ? p.currency : undefined,
    varianten: p.variants.length ? p.variants.map((v) => ({ name: v.name, preisEuro: v.priceEuro ?? undefined })) : undefined,
    bilder: p.images.length ? p.images : undefined,
    url: p.url ?? undefined,
  };
}

export const readBusinessSource: HarnessTool<z.infer<typeof readInput>> = {
  name: "read_business_source",
  pack: "web",
  risk: "read",
  description:
    "Liest die EIGENE Website oder den eigenen Online-Shop eines Geschäfts (Shopify, WooCommerce, normale Website) und gibt " +
    "Geschäftsdaten (Name, Adresse, Telefon, Öffnungszeiten) und die gefundenen Produkte/Leistungen mit Preisen, Varianten und Bildern zurück. " +
    "Nutze das, wenn jemand sein Geschäft, seinen Shop oder seine Produkte in der App eintragen möchte. Danach create_shop_listings.",
  inputSchema: readInput,
  summarize: ({ url }) => `Shop lesen: ${hostOf(url) ?? "Website"}`,
  execute: async ({ url }, ctx) => {
    let page;
    try {
      page = await guardedFetch(url);
    } catch (e) {
      return { error: e instanceof FetchUrlError ? e.message : "Seite nicht abrufbar." };
    }
    if (page.status >= 400) return { error: `Seite nicht abrufbar (HTTP ${page.status}).` };
    const origin = new URL(page.url).origin;
    const html = page.body;
    const platform = detectPlatform(page.url, html);

    if (platform === "calendly") {
      return {
        plattform: "Calendly",
        hinweis: "Calendly-Termine werden über die Buchungs-Einstellungen der Organisation verbunden (Calendly verbinden). " +
          "Lies sie nicht als Produkte ein; erkläre dem Menschen kurz, wo das geht.",
      };
    }

    let products: ImportedProduct[] = [];
    if (platform === "shopify") products = fromShopifyProducts(await fetchJson(`${origin}/products.json?limit=50`), origin);
    if (platform === "woocommerce") products = fromWooProducts(await fetchJson(`${origin}/wp-json/wc/store/v1/products?per_page=50`), origin);
    const blocks = jsonLdBlocks(html);
    if (!products.length) products = productsFromJsonLd(blocks, page.url);
    if (!products.length) {
      const og = productFromOpenGraph(html, page.url);
      if (og) products = [og];
    }
    const business = businessFromJsonLd(blocks, page.url);

    // Whether the source belongs to an org the person manages (pictures may only be copied then).
    const orgs = managedOrgs(ctx);
    const owned = (await Promise.all(orgs.map(async (o) => {
      const domains = await shopDeps.verifiedDomains(o.id).catch(() => [] as string[]);
      return isOwnedUrl(page.url, domains) ? o.name : null;
    }))).filter((n): n is string => !!n);

    return {
      plattform: platform === "website" ? "Website" : platform === "shopify" ? "Shopify" : "WooCommerce",
      quelle: page.url,
      geschaeft: business ?? undefined,
      impressum: impressumLink(html, page.url) ?? undefined,
      kontaktEmails: mailtoAddresses(html),
      produkte: products.map(shapeProduct),
      gehoertZu: owned.length ? owned : undefined,
      hinweis: [
        products.length
          ? `${products.length} Angebote gefunden. Schreibe die Beschreibungen in eigenen Worten (kurz, sachlich, deutsch) und frag nach, was fehlt (Versand, Lieferzeit, Bestand), bevor du create_shop_listings aufrufst.`
          : "Keine Produkte mit Preis gefunden. Frag den Menschen nach seinen Angeboten oder nach einer Produktseite.",
        owned.length
          ? ""
          : orgs.length
            ? "Diese Website ist für keine Organisation des Menschen bestätigt. Texte darfst du in eigenen Worten übernehmen, Bilder erst nach der Bestätigung: " +
              "biete an, die Website zu bestätigen (verify_business_website schickt einen Code an die E-Mail-Adresse aus dem Impressum). Alternativ eigene Fotos im Chat."
            : "Der Mensch verwaltet keine Organisation. Für einen Shop braucht es zuerst eine Organisation (Geschäft): in der App unter Chat → „Durchstarten“ gründen (dauert ein paar Minuten), danach geht es hier weiter.",
      ].filter(Boolean).join(" "),
    };
  },
};

// ---- create_shop_listings ----------------------------------------------------------------

const variantInput = z.object({
  name: z.string().min(1).max(60).describe("z. B. „20 cm“ oder „Größe M“"),
  priceEuro: z.number().positive().max(100_000),
  stock: z.number().int().min(0).max(100_000).optional().describe("Bestand dieser Variante; weglassen = unbegrenzt/auf Bestellung"),
});

const itemInput = z.object({
  title: z.string().min(2).max(120),
  description: z.string().min(1).max(3000).describe("In eigenen Worten, sachlich"),
  category: z.string().describe(`Kategorie: ${CATEGORIES.join(", ")}`),
  priceEuro: z.number().min(0).max(100_000).optional().describe("Preis in Euro (bei Varianten weglassen)"),
  variants: z.array(variantInput).max(12).optional(),
  stock: z.number().int().min(0).max(100_000).optional().describe("Bestand; weglassen = unbegrenzt/auf Bestellung"),
  images: z.array(z.string().url().max(1000)).max(4).optional()
    .describe("Bilder: von der eigenen Website/dem eigenen Shop der Organisation oder Fotos aus diesem Chat"),
  sourceUrl: z.string().url().max(1000).optional().describe("Seite, von der das Angebot stammt"),
});

const createInput = z.object({
  org: z.string().max(120).optional().describe("Organisation (nur nötig, wenn der Mensch mehrere verwaltet)"),
  items: z.array(itemInput).min(1).max(MAX_ITEMS),
  sell: z.boolean().optional().describe("true = online kaufbar (Kartenzahlung). Standard true."),
  delivery: z.enum(["shipping", "pickup", "both"]).optional().describe("Versand, Abholung oder beides. Standard Abholung."),
  shippingEuro: z.number().min(0).max(1000).optional().describe("Versandkosten pro Bestellung in Euro"),
  deliveryTime: z.string().max(80).optional().describe("z. B. „3–5 Werktage“ oder „3–4 Wochen (Anfertigung)“"),
});
type CreateInput = z.infer<typeof createInput>;

interface PreparedItem {
  title: string;
  description: string;
  category: string;
  listing_type: "product" | "service";
  price: number;
  price_type: "fixed" | "negotiable" | "free";
  variants: { name: string; price_cents: number; stock: number | null }[];
  stock: number | null;
  images: string[];
  sourceUrl: string | null;
}

interface Prepared {
  org: { id: string; name: string };
  items: PreparedItem[];
  sell: boolean;
  sellingAllowed: boolean;
  paymentsReady: boolean;
  delivery: "shipping" | "pickup" | "both";
  shippingCents: number | null;
  deliveryTime: string | null;
}

async function prepare(input: CreateInput, ctx: HarnessContext): Promise<Prepared> {
  const pick = pickManagedOrg(managedOrgs(ctx), input.org);
  const check = await actionsDeps.orgForManager(ctx.wallet, pick.id);
  if (!check) throw new ToolInputError("Keine Berechtigung für diese Organisation.");
  const org = await shopDeps.org(pick.id);
  if (!org) throw new ToolInputError("Organisation nicht gefunden.");
  const owned = await shopDeps.verifiedDomains(org.id);
  const sell = input.sell !== false;
  const delivery = input.delivery ?? "pickup";
  if (delivery !== "pickup" && input.shippingEuro === undefined) {
    throw new ToolInputError("Bitte frag nach den Versandkosten (shippingEuro, 0 = versandkostenfrei).");
  }

  const items = input.items.map((it): PreparedItem => {
    assertNoAddress(it.title, it.description);
    const variants = (it.variants ?? []).map((v) => ({ name: v.name.trim(), price_cents: Math.round(v.priceEuro * 100), stock: v.stock ?? null }));
    if (new Set(variants.map((v) => v.name.toLowerCase())).size !== variants.length) {
      throw new ToolInputError(`„${clip(it.title, 40)}“: Variantennamen müssen verschieden sein.`);
    }
    const price = variants.length ? Math.min(...variants.map((v) => v.price_cents)) / 100 : it.priceEuro;
    if (sell && !(price && price > 0)) throw new ToolInputError(`„${clip(it.title, 40)}“ braucht einen Preis, um online verkauft zu werden.`);
    const f = listingFields({ price, category: it.category });
    const sourceHosts = [it.sourceUrl].map(hostOf).filter((h): h is string => !!h);
    for (const img of it.images ?? []) {
      if (!allowedImageHost(img) && !isOwnedUrl(img, owned, sourceHosts)) {
        throw new ToolInputError(
          `Das Bild von ${hostOf(img) ?? "dieser Seite"} darf erst übernommen werden, wenn ${org.name} die Website bestätigt hat ` +
          `(verify_business_website). Sonst eigene Fotos hier im Chat schicken.`,
        );
      }
    }
    return {
      title: it.title.trim(), description: it.description.trim(), category: f.category, listing_type: f.listing_type,
      price: f.price, price_type: f.price_type, variants, stock: variants.length ? null : it.stock ?? null,
      images: it.images ?? [], sourceUrl: it.sourceUrl ?? null,
    };
  });

  const [sellingAllowed, paymentsReady] = sell
    ? await Promise.all([shopDeps.sellingAllowed(ctx.wallet), shopDeps.paymentsReady(org.id)])
    : [false, false];
  return {
    org: { id: org.id, name: org.name }, items, sell, sellingAllowed, paymentsReady, delivery,
    shippingCents: input.shippingEuro === undefined ? null : Math.round(input.shippingEuro * 100),
    deliveryTime: input.deliveryTime?.trim() || null,
  };
}

function itemLine(it: PreparedItem, i: number): string {
  const price = it.variants.length
    ? it.variants.map((v) => `${v.name} ${formatEuro(v.price_cents / 100)}`).join(" · ")
    : it.price_type === "fixed" ? formatEuro(it.price) : it.price_type === "free" ? "Zu verschenken" : "Preis auf Anfrage";
  const stock = it.stock !== null ? ` · ${it.stock} Stück` : "";
  return `${i + 1}. ${it.title}: ${price}${stock}${it.images.length ? ` · ${it.images.length} Bild${it.images.length > 1 ? "er" : ""}` : ""}`;
}

export function saleLabel(p: Pick<Prepared, "sell" | "sellingAllowed" | "paymentsReady">): string {
  if (!p.sell) return "Nur Anzeige";
  if (!p.sellingAllowed) return "Nur Anzeige (Online-Kauf ist noch nicht freigeschaltet)";
  if (!p.paymentsReady) return "Kaufbar, sobald Zahlungen eingerichtet sind";
  return "Kartenzahlung, 2 % + 0,10 € je Verkauf plus Stripe-Kartengebühr, keine Monatsgebühr";
}

/** First picture for the card: ours directly, else the owner's own (already ownership-checked) picture. */
function previewImage(p: Prepared): string | undefined {
  return p.items.find((i) => i.images.length)?.images[0];
}

function deliveryLabel(p: Prepared): string {
  const ship = p.shippingCents === null ? "" : p.shippingCents === 0 ? " (versandkostenfrei)" : ` (${formatEuro(p.shippingCents / 100)})`;
  const base = p.delivery === "pickup" ? "Abholung" : p.delivery === "shipping" ? `Versand${ship}` : `Versand${ship} oder Abholung`;
  return p.deliveryTime ? `${base}, ${p.deliveryTime}` : base;
}

/** Copy one picture into our storage (chat photos via durableImageUrl, own-domain pictures via guarded download). */
async function storeImage(url: string, orgId: string, ctx: HarnessContext): Promise<string | null> {
  if (allowedImageHost(url)) return (await durableImageUrl(url, ctx)) ?? null;
  try {
    const r = await guardedFetchRaw(url, { maxBytes: MAX_IMAGE_BYTES, accept: "image/avif,image/webp,image/png,image/jpeg,*/*;q=0.5" });
    const type = r.contentType.split(";")[0].trim().toLowerCase();
    if (r.status >= 400 || r.capped || !/^image\/(jpeg|png|webp)$/.test(type)) return null;
    const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
    const path = `shop/${orgId}/${crypto.randomUUID()}.${ext}`;
    const storage = (await adminDb()).storage;
    const up = await storage.from("images").upload(path, r.body, { contentType: type, cacheControl: "31536000", upsert: false });
    if (up.error) throw new Error(up.error.message);
    return storage.from("images").getPublicUrl(path).data.publicUrl;
  } catch (e) {
    console.error("[shop] image copy failed", hostOf(url), e instanceof Error ? e.message : e);
    return null;
  }
}

export const createShopListings: HarnessTool<CreateInput> = {
  name: "create_shop_listings",
  pack: "actions",
  risk: "public",
  description:
    `Stellt bis zu ${MAX_ITEMS} Produkte oder Leistungen einer Organisation des Menschen auf einmal in den Marktplatz des Heimatorts, ` +
    "auf Wunsch online kaufbar (Kartenzahlung, Versand und/oder Abholung). Eine Freigabe-Karte zeigt alle Angebote. " +
    "Vorher: Daten mit read_business_source holen oder erfragen, Beschreibungen in eigenen Worten, Versand/Lieferzeit/Bestand klären.",
  inputSchema: createInput,
  available: (ctx) => managedOrgs(ctx).length > 0,
  summarize: ({ items }) => `${items.length} Angebot${items.length > 1 ? "e" : ""} im Marktplatz veröffentlichen`,
  preview: async (input, ctx) => {
    const p = await prepare(input, ctx);
    await checkLimit("create_shop_listings", ctx);
    const sources = [...new Set(p.items.map((i) => hostOf(i.sourceUrl)).filter(Boolean))];
    return {
      kind: "listing",
      fields: [
        { label: "Von", value: p.org.name },
        { label: "Angebote", value: String(p.items.length) },
        { label: "Online-Kauf", value: saleLabel(p) },
        ...(p.sell ? [{ label: "Lieferung", value: deliveryLabel(p) }] : []),
        ...(sources.length ? [{ label: "Quelle", value: sources.join(", ") }] : []),
      ],
      body: p.items.map(itemLine).join("\n"),
      ...(previewImage(p) ? { imageUrl: previewImage(p) } : {}),
    };
  },
  execute: async (input, ctx) => {
    const p = await prepare(input, ctx);
    await checkLimit("create_shop_listings", ctx);
    const saleEnabled = p.sell && p.sellingAllowed;
    const db = await adminDb();
    const created: { nr: number; titel: string; url: string; kaufen?: string; bilderFehlen?: number }[] = [];
    for (const [i, it] of p.items.entries()) {
      const stored = (await Promise.all(it.images.map((u) => storeImage(u, p.org.id, ctx)))).filter((u): u is string => !!u);
      const res = await db.from("marketplace_listings").insert({
        seller_wallet_address: ctx.wallet.toLowerCase(),
        account_id: p.org.id,
        title: it.title,
        description: it.description,
        price: it.price,
        price_type: it.price_type,
        category: it.category,
        listing_type: it.listing_type,
        condition: it.listing_type === "product" ? "new" : null,
        media_urls: stored,
        status: "active",
        place_ags: contentPlace(ctx),
        sale_enabled: saleEnabled,
        stock: it.stock,
        variants: it.variants,
        delivery: p.delivery,
        shipping_cents: p.shippingCents,
        delivery_time: p.deliveryTime,
        source_url: it.sourceUrl,
      }).select("id").single();
      if (res.error) throw new Error(`[shop] listing: ${res.error.message}`);
      const id = (res.data as { id: string }).id;
      created.push({
        nr: i + 1, titel: it.title, url: `${ctx.tenant.appOrigin}/app/marktplatz/${id}`,
        ...(saleEnabled ? { kaufen: buyUrl(id) } : {}),
        ...(stored.length < it.images.length ? { bilderFehlen: it.images.length - stored.length } : {}),
      });
    }
    const next = !p.sell ? "" : !p.sellingAllowed
      ? " Online-Kauf ist für dieses Konto noch nicht freigeschaltet; die Angebote stehen als Anzeige drin."
      : !p.paymentsReady
        ? " Damit gekauft werden kann, muss die Organisation noch Zahlungen einrichten (Organisation → Zahlungen, ca. 5 Minuten mit Stripe). Bis dahin zeigt die Kaufseite „bald kaufbar“."
        : " Die Kauf-Links kann der Mensch überall teilen; Käufer brauchen keine App.";
    return {
      ok: true, angebote: created,
      info: `${created.length} Angebote für ${p.org.name} veröffentlicht.${next} Ruf danach check_business_profile auf und biete an, was im Profil noch fehlt (z. B. Profil- und Titelbild).`,
    };
  },
};

// ---- list_shop_orders ----------------------------------------------------------------------

const ordersInput = z.object({
  org: z.string().max(120).optional().describe("Organisation (nur nötig, wenn der Mensch mehrere verwaltet)"),
  status: z.enum(["offen", "alle"]).optional().describe("offen = bezahlt, noch nicht verschickt/abgeholt (Standard)"),
});

function addressLine(a: unknown): string | undefined {
  if (!a || typeof a !== "object") return undefined;
  const x = a as Record<string, string | null | undefined>;
  return [x.line1, x.line2, [x.postal_code, x.city].filter(Boolean).join(" "), x.country && x.country !== "DE" ? x.country : null]
    .filter(Boolean).join(", ") || undefined;
}

export const listShopOrders: HarnessTool<z.infer<typeof ordersInput>> = {
  name: "list_shop_orders",
  pack: "actions",
  risk: "private",
  description: "Bestellungen aus dem Online-Verkauf einer Organisation des Menschen: was, wer, Lieferadresse, Betrag, Status.",
  inputSchema: ordersInput,
  available: (ctx) => managedOrgs(ctx).length > 0,
  summarize: () => "Bestellungen ansehen",
  execute: async ({ org, status }, ctx) => {
    const pick = pickManagedOrg(managedOrgs(ctx), org);
    if (!(await actionsDeps.orgForManager(ctx.wallet, pick.id))) throw new ToolInputError("Keine Berechtigung für diese Organisation.");
    let q = (await adminDb()).from("shop_orders")
      .select("id, title, variant, quantity, amount_cents, fee_cents, delivery, status, buyer_name, buyer_email, buyer_phone, shipping_address, paid_at, shipped_at")
      .eq("account_id", pick.id).order("created_at", { ascending: false }).limit(30);
    q = status === "alle" ? q.in("status", ["paid", "shipped", "refunded"]) : q.eq("status", "paid");
    const res = await q;
    if (res.error) throw new Error(`[shop] orders: ${res.error.message}`);
    const rows = (res.data ?? []) as Record<string, unknown>[];
    return {
      organisation: pick.name,
      bestellungen: rows.map((o, i) => ({
        nr: i + 1,
        bestellId: o.id,
        artikel: `${o.quantity}× ${o.title}${o.variant ? ` (${o.variant})` : ""}`,
        betrag: formatEuro(Number(o.amount_cents) / 100),
        gebuehrOrtis: formatEuro(Number(o.fee_cents) / 100),
        lieferung: o.delivery === "shipping" ? "Versand" : "Abholung",
        status: o.status === "paid" ? "bezahlt, offen" : o.status === "shipped" ? (o.delivery === "shipping" ? "verschickt" : "abgeholt") : "erstattet",
        kunde: o.buyer_name ?? undefined,
        email: o.buyer_email ?? undefined,
        telefon: o.buyer_phone ?? undefined,
        adresse: addressLine(o.shipping_address),
        bezahltAm: o.paid_at ?? undefined,
      })),
      hinweis: rows.length ? undefined : status === "alle" ? "Noch keine Bestellungen." : "Keine offenen Bestellungen.",
    };
  },
};

// ---- mark_order_shipped ---------------------------------------------------------------------

const shippedInput = z.object({
  orderId: z.string().uuid().describe("bestellId aus list_shop_orders"),
  trackingNumber: z.string().max(60).optional().describe("Sendungsnummer (optional)"),
  note: z.string().max(500).optional().describe("Kurze Nachricht an den Kunden (optional)"),
});
type ShippedInput = z.infer<typeof shippedInput>;

async function orderForManager(orderId: string, ctx: HarnessContext) {
  const res = await (await adminDb()).from("shop_orders")
    .select("id, account_id, title, variant, quantity, delivery, status, buyer_name, buyer_email").eq("id", orderId).maybeSingle();
  if (res.error) throw new Error(`[shop] order: ${res.error.message}`);
  const o = res.data as { id: string; account_id: string; title: string; variant: string | null; quantity: number; delivery: string; status: string; buyer_name: string | null; buyer_email: string | null } | null;
  if (!o || !managedOrgs(ctx).some((m) => m.id === o.account_id)) throw new ToolInputError("Bestellung nicht gefunden.");
  const org = await actionsDeps.orgForManager(ctx.wallet, o.account_id);
  if (!org) throw new ToolInputError("Keine Berechtigung für diese Organisation.");
  if (o.status !== "paid") throw new ToolInputError(o.status === "shipped" ? "Diese Bestellung ist schon erledigt." : "Diese Bestellung ist nicht offen.");
  return { o, org };
}

export const markOrderShipped: HarnessTool<ShippedInput> = {
  name: "mark_order_shipped",
  pack: "actions",
  risk: "external",
  description: "Markiert eine bezahlte Bestellung als verschickt bzw. abgeholt und schreibt dem Kunden eine kurze E-Mail (mit Sendungsnummer, falls angegeben).",
  inputSchema: shippedInput,
  available: (ctx) => managedOrgs(ctx).length > 0,
  summarize: () => "Bestellung als erledigt markieren",
  preview: async (input, ctx) => {
    const { o, org } = await orderForManager(input.orderId, ctx);
    await checkLimit("mark_order_shipped", ctx);
    return {
      kind: "email",
      fields: [
        { label: "Bestellung", value: `${o.quantity}× ${o.title}${o.variant ? ` (${o.variant})` : ""}` },
        { label: "An", value: o.buyer_email ? `${o.buyer_name ?? "Kunde"} (${o.buyer_email})` : "keine E-Mail hinterlegt" },
        ...(input.trackingNumber ? [{ label: "Sendungsnummer", value: input.trackingNumber }] : []),
      ],
      body: shippedText(o, org.name, input),
    };
  },
  execute: async (input, ctx) => {
    const { o, org } = await orderForManager(input.orderId, ctx);
    await checkLimit("mark_order_shipped", ctx);
    const db = await adminDb();
    const up = await db.from("shop_orders").update({ status: "shipped", shipped_at: new Date().toISOString() }).eq("id", o.id).eq("status", "paid");
    if (up.error) throw new Error(`[shop] shipped: ${up.error.message}`);
    let mailed = false;
    if (o.buyer_email) {
      const { resend, EMAIL_CONFIG } = await import("../../../resend");
      if (resend) {
        const { error } = await resend.emails.send({
          from: EMAIL_CONFIG.fromNewsletter, to: o.buyer_email,
          subject: o.delivery === "shipping" ? `Deine Bestellung bei ${org.name} ist unterwegs` : `Danke für deinen Einkauf bei ${org.name}`,
          text: shippedText(o, org.name, input),
          ...(org.contact_email ? { replyTo: org.contact_email } : {}),
        });
        mailed = !error;
        if (error) console.error("[shop] shipped mail", error.message);
      }
    }
    return { ok: true, info: `Bestellung als ${o.delivery === "shipping" ? "verschickt" : "abgeholt"} markiert.${mailed ? " Der Kunde hat eine E-Mail bekommen." : ""}` };
  },
};

function shippedText(o: { title: string; variant: string | null; quantity: number; delivery: string; buyer_name: string | null }, orgName: string, input: ShippedInput): string {
  const hello = o.buyer_name ? `Hallo ${o.buyer_name.split(" ")[0]},` : "Hallo,";
  const what = `${o.quantity}× ${o.title}${o.variant ? ` (${o.variant})` : ""}`;
  const main = o.delivery === "shipping"
    ? `deine Bestellung (${what}) ist verschickt.${input.trackingNumber ? `\nSendungsnummer: ${input.trackingNumber}` : ""}`
    : `danke, dass du deine Bestellung (${what}) abgeholt hast.`;
  return `${hello}\n\n${main}${input.note?.trim() ? `\n\n${input.note.trim()}` : ""}\n\nViele Grüße\n${orgName}`;
}


// ---- website ownership proof -----------------------------------------------------------------

const verifyInput = z.object({
  url: z.string().min(4).max(2000).describe("Adresse der eigenen Website (Startseite oder Impressum)"),
  org: z.string().max(120).optional().describe("Organisation (nur nötig, wenn der Mensch mehrere verwaltet)"),
});
type VerifyInput = z.infer<typeof verifyInput>;

interface VerifyPlan { org: { id: string; name: string }; key: string; email: string; impressumUrl: string }

/** Finds the Impressum and its e-mail address. The address comes from the page, never from the model. */
async function planVerification(input: VerifyInput, ctx: HarnessContext): Promise<VerifyPlan> {
  const pick = pickManagedOrg(managedOrgs(ctx), input.org);
  if (!(await actionsDeps.orgForManager(ctx.wallet, pick.id))) throw new ToolInputError("Keine Berechtigung für diese Organisation.");
  const raw = /^https?:\/\//i.test(input.url.trim()) ? input.url.trim() : `https://${input.url.trim()}`;
  const host = hostOf(raw);
  if (!host || !isBusinessSite(host)) {
    throw new ToolInputError("Das ist keine eigene Website (z. B. Instagram, Gmail oder eine Baukasten-Hauptadresse). Bitte die Adresse der eigenen Website nennen.");
  }
  const key = ownerKey(host);
  if ((await shopDeps.verifiedDomains(pick.id)).includes(key)) throw new ToolInputError(`${key} ist für ${pick.name} schon bestätigt.`);

  let impressumUrl: string | null = /impressum|imprint/i.test(raw) ? raw : null;
  try {
    if (!impressumUrl) {
      const home = await guardedFetch(raw);
      if (home.status >= 400) throw new ToolInputError(`Die Website ist nicht erreichbar (HTTP ${home.status}).`);
      impressumUrl = impressumLink(home.body, home.url) ?? new URL("/impressum", home.url).toString();
    }
    const ih = hostOf(impressumUrl);
    if (!ih || ownerKey(ih) !== key) throw new ToolInputError("Das Impressum liegt auf einer anderen Website. Bitte die Adresse des Impressums nennen.");
    const page = await guardedFetch(impressumUrl);
    if (page.status >= 400) throw new ToolInputError("Ich finde kein Impressum auf der Website. Bitte nenne mir die Adresse der Impressum-Seite.");
    const email = chooseImpressumEmail(impressumEmails(page.body), host);
    if (!email) throw new ToolInputError("Im Impressum steht keine E-Mail-Adresse, an die ich den Code schicken kann.");
    return { org: pick, key, email, impressumUrl: page.url };
  } catch (e) {
    if (e instanceof ToolInputError) throw e;
    throw new ToolInputError(e instanceof FetchUrlError ? e.message : "Die Website ist nicht erreichbar.");
  }
}

function verifyMailText(plan: VerifyPlan, code: string, ctx: HarnessContext): string {
  const app = ctx.tenant.id === "roebel" ? "der Röbel-App" : "Ortis";
  return [
    "Hallo,", "",
    `jemand möchte die Website ${plan.key} mit „${plan.org.name}“ in ${app} verbinden. Danach können Produkte und Fotos von dieser Website übernommen werden.`, "",
    `Bestätigungscode: ${code}`, "",
    `Der Code gilt ${CODE_TTL_MINUTES} Minuten. Bitte im Chat eingeben.`, "",
    "Warst du das nicht? Dann ignoriere diese E-Mail. Ohne den Code passiert nichts.", "",
    `Diese Adresse steht im Impressum von ${plan.key}, deshalb kommt der Code hierher.`,
  ].join("\n");
}

export const verifyBusinessWebsite: HarnessTool<VerifyInput> = {
  name: "verify_business_website",
  pack: "actions",
  risk: "external",
  description:
    "Bestätigt, dass eine Website zur Organisation des Menschen gehört: liest das Impressum und schickt einen 6-stelligen Code an die " +
    "E-Mail-Adresse, die DORT steht. Danach den Menschen nach dem Code fragen und confirm_business_website aufrufen. " +
    "Nötig, bevor Bilder von der Website in Angebote übernommen werden.",
  inputSchema: verifyInput,
  available: (ctx) => managedOrgs(ctx).length > 0 && Boolean(process.env.RESEND_API_KEY),
  summarize: ({ url }) => `Website bestätigen: ${hostOf(url) ?? url}`,
  preview: async (input, ctx) => {
    const plan = await planVerification(input, ctx);
    await checkLimit("verify_business_website", ctx);
    return {
      kind: "email",
      fields: [
        { label: "Organisation", value: plan.org.name },
        { label: "Website", value: plan.key },
        { label: "Code an", value: `${plan.email} (aus dem Impressum)` },
      ],
      body: verifyMailText(plan, "••••••", ctx),
    };
  },
  execute: async (input, ctx) => {
    const plan = await planVerification(input, ctx);
    await checkLimit("verify_business_website", ctx);
    const db = await adminDb();
    // At most 3 codes per organisation and day (on top of the per-person limit).
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const recent = await db.from("org_domain_verifications").select("id", { count: "exact", head: true })
      .eq("account_id", plan.org.id).gte("created_at", since);
    if ((recent.count ?? 0) >= 3) throw new ToolInputError("Heute wurden für diese Organisation schon 3 Codes verschickt. Bitte morgen erneut versuchen.");

    const id = crypto.randomUUID();
    const code = newCode();
    const ins = await db.from("org_domain_verifications").insert({
      id, account_id: plan.org.id, domain: plan.key, email: plan.email, code_hash: codeHash(id, code),
      expires_at: new Date(Date.now() + CODE_TTL_MINUTES * 60_000).toISOString(), created_by_wallet: ctx.wallet.toLowerCase(),
    });
    if (ins.error) throw new Error(`[shop] verification insert: ${ins.error.message}`);
    const { resend, EMAIL_CONFIG } = await import("../../../resend");
    if (!resend) throw new Error("E-Mail-Versand ist nicht eingerichtet.");
    const { error } = await resend.emails.send({
      from: EMAIL_CONFIG.fromNewsletter, to: plan.email,
      subject: `Bestätigungscode für ${plan.key}: ${code}`,
      text: verifyMailText(plan, code, ctx),
    });
    if (error) {
      await db.from("org_domain_verifications").delete().eq("id", id);
      throw new Error(`E-Mail konnte nicht gesendet werden: ${error.message}`);
    }
    return {
      ok: true,
      info: `Code an ${maskEmail(plan.email)} geschickt, gültig ${CODE_TTL_MINUTES} Minuten. ` +
        "Frag den Menschen nach dem 6-stelligen Code aus dieser E-Mail und ruf dann confirm_business_website auf.",
    };
  },
};

const confirmInput = z.object({
  code: z.string().regex(/^\d{6}$/).describe("Der 6-stellige Code aus der E-Mail"),
  org: z.string().max(120).optional().describe("Organisation (nur nötig, wenn der Mensch mehrere verwaltet)"),
});

export const confirmBusinessWebsite: HarnessTool<z.infer<typeof confirmInput>> = {
  name: "confirm_business_website",
  pack: "actions",
  risk: "private",
  description: "Prüft den 6-stelligen Code, den verify_business_website an die Impressum-Adresse geschickt hat. Danach gilt die Website als eigene.",
  inputSchema: confirmInput,
  available: (ctx) => managedOrgs(ctx).length > 0,
  summarize: () => "Code prüfen",
  execute: async ({ code, org }, ctx) => {
    const orgs = org?.trim() ? [pickManagedOrg(managedOrgs(ctx), org)] : managedOrgs(ctx);
    const db = await adminDb();
    const open = await db.from("org_domain_verifications")
      .select("id, account_id, domain, code_hash, attempts")
      .in("account_id", orgs.map((o) => o.id)).is("verified_at", null)
      .gt("expires_at", new Date().toISOString()).lt("attempts", MAX_ATTEMPTS)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (open.error) throw new Error(`[shop] verification: ${open.error.message}`);
    const row = open.data as { id: string; account_id: string; domain: string; code_hash: string | null; attempts: number } | null;
    if (!row) return { ok: false, info: "Kein offener Code (abgelaufen oder zu viele Versuche). Ich kann einen neuen schicken." };
    if (!(await actionsDeps.orgForManager(ctx.wallet, row.account_id))) throw new ToolInputError("Keine Berechtigung für diese Organisation.");

    // Count the try before comparing, so parallel guesses cannot exceed the limit.
    const bump = await db.from("org_domain_verifications").update({ attempts: row.attempts + 1 })
      .eq("id", row.id).eq("attempts", row.attempts).select("id");
    if (bump.error || !bump.data?.length) return { ok: false, info: "Bitte den Code noch einmal eingeben." };
    if (!codeMatches(row.id, code, row.code_hash)) {
      const left = MAX_ATTEMPTS - row.attempts - 1;
      return { ok: false, info: left > 0 ? `Der Code stimmt nicht. Noch ${left} Versuch${left > 1 ? "e" : ""}.` : "Der Code stimmt nicht. Keine Versuche mehr, ich kann einen neuen schicken." };
    }
    const done = await db.from("org_domain_verifications").update({ verified_at: new Date().toISOString(), code_hash: null }).eq("id", row.id);
    if (done.error) {
      // Already verified earlier (unique per org + domain): close this code, count as success.
      if (!/duplicate|unique/i.test(done.error.message)) throw new Error(`[shop] verify: ${done.error.message}`);
      await db.from("org_domain_verifications").update({ code_hash: null, expires_at: new Date().toISOString() }).eq("id", row.id);
    }
    const acc = await db.from("accounts").select("name, website_url").eq("id", row.account_id).maybeSingle();
    const a = acc.data as { name: string; website_url: string | null } | null;
    if (a && !a.website_url) await db.from("accounts").update({ website_url: `https://${row.domain}` }).eq("id", row.account_id);
    return { ok: true, info: `${row.domain} ist jetzt als Website von ${a?.name ?? "der Organisation"} bestätigt. Bilder und Angebote von dort können übernommen werden.` };
  },
};

// ---- business profile check + pictures ---------------------------------------------------------

const profileInput = z.object({
  org: z.string().max(120).optional().describe("Organisation (nur nötig, wenn der Mensch mehrere verwaltet)"),
});

export const IMAGE_GUIDE =
  "Fehlen Profilbild (Logo, 1:1, rund angezeigt) oder Titelbild (Banner, 16:9): biete zwei Wege an (ask_options): " +
  "„Eigenes Bild hochladen“ oder „Von mir erstellen lassen“. Beim Erstellen zuerst nach dem Look fragen (ask_options), z. B. " +
  "Logo: „Schlichtes Bildzeichen“, „Illustriert“, „Monogramm/Initialen“; Titelbild: „Produkt im Raum (Foto)“, „Produkt freigestellt, ruhiger Hintergrund“, „Illustration“. " +
  "Dann generate_image mit lookChosen=true, Logo style=illustration aspect=1:1 (ein klares Motiv aus dem Produkt, keine Schrift, wirkt auch klein), " +
  "Titelbild style=photo aspect=16:9 (Produkt in passender Umgebung, Platz links/rechts, keine Schrift). " +
  "Nutze als sourceImageUrl ein Produktfoto aus produktbilder, damit das Bild zum echten Produkt passt; erfinde keine Produktdetails. " +
  "Zeig das Ergebnis und biete Varianten an. Erst wenn der Mensch zufrieden ist: set_business_images.";

export const checkBusinessProfile: HarnessTool<z.infer<typeof profileInput>> = {
  name: "check_business_profile",
  pack: "actions",
  risk: "private",
  description:
    "Prüft, ob das Geschäftsprofil einer Organisation des Menschen vollständig ist (Profilbild, Titelbild, Beschreibung, Adresse, " +
    "Kontakt, bestätigte Website, Zahlungen, Angebote mit Fotos) und liefert Produktfotos als Vorlagen. " +
    "Nach dem Eintragen von Angeboten oder wenn der Mensch sein Geschäft einrichtet, aufrufen und Fehlendes Schritt für Schritt anbieten.",
  inputSchema: profileInput,
  available: (ctx) => managedOrgs(ctx).length > 0,
  summarize: () => "Geschäftsprofil prüfen",
  execute: async ({ org }, ctx) => {
    const pick = pickManagedOrg(managedOrgs(ctx), org);
    if (!(await actionsDeps.orgForManager(ctx.wallet, pick.id))) throw new ToolInputError("Keine Berechtigung für diese Organisation.");
    const db = await adminDb();
    const [acc, listings, domains, paymentsReady, sellingAllowed] = await Promise.all([
      db.from("accounts").select("name, description, address, contact_email, avatar_url, cover_url").eq("id", pick.id).maybeSingle(),
      db.from("marketplace_listings").select("title, media_urls, sale_enabled").eq("account_id", pick.id).eq("status", "active")
        .order("created_at", { ascending: false }).limit(50),
      shopDeps.verifiedDomains(pick.id).catch(() => [] as string[]),
      shopDeps.paymentsReady(pick.id).catch(() => false),
      shopDeps.sellingAllowed(ctx.wallet).catch(() => false),
    ]);
    if (acc.error) throw new Error(`[shop] profile: ${acc.error.message}`);
    const a = (acc.data ?? {}) as { name?: string; description?: string | null; address?: string | null; contact_email?: string | null; avatar_url?: string | null; cover_url?: string | null };
    const rows = (listings.data ?? []) as { title: string; media_urls: string[] | null; sale_enabled: boolean }[];
    const productImages = [...new Set(rows.flatMap((r) => r.media_urls ?? []).filter((u) => allowedImageHost(u)))].slice(0, 6);
    const missing: string[] = [];
    if (!a.avatar_url) missing.push("Profilbild (Logo)");
    if (!a.cover_url) missing.push("Titelbild (Banner)");
    if (!a.description || a.description.trim().length < 40) missing.push("Beschreibung (2–3 Sätze, was das Geschäft besonders macht)");
    if (!a.address) missing.push("Adresse (steht als Verkäufer auf der Kaufseite)");
    if (!a.contact_email) missing.push("Kontakt-E-Mail (für Bestellungen und Fragen von Käufern)");
    if (!rows.length) missing.push("Angebote");
    const withoutPhotos = rows.filter((r) => !(r.media_urls ?? []).length).map((r) => r.title);
    if (rows.some((r) => r.sale_enabled) && !paymentsReady) missing.push("Zahlungen einrichten (Organisation → Zahlungen), sonst kann niemand kaufen");

    return {
      organisation: a.name ?? pick.name,
      profilbild: a.avatar_url ?? null,
      titelbild: a.cover_url ?? null,
      beschreibung: a.description ?? null,
      adresseVorhanden: Boolean(a.address),
      kontaktEmailVorhanden: Boolean(a.contact_email),
      bestaetigteWebsites: domains,
      zahlungenBereit: paymentsReady,
      onlineKaufFreigeschaltet: sellingAllowed,
      angebote: rows.length,
      angeboteOhneFotos: withoutPhotos.length ? withoutPhotos.slice(0, 10) : undefined,
      produktbilder: productImages,
      fehlt: missing,
      hinweis: missing.length
        ? `Biete das Fehlende nacheinander an, das Wichtigste zuerst (Bilder, dann Texte). ${!a.avatar_url || !a.cover_url ? IMAGE_GUIDE : ""} ` +
          "Beschreibung, Adresse und Kontakt ändert der Mensch in der App unter Organisation → Bearbeiten; du kannst ihm einen Text für die Beschreibung vorschlagen."
        : "Das Profil ist vollständig.",
    };
  },
};

const imagesInput = z.object({
  org: z.string().max(120).optional().describe("Organisation (nur nötig, wenn der Mensch mehrere verwaltet)"),
  logoUrl: z.string().url().max(2000).optional().describe("Profilbild: ein in diesem Chat hochgeladenes oder erzeugtes Bild (quadratisch)"),
  bannerUrl: z.string().url().max(2000).optional().describe("Titelbild: ein in diesem Chat hochgeladenes oder erzeugtes Bild (16:9)"),
});
type ImagesInput = z.infer<typeof imagesInput>;

async function prepareImages(input: ImagesInput, ctx: HarnessContext) {
  if (!input.logoUrl && !input.bannerUrl) throw new ToolInputError("Bitte ein Profilbild oder ein Titelbild angeben.");
  for (const u of [input.logoUrl, input.bannerUrl]) {
    if (u && !allowedImageHost(u)) throw new ToolInputError("Bilder nur als Foto aus diesem Chat oder als hier erstelltes Bild.");
  }
  const pick = pickManagedOrg(managedOrgs(ctx), input.org);
  if (!(await actionsDeps.orgForManager(ctx.wallet, pick.id))) throw new ToolInputError("Keine Berechtigung für diese Organisation.");
  return pick;
}

export const setBusinessImages: HarnessTool<ImagesInput> = {
  name: "set_business_images",
  pack: "actions",
  risk: "public",
  description: "Setzt Profilbild (Logo) und/oder Titelbild (Banner) einer Organisation des Menschen, aus einem Foto in diesem Chat oder einem hier erstellten Bild.",
  inputSchema: imagesInput,
  available: (ctx) => managedOrgs(ctx).length > 0,
  summarize: ({ logoUrl, bannerUrl }) => logoUrl && bannerUrl ? "Profil- und Titelbild setzen" : logoUrl ? "Profilbild setzen" : "Titelbild setzen",
  preview: async (input, ctx) => {
    const org = await prepareImages(input, ctx);
    return {
      kind: "generic",
      fields: [
        { label: "Organisation", value: org.name },
        ...(input.logoUrl ? [{ label: "Profilbild", value: "neues Bild (oben)" }] : []),
        ...(input.bannerUrl ? [{ label: "Titelbild", value: input.logoUrl ? "neues Bild (wird mit gesetzt)" : "neues Bild (oben)" }] : []),
      ],
      imageUrl: input.logoUrl ?? input.bannerUrl,
    };
  },
  execute: async (input, ctx) => {
    const org = await prepareImages(input, ctx);
    const patch: Record<string, string> = {};
    if (input.logoUrl) patch.avatar_url = (await durableImageUrl(input.logoUrl, ctx))!;
    if (input.bannerUrl) patch.cover_url = (await durableImageUrl(input.bannerUrl, ctx))!;
    const res = await (await adminDb()).from("accounts").update(patch).eq("id", org.id);
    if (res.error) throw new Error(`[shop] org images: ${res.error.message}`);
    return { ok: true, info: `${input.logoUrl && input.bannerUrl ? "Profil- und Titelbild" : input.logoUrl ? "Profilbild" : "Titelbild"} von ${org.name} gesetzt.` };
  },
};

export const SHOP_TOOLS: HarnessTool[] = [
  readBusinessSource, createShopListings, listShopOrders, markOrderShipped, verifyBusinessWebsite, confirmBusinessWebsite,
  checkBusinessProfile, setBusinessImages,
] as HarnessTool[];

export function register(registry: ToolRegistry): void {
  for (const t of SHOP_TOOLS) registry.registerTool(t);
}
