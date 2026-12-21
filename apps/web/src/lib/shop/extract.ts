// Pure extraction of a business's own offers from its website or shop (no I/O).
// Sources, best first: Shopify /products.json, WooCommerce Store API, schema.org
// JSON-LD (Product, Offer, LocalBusiness), OpenGraph product tags.
// The chat tool read_business_source does the fetching (guarded) and calls these.

export interface ImportedVariant {
  name: string;
  priceEuro: number | null;
}

export interface ImportedProduct {
  title: string;
  description: string;
  priceEuro: number | null;
  currency: string | null;
  images: string[];
  variants: ImportedVariant[];
  url: string | null;
}

export interface ImportedBusiness {
  name: string | null;
  description: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  openingHours: string[];
  logo: string | null;
}

export type ShopPlatform = "shopify" | "woocommerce" | "calendly" | "website";

const MAX_PRODUCTS = 30;
const MAX_IMAGES = 4;
const MAX_DESC = 700;

function clean(s: unknown, max = MAX_DESC): string {
  if (typeof s !== "string") return "";
  const t = s
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>|<\/p>|<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[^\d.,-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
    return Number.isFinite(n) && v.trim() !== "" ? n : null;
  }
  return null;
}

function absUrl(u: unknown, base: string): string | null {
  if (typeof u !== "string" || !u.trim()) return null;
  try {
    const r = new URL(u.trim().startsWith("//") ? `https:${u.trim()}` : u.trim(), base);
    return r.protocol === "https:" || r.protocol === "http:" ? r.toString() : null;
  } catch {
    return null;
  }
}

function uniq<T>(a: T[]): T[] {
  return [...new Set(a)];
}

// ---- platform detection ------------------------------------------------------------

export function detectPlatform(url: string, html: string): ShopPlatform {
  const host = (() => { try { return new URL(url).hostname; } catch { return ""; } })();
  if (/(^|\.)calendly\.com$/.test(host)) return "calendly";
  if (/cdn\.shopify\.com|Shopify\.theme|myshopify\.com/i.test(html) || /\.myshopify\.com$/.test(host)) return "shopify";
  if (/wp-content\/plugins\/woocommerce|woocommerce-/i.test(html)) return "woocommerce";
  return "website";
}

// ---- Shopify (public storefront JSON) ----------------------------------------------

interface ShopifyProduct {
  title?: string; body_html?: string; handle?: string;
  images?: { src?: string }[];
  variants?: { title?: string; price?: string; available?: boolean }[];
}

export function fromShopifyProducts(json: unknown, origin: string): ImportedProduct[] {
  const list = (json as { products?: ShopifyProduct[] } | null)?.products;
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_PRODUCTS).flatMap((p) => {
    const title = clean(p.title, 120);
    if (!title) return [];
    const variants = (p.variants ?? [])
      .filter((v) => v.title && v.title !== "Default Title")
      .map((v) => ({ name: clean(v.title, 60), priceEuro: num(v.price) }));
    const prices = (p.variants ?? []).map((v) => num(v.price)).filter((n): n is number => n !== null);
    return [{
      title,
      description: clean(p.body_html),
      priceEuro: prices.length ? Math.min(...prices) : null,
      currency: null,
      images: uniq((p.images ?? []).map((i) => absUrl(i.src, origin)).filter((u): u is string => !!u)).slice(0, MAX_IMAGES),
      variants,
      url: p.handle ? `${origin}/products/${p.handle}` : null,
    }];
  });
}

// ---- WooCommerce Store API ---------------------------------------------------------

interface WooProduct {
  name?: string; description?: string; short_description?: string; permalink?: string;
  prices?: { price?: string; currency_code?: string; currency_minor_unit?: number };
  images?: { src?: string }[];
}

export function fromWooProducts(json: unknown, origin: string): ImportedProduct[] {
  if (!Array.isArray(json)) return [];
  return (json as WooProduct[]).slice(0, MAX_PRODUCTS).flatMap((p) => {
    const title = clean(p.name, 120);
    if (!title) return [];
    const minor = p.prices?.currency_minor_unit ?? 2;
    const raw = num(p.prices?.price);
    return [{
      title,
      description: clean(p.short_description || p.description),
      priceEuro: raw === null ? null : raw / 10 ** minor,
      currency: p.prices?.currency_code ?? null,
      images: uniq((p.images ?? []).map((i) => absUrl(i.src, origin)).filter((u): u is string => !!u)).slice(0, MAX_IMAGES),
      variants: [],
      url: absUrl(p.permalink, origin),
    }];
  });
}

// ---- JSON-LD -------------------------------------------------------------------------

export function jsonLdBlocks(html: string): unknown[] {
  const out: unknown[] = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    try {
      out.push(JSON.parse(m[1].trim()));
    } catch {
      // broken JSON-LD is common; skip the block
    }
  }
  return out;
}

/** Every object in the JSON-LD trees (arrays, @graph, nested values). */
function walk(node: unknown, visit: (o: Record<string, unknown>) => void, depth = 0): void {
  if (depth > 8 || node === null || typeof node !== "object") return;
  if (Array.isArray(node)) { for (const n of node) walk(n, visit, depth + 1); return; }
  const o = node as Record<string, unknown>;
  visit(o);
  for (const v of Object.values(o)) if (v && typeof v === "object") walk(v, visit, depth + 1);
}

function types(o: Record<string, unknown>): string[] {
  const t = o["@type"];
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === "string");
}

function images(v: unknown, base: string): string[] {
  const arr = Array.isArray(v) ? v : [v];
  return uniq(arr.map((i) => absUrl(typeof i === "object" && i ? (i as { url?: unknown }).url : i, base)).filter((u): u is string => !!u))
    .slice(0, MAX_IMAGES);
}

function offerPrices(offers: unknown): { prices: number[]; currency: string | null; names: ImportedVariant[] } {
  const prices: number[] = [];
  const names: ImportedVariant[] = [];
  let currency: string | null = null;
  walk(offers, (o) => {
    const t = types(o);
    if (!t.some((x) => /Offer$/.test(x)) && !("price" in o) && !("lowPrice" in o)) return;
    const p = num(o.price ?? o.lowPrice);
    if (p !== null) prices.push(p);
    if (typeof o.priceCurrency === "string") currency = o.priceCurrency;
    if (typeof o.name === "string" && p !== null) names.push({ name: clean(o.name, 60), priceEuro: p });
  });
  return { prices, currency, names };
}

export function productsFromJsonLd(blocks: unknown[], base: string): ImportedProduct[] {
  const out: ImportedProduct[] = [];
  const seen = new Set<string>();
  for (const b of blocks) {
    walk(b, (o) => {
      const t = types(o);
      if (!t.includes("Product") && !t.includes("Service") && !t.includes("ProductGroup")) return;
      const title = clean(o.name, 120);
      if (!title || seen.has(title.toLowerCase()) || out.length >= MAX_PRODUCTS) return;
      seen.add(title.toLowerCase());
      const { prices, currency, names } = offerPrices(o.offers ?? o.hasVariant);
      out.push({
        title,
        description: clean(o.description),
        priceEuro: prices.length ? Math.min(...prices) : null,
        currency,
        images: images(o.image, base),
        variants: names.length > 1 ? names.slice(0, 12) : [],
        url: absUrl(o.url, base),
      });
    });
  }
  return out;
}

const BUSINESS_TYPES = /LocalBusiness|Organization|Store|Restaurant|Shop|Service$|ProfessionalService|HealthAndBeautyBusiness|LodgingBusiness|FoodEstablishment/;

export function businessFromJsonLd(blocks: unknown[], base: string): ImportedBusiness | null {
  let found: ImportedBusiness | null = null;
  for (const b of blocks) {
    walk(b, (o) => {
      if (found || !types(o).some((t) => BUSINESS_TYPES.test(t)) || types(o).includes("WebSite")) return;
      const a = o.address as Record<string, unknown> | string | undefined;
      const address = typeof a === "string" ? a
        : a ? [a.streetAddress, [a.postalCode, a.addressLocality].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "";
      const hours = o.openingHours ?? o.openingHoursSpecification;
      const hourList = (Array.isArray(hours) ? hours : hours ? [hours] : []).map((h) => {
        if (typeof h === "string") return h;
        const s = h as Record<string, unknown>;
        const days = (Array.isArray(s.dayOfWeek) ? s.dayOfWeek : [s.dayOfWeek]).map((d) => String(d ?? "").replace(/^.*\//, "")).join(", ");
        return `${days} ${s.opens ?? ""}–${s.closes ?? ""}`.trim();
      }).filter(Boolean).slice(0, 14);
      found = {
        name: clean(o.name, 120) || null,
        description: clean(o.description) || null,
        phone: typeof o.telephone === "string" ? o.telephone.trim() : null,
        email: typeof o.email === "string" ? o.email.replace(/^mailto:/, "").trim() : null,
        address: address || null,
        openingHours: hourList,
        logo: absUrl(typeof o.logo === "object" && o.logo ? (o.logo as { url?: unknown }).url : o.logo, base) ?? images(o.image, base)[0] ?? null,
      };
    });
  }
  return found;
}

// ---- OpenGraph fallback --------------------------------------------------------------

function meta(html: string, key: string): string | null {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${key.replace(/[:.]/g, "\\$&")}["'][^>]*>`, "i");
  const tag = html.match(re)?.[0];
  const c = tag?.match(/content=["']([^"']*)["']/i)?.[1];
  return c ? clean(c, 700) : null;
}

/** One product from og:type=product pages (price via product:price:amount). */
export function productFromOpenGraph(html: string, base: string): ImportedProduct | null {
  const price = num(meta(html, "product:price:amount") ?? meta(html, "og:price:amount"));
  const isProduct = /^product/i.test(meta(html, "og:type") ?? "") || price !== null;
  const title = meta(html, "og:title");
  if (!isProduct || !title) return null;
  return {
    title: clean(title, 120),
    description: meta(html, "og:description") ?? "",
    priceEuro: price,
    currency: meta(html, "product:price:currency"),
    images: uniq([meta(html, "og:image")].map((u) => absUrl(u, base)).filter((u): u is string => !!u)),
    variants: [],
    url: base,
  };
}

/** Links on the page that look like the Impressum / legal notice (ownership check, seller data). */
export function impressumLink(html: string, base: string): string | null {
  const m = html.match(/<a[^>]+href=["']([^"']+)["'][^>]*>\s*(?:<[^>]+>\s*)*(?:Impressum|Imprint|Legal Notice)/i);
  return m ? absUrl(m[1], base) : null;
}

/** mailto: addresses on the page (for the Impressum ownership check). */
export function mailtoAddresses(html: string): string[] {
  return uniq([...html.matchAll(/mailto:([^"'?\s>]+@[^"'?\s>]+)/gi)].map((m) => decodeURIComponent(m[1]).toLowerCase())).slice(0, 5);
}

// ---- Impressum e-mail (website ownership proof) ---------------------------------------

const EMAIL_IN_TEXT = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;

/**
 * E-mail addresses printed on an Impressum page, in page order. Undoes the usual spam
 * protection: HTML entities, "(at)", "[at]", " at ", "(punkt)", "[dot]".
 */
export function impressumEmails(html: string): string[] {
  const decoded = html
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
  const fromMailto = [...decoded.matchAll(/mailto:([^"'?\s>]+)/gi)].map((m) => decodeURIComponent(m[1]));
  const text = clean(decoded, 200_000)
    .replace(/\s*[[(]\s*(?:at|ät|@)\s*[\])]\s*/gi, "@")
    .replace(/\s*[[(]\s*(?:dot|punkt)\s*[\])]\s*/gi, ".")
    .replace(/(\w)\s+(?:at|ät)\s+(\w[\w-]*\s*(?:\.|\s+(?:dot|punkt)\s+)\s*[a-z]{2,})/gi, "$1@$2")
    .replace(/@([\w-]+)\s+(?:dot|punkt)\s+([a-z]{2,})\b/gi, "@$1.$2");
  const fromText = text.match(EMAIL_IN_TEXT) ?? [];
  return uniq([...fromMailto, ...fromText].map((e) => e.trim().toLowerCase().replace(/[.,;:]+$/, "")))
    .filter((e) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e))
    .slice(0, 10);
}

/** The address the code goes to: one on the site's own domain if printed, else the first one. */
export function chooseImpressumEmail(emails: string[], siteHost: string): string | null {
  const base = siteHost.toLowerCase().replace(/^www\./, "").split(".").slice(-2).join(".");
  return emails.find((e) => e.split("@")[1].split(".").slice(-2).join(".") === base) ?? emails[0] ?? null;
}
