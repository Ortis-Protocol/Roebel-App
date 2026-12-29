// What an owner may write into the restaurant, menu, business and deal tables.
// Pure (no database): loaded by `npx tsx --test`. Every write from the app and the website goes
// through cleanFields, so a request can never set moderation, ownership or counter columns.

export class VenueError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message)
  }
}

export type RowKind =
  | "category" | "item" | "side" | "variant"
  | "special_menu" | "special_category" | "special_item"
  | "deal"

export type VenueTable =
  | "menu_categories" | "menu_items" | "menu_item_sides" | "menu_item_variants"
  | "special_menus" | "special_menu_categories" | "special_menu_items" | "business_deals"

/** Table of each row kind, the column that points to its parent, and what the parent is. */
export const KINDS: Record<RowKind, { table: VenueTable; parentColumn: string; parent: RowKind | "restaurant" | "business"; sorted: boolean }> = {
  category: { table: "menu_categories", parentColumn: "restaurant_id", parent: "restaurant", sorted: true },
  item: { table: "menu_items", parentColumn: "restaurant_id", parent: "restaurant", sorted: true },
  side: { table: "menu_item_sides", parentColumn: "menu_item_id", parent: "item", sorted: true },
  variant: { table: "menu_item_variants", parentColumn: "menu_item_id", parent: "item", sorted: true },
  special_menu: { table: "special_menus", parentColumn: "restaurant_id", parent: "restaurant", sorted: true },
  special_category: { table: "special_menu_categories", parentColumn: "special_menu_id", parent: "special_menu", sorted: true },
  special_item: { table: "special_menu_items", parentColumn: "special_menu_id", parent: "special_menu", sorted: true },
  deal: { table: "business_deals", parentColumn: "business_id", parent: "business", sorted: false },
}

export const isRowKind = (v: unknown): v is RowKind => typeof v === "string" && Object.hasOwn(KINDS, v)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v)

type Check = (value: unknown) => unknown
const BAD = Symbol("bad")

const required = (max: number): Check => (v) => {
  const s = typeof v === "string" ? v.trim() : ""
  return s && s.length <= max ? s : BAD
}
const text = (max: number): Check => (v) => {
  if (v === null) return null
  if (typeof v !== "string" || v.length > max) return BAD
  return v.trim() || null
}
const oneOf = (...values: string[]): Check => (v) => (typeof v === "string" && values.includes(v) ? v : BAD)
const nullable = (check: Check): Check => (v) => (v === null || v === "" ? null : check(v))
const bool: Check = (v) => (typeof v === "boolean" ? v : BAD)
const number = (min: number, max: number): Check => (v) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : BAD)
const integer: Check = (v) => (Number.isInteger(v) && Math.abs(v as number) <= 100_000 ? v : BAD)
const uuid: Check = (v) => (isUuid(v) ? v : BAD)
const date: Check = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : BAD)
/** Pictures and videos are uploads, so always a full https address. */
const media: Check = (v) => (typeof v === "string" && v.length <= 2000 && /^https:\/\/[^\s]+$/i.test(v) ? v : BAD)
/** People type "www.beispiel.de"; only addresses that would run code are refused. */
const website: Check = (v) =>
  typeof v === "string" && v.length <= 500 && !/^\s*(javascript|data|vbscript|file|blob):/i.test(v) ? v.trim() : BAD
const mediaList = (max: number): Check => (v) => (Array.isArray(v) && v.length <= max && v.every((x) => media(x) !== BAD) ? v : BAD)
const hours: Check = (v) =>
  v && typeof v === "object" && !Array.isArray(v) && JSON.stringify(v).length <= 4000 ? v : BAD
const price = number(0, 100_000)

const ITEM = {
  name: required(200), description: nullable(text(2000)), image_url: nullable(media), is_vegetarian: bool, sort_order: integer,
  category_id: nullable(uuid),
}

/** Kinds with their own rules in the service: a business, an event, a marketplace listing. */
export type FieldKind = RowKind | "business" | "event" | "listing"

const time: Check = (v) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?$/.test(v) ? v : BAD)
/** Official key of a town (AGS). */
const ags: Check = (v) => (typeof v === "string" && /^\d{8}$/.test(v) ? v : BAD)
const calendly: Check = (v) => (typeof v === "string" && /^https:\/\/api\.calendly\.com\/event_types\/[A-Za-z0-9-]+$/.test(v) ? v : BAD)

const FIELDS: Record<FieldKind, Record<string, Check>> = {
  category: { name: required(120), is_active: bool, sort_order: integer },
  item: {
    ...ITEM, price, is_vegan: bool, is_available: bool, sides_required: bool,
    sides_label: nullable(text(120)), variants_label: nullable(text(120)),
  },
  side: { name: required(120), description: nullable(text(500)), price_delta: number(-100_000, 100_000), is_default: bool, sort_order: integer },
  variant: { name: required(120), price, is_default: bool, sort_order: integer },
  special_menu: {
    name: required(200), description: nullable(text(2000)), cover_image_url: nullable(media), icon_image_url: nullable(media),
    price: nullable(price), start_date: nullable(date), end_date: nullable(date),
    status: oneOf("draft", "published", "archived"), sort_order: integer,
  },
  special_category: { name: required(200), sort_order: integer },
  special_item: { ...ITEM, price: nullable(price) },
  deal: {
    title: required(200), description: nullable(text(2000)), deal_type: oneOf("discount", "special", "event", "new_product"),
    deal_value: nullable(text(120)), start_date: nullable(date), end_date: nullable(date),
    image_url: nullable(media), media_urls: mediaList(10), video_url: nullable(media),
    status: oneOf("draft", "active", "paused", "expired"),
  },
  business: {
    name: required(200), description: nullable(text(4000)),
    category: oneOf("gastronomie", "einzelhandel", "handwerk", "dienstleistung", "gesundheit", "bildung", "kultur", "sport", "tourismus", "immobilien", "sonstiges"),
    phone: nullable(text(60)), email: nullable(text(200)), website_url: nullable(website), address: nullable(text(300)),
    latitude: nullable(number(-90, 90)), longitude: nullable(number(-180, 180)),
    cover_image_url: nullable(media), logo_url: nullable(media), gallery_images: mediaList(20), opening_hours: hours,
  },
  event: {
    title: required(300), description: nullable(text(20_000)), date, time: nullable(time), end_time: nullable(time),
    location: required(500), category: nullable(text(80)), organizer_name: required(200), organizer_email: required(200),
    organizer_phone: nullable(text(60)), website_url: nullable(website), ticket_price: nullable(price), image_url: nullable(media),
  },
  listing: {
    title: required(200), description: nullable(text(10_000)), price: number(0, 10_000_000),
    price_type: oneOf("fixed", "negotiable", "free", "per_hour", "per_project", "on_request"),
    category: required(80), condition: nullable(oneOf("neu", "wie_neu", "gut", "akzeptabel")), neighborhood: nullable(text(200)),
    media_urls: mediaList(20), listing_type: oneOf("product", "service", "schwarzes_brett"),
    status: oneOf("active", "sold", "reserved", "paused", "deleted"), booking_event_type_uri: nullable(calendly),
    place_ags: ags,
  },
}

/** What a new row must bring along. */
const REQUIRED: Record<FieldKind, string[]> = {
  category: ["name"], item: ["name", "price"], side: ["name"], variant: ["name", "price"],
  special_menu: ["name"], special_category: ["name"], special_item: ["name"], deal: ["title", "deal_type"], business: ["name"],
  event: ["title", "date", "location", "organizer_name", "organizer_email"], listing: ["title", "price", "price_type", "category"],
}

/** Known fields only, each checked. Unknown fields are dropped, a wrong value is refused by name. */
export function cleanFields(kind: FieldKind, raw: unknown, mode: "create" | "update"): Record<string, unknown> {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const out: Record<string, unknown> = {}
  for (const [key, check] of Object.entries(FIELDS[kind])) {
    const value = Object.hasOwn(input, key) ? input[key] : undefined
    if (value === undefined) continue
    const cleaned = check(value)
    if (cleaned === BAD) throw new VenueError(400, "BAD_FIELD", `Ungültige Angabe: ${key}`)
    out[key] = cleaned
  }
  if (mode === "create") {
    const missing = REQUIRED[kind].find((key) => out[key] === undefined || out[key] === null)
    if (missing) throw new VenueError(400, "MISSING_FIELD", `Angabe fehlt: ${missing}`)
  } else if (Object.keys(out).length === 0) {
    throw new VenueError(400, "NOTHING_TO_SAVE", "Es gibt nichts zu speichern.")
  }
  if (kind === "deal") {
    // Older clients read image_url and is_active, newer ones media_urls and status.
    if (Array.isArray(out.media_urls) && out.media_urls.length > 0) out.image_url = out.media_urls[0]
    else if (Array.isArray(out.media_urls) && out.image_url === undefined) out.image_url = null
    if (out.status !== undefined) out.is_active = out.status === "active"
  }
  return out
}

export function slugFor(name: string, nowMs: number): string {
  const base = name.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80)
  return `${base || "eintrag"}-${nowMs.toString(36)}`
}
