// Restaurants and businesses of a place as OpenStreetMap lists them, and the plan that brings
// our cached rows in line with it. Pure: no database, no network.
//
// Facts only (name, address, phone, website, position); the description is our own sentence.
// No images, no opening hours. source_url is the OSM object, which the app shows as "Quelle".
// Data © OpenStreetMap contributors, ODbL.

const GASTRO: Record<string, string> = { restaurant: "Restaurant", cafe: "Café", fast_food: "Imbiss", pub: "Kneipe", bar: "Bar", biergarten: "Biergarten", ice_cream: "Eiscafé" }
const CUISINE: Record<string, string> = {
  german: "deutsche Küche", italian: "italienische Küche", pizza: "Pizza", asian: "asiatische Küche", indian: "indische Küche",
  kebab: "Döner", burger: "Burger", greek: "griechische Küche", chinese: "chinesische Küche", vietnamese: "vietnamesische Küche",
  steak_house: "Steaks", fish: "Fisch", regional: "regionale Küche", turkish: "türkische Küche", coffee_shop: "Kaffee", cake: "Kuchen",
  ice_cream: "Eis", sushi: "Sushi", thai: "thailändische Küche",
}

/** OSM tag → [German label, businesses.category]. */
const KINDS: Record<string, [string, string]> = {
  "shop=supermarket": ["Supermarkt", "einzelhandel"], "shop=bakery": ["Bäckerei", "einzelhandel"], "shop=butcher": ["Fleischerei", "einzelhandel"],
  "shop=pastry": ["Konditorei", "einzelhandel"], "shop=clothes": ["Bekleidungsgeschäft", "einzelhandel"], "shop=shoes": ["Schuhgeschäft", "einzelhandel"],
  "shop=florist": ["Blumenladen", "einzelhandel"], "shop=doityourself": ["Baumarkt", "einzelhandel"], "shop=furniture": ["Möbelhaus", "einzelhandel"],
  "shop=kitchen": ["Küchenstudio", "einzelhandel"], "shop=beverages": ["Getränkemarkt", "einzelhandel"], "shop=chemist": ["Drogerie", "einzelhandel"],
  "shop=books": ["Buchhandlung", "einzelhandel"], "shop=jewelry": ["Juwelier", "einzelhandel"], "shop=electronics": ["Elektronikgeschäft", "einzelhandel"],
  "shop=mobile_phone": ["Mobilfunkgeschäft", "einzelhandel"], "shop=tobacco": ["Tabakladen", "einzelhandel"], "shop=e-cigarette": ["E-Zigaretten-Geschäft", "einzelhandel"],
  "shop=convenience": ["Lebensmittelgeschäft", "einzelhandel"], "shop=farm": ["Hofladen", "einzelhandel"], "shop=honey": ["Imkerei", "einzelhandel"],
  "shop=mall": ["Einkaufszentrum", "einzelhandel"], "shop=car": ["Autohaus", "einzelhandel"], "shop=car_parts": ["Autoteilehandel", "einzelhandel"],
  "shop=auction_house": ["Auktionshaus", "einzelhandel"], "shop=kiosk": ["Kiosk", "einzelhandel"], "shop=bicycle": ["Fahrradladen", "einzelhandel"],
  "shop=toys": ["Spielwarengeschäft", "einzelhandel"], "shop=garden_centre": ["Gartencenter", "einzelhandel"], "shop=stationery": ["Schreibwarengeschäft", "einzelhandel"],
  "shop=hairdresser": ["Friseur", "dienstleistung"], "shop=beauty": ["Kosmetikstudio", "dienstleistung"], "shop=travel_agency": ["Reisebüro", "dienstleistung"],
  "shop=laundry": ["Wäscherei", "dienstleistung"], "shop=funeral_directors": ["Bestattungsinstitut", "dienstleistung"],
  "shop=car_repair": ["Autowerkstatt", "handwerk"], "shop=tyres": ["Reifenservice", "handwerk"],
  "shop=optician": ["Augenoptiker", "gesundheit"], "shop=hearing_aids": ["Hörakustiker", "gesundheit"], "shop=medical_supply": ["Sanitätshaus", "gesundheit"],
  "amenity=pharmacy": ["Apotheke", "gesundheit"], "amenity=doctors": ["Arztpraxis", "gesundheit"], "amenity=dentist": ["Zahnarztpraxis", "gesundheit"],
  "amenity=veterinary": ["Tierarztpraxis", "gesundheit"], "amenity=bank": ["Bank", "dienstleistung"], "amenity=fuel": ["Tankstelle", "dienstleistung"],
  "amenity=cinema": ["Kino", "kultur"], "amenity=driving_school": ["Fahrschule", "bildung"],
  "tourism=hotel": ["Hotel", "tourismus"], "tourism=guest_house": ["Pension", "tourismus"], "tourism=hostel": ["Herberge", "tourismus"], "tourism=camp_site": ["Campingplatz", "tourismus"],
  "office=insurance": ["Versicherungsbüro", "dienstleistung"], "office=estate_agent": ["Immobilienbüro", "immobilien"], "office=lawyer": ["Anwaltskanzlei", "dienstleistung"],
  "office=tax_advisor": ["Steuerberatung", "dienstleistung"], "office=accountant": ["Buchhaltungsbüro", "dienstleistung"], "office=company": ["Unternehmen", "sonstiges"],
}

/** A run that would remove more than this share of a place's cached venues is not applied. */
export const MAX_REMOVED_SHARE = 0.2

export type VenueTable = "restaurants" | "businesses"

export interface OsmElement {
  type: "node" | "way" | "relation"
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  tags?: Record<string, string>
}

/** The columns the job owns. */
export interface VenueFields {
  name: string
  description: string
  address: string | null
  phone: string | null
  website_url: string | null
  latitude: number
  longitude: number
  /** businesses only. */
  category?: string
}

export interface OsmVenue {
  table: VenueTable
  slug: string
  source_url: string
  fields: VenueFields
}

export interface StoredVenue extends VenueFields {
  table: VenueTable
  id: string
  source_url: string | null
  status: string
  account_id: string | null
  owner_wallet_address?: string | null
}

export function overpassQuery(ags: string): string {
  if (!/^\d{8}$/.test(ags)) throw new Error(`invalid AGS: ${ags}`)
  return `[out:json][timeout:35];
area["de:amtlicher_gemeindeschluessel"="${ags}"]->.a;
(
  nwr(area.a)["name"]["amenity"~"^(${Object.keys(GASTRO).join("|")})$"];
  nwr(area.a)["name"]["shop"];
  nwr(area.a)["name"]["craft"];
  nwr(area.a)["name"]["amenity"~"^(pharmacy|bank|doctors|dentist|veterinary|fuel|cinema|driving_school)$"];
  nwr(area.a)["name"]["tourism"~"^(hotel|guest_house|hostel|camp_site)$"];
  nwr(area.a)["name"]["office"~"^(insurance|estate_agent|lawyer|tax_advisor|accountant|company)$"];
);
out center tags;`
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
}

function webUrl(v: string | undefined): string | null {
  if (!v) return null
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`)
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null
  } catch {
    return null
  }
}

function address(t: Record<string, string>, placeName: string): string | null {
  const street = [t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" ") || t["addr:place"]
  if (!street) return null
  return `${street}, ${[t["addr:postcode"], t["addr:city"] ?? placeName].filter(Boolean).join(" ")}`
}

function businessKind(t: Record<string, string>): [string, string] | null {
  for (const k of ["shop", "amenity", "tourism", "office"]) {
    const kind = t[k] ? KINDS[`${k}=${t[k]}`] : undefined
    if (kind) return kind
  }
  if (t.craft) return [t.craft === "photographer" ? "Fotostudio" : "Handwerksbetrieb", "handwerk"]
  return t.shop ? ["Geschäft", "einzelhandel"] : null
}

export function toVenue(e: OsmElement, placeName: string): OsmVenue | null {
  const t = e.tags ?? {}
  const latitude = e.lat ?? e.center?.lat
  const longitude = e.lon ?? e.center?.lon
  const name = t.name?.trim()
  if (!name || latitude == null || longitude == null) return null
  // Part of another venue (a camp site's reception), not a business of its own.
  if (t.amenity === "reception_desk") return null

  // "Wittstock/Dosse" → "wittstock-…"; the OSM id keeps the slug unique.
  const slug = `${slugify(placeName.split("/")[0])}-${slugify(name)}-${e.type[0]}${e.id.toString(36)}`
  const source_url = `https://www.openstreetmap.org/${e.type}/${e.id}`
  const common = {
    name: name.slice(0, 120),
    address: address(t, placeName),
    phone: t.phone ?? t["contact:phone"] ?? null,
    website_url: webUrl(t.website ?? t["contact:website"]),
    latitude,
    longitude,
  }
  const gastro = GASTRO[t.amenity]
  if (gastro) {
    const cuisine = (t.cuisine ?? "").split(";").map((c) => CUISINE[c.trim()]).filter(Boolean)
    const description = `${gastro} in ${placeName}${cuisine.length ? `: ${cuisine.join(", ")}` : ""}.`
    return { table: "restaurants", slug, source_url, fields: { ...common, description } }
  }
  const kind = businessKind(t)
  if (!kind) return null
  return { table: "businesses", slug, source_url, fields: { ...common, description: `${kind[0]} in ${placeName}.`, category: kind[1] } }
}

/** Only rows this job created and nobody has claimed or published since. */
export function isCacheRow(row: StoredVenue): boolean {
  return (
    row.status === "seeded" &&
    !row.account_id &&
    !row.owner_wallet_address &&
    !!row.source_url?.startsWith("https://www.openstreetmap.org/")
  )
}

export interface VenuePlan {
  insert: OsmVenue[]
  update: { table: VenueTable; id: string; fields: VenueFields }[]
  remove: { table: VenueTable; id: string }[]
  /** Set when the plan must not be applied. */
  blocked: string | null
}

/** blocked: entries a business had removed; they are never created again. */
export function planRefresh(current: OsmVenue[], stored: StoredVenue[], blocked: ReadonlySet<string> = new Set()): VenuePlan {
  const plan: VenuePlan = { insert: [], update: [], remove: [], blocked: null }
  const cached = stored.filter(isCacheRow)
  const key = (table: VenueTable, url: string | null) => `${table} ${url}`
  const cachedByKey = new Map(cached.map((r) => [key(r.table, r.source_url), r]))
  // A claimed venue stays with its owner, even if OSM now files it under the other table.
  const claimed = new Set(stored.filter((r) => !isCacheRow(r) && r.source_url).map((r) => r.source_url))

  const wanted = new Set<string>()
  for (const v of current) {
    const k = key(v.table, v.source_url)
    if (claimed.has(v.source_url) || blocked.has(v.source_url) || wanted.has(k)) continue
    wanted.add(k)
    const row = cachedByKey.get(k)
    if (!row) {
      plan.insert.push(v)
      continue
    }
    const fields = Object.keys(v.fields) as (keyof VenueFields)[]
    // The slug is left alone, so links to the detail page survive a rename.
    if (fields.some((f) => (row[f] ?? null) !== (v.fields[f] ?? null))) plan.update.push({ table: v.table, id: row.id, fields: v.fields })
  }
  plan.remove = cached.filter((r) => !wanted.has(key(r.table, r.source_url))).map((r) => ({ table: r.table, id: r.id }))

  if (current.length === 0) plan.blocked = "OpenStreetMap returned no venues"
  else if (plan.remove.length > cached.length * MAX_REMOVED_SHARE) {
    plan.blocked = `would remove ${plan.remove.length} of ${cached.length} venues (limit ${MAX_REMOVED_SHARE * 100} %)`
  }
  return plan
}
