// Claiming an automatically created restaurant or business entry (OSP-19). Pure: no network, no database.
import { isAggregatorHost } from "../organisers/core"

/** A website counts as proof only if the source has named it unchanged for this long (OSP-19 section 3). */
export const WEBSITE_MIN_AGE_MS = 30 * 86_400_000
export const CLAIM_TTL_MS = 72 * 3_600_000
export const WELL_KNOWN_PATH = "/.well-known/ortis-claim.txt"
export const MAX_CODE_ATTEMPTS = 5

export type ClaimMethod = "email" | "website" | "in_person"

const OSM_URL = /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/(\d+)$/

export function osmHistoryUrl(listingUrl: string): string | null {
  const m = OSM_URL.exec(listingUrl)
  return m ? `https://api.openstreetmap.org/api/0.6/${m[1]}/${m[2]}/history.json` : null
}

export interface OsmVersion {
  version: number
  timestamp: string
  visible?: boolean
  tags?: Record<string, string>
}

export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "")
  } catch {
    return null
  }
}

/** Since when the newest versions, without a gap, have named this host. Null = the source does not name it now. */
export function websiteSince(versions: OsmVersion[], website: string): number | null {
  const host = hostOf(website)
  if (!host) return null
  let since: number | null = null
  for (const v of [...versions].sort((a, b) => b.version - a.version)) {
    if (v.visible === false || hostOf(v.tags?.website ?? v.tags?.["contact:website"]) !== host) break
    const at = Date.parse(v.timestamp)
    if (!Number.isFinite(at)) break
    since = at
  }
  return since
}

/** Pages many businesses share: control of the page there does not show control of the business. */
const SHARED_HOSTS = [
  "gmail.com", "gmx.de", "gmx.net", "web.de", "t-online.de", "outlook.com", "outlook.de", "yahoo.de", "freenet.de",
  "gelbeseiten.de", "dasoertliche.de", "11880.com", "golocal.de", "yelp.de", "yelp.com", "jameda.de", "doctolib.de",
  "booking.com", "lieferando.de", "speisekarte.de", "x.com", "twitter.com", "tiktok.com", "linktr.ee", "maps.app.goo.gl",
  "business.site", "openstreetmap.org",
]

const FRONT_PAGE = /^\/(?:(?:index|home|start(?:seite)?)(?:\.\w+)?|[a-z]{2})?\/?$/i

export function isOwnWebsite(url: string | null | undefined): boolean {
  const host = hostOf(url)
  if (!host || !host.includes(".")) return false
  // A page deep inside a site is mostly a branch page of a chain or a page on a platform.
  if (!FRONT_PAGE.test(new URL(/^https?:\/\//i.test(url!) ? url! : `https://${url}`).pathname)) return false
  return !isAggregatorHost(host) && !SHARED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
}

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi
const NOT_CONTACT = /(example|sentry|wixpress|noreply|no-reply|datenschutz|abuse|webmaster@)/i

/**
 * The address a claim link may go to: one on the site's own domain, or the only address the site publishes.
 * With several foreign addresses (web agency, authority, association) nobody can tell whose is whose: null.
 */
export function claimEmail(html: string, siteUrl: string): string | null {
  const host = hostOf(siteUrl)
  if (!host) return null
  const text = html.replace(/&#64;|&commat;|\s?[[(](?:at|ät)[\])]\s?/gi, "@").replace(/&#46;|\s?[[(](?:dot|punkt)[\])]\s?/gi, ".")
  const found = [...new Set((text.match(EMAIL) ?? []).map((e) => e.toLowerCase().replace(/\.+$/, "")))].filter(
    (e) => !NOT_CONTACT.test(e) && !/\.(png|jpe?g|gif|webp|svg)$/.test(e),
  )
  const own = found.filter((e) => {
    const d = e.split("@")[1]
    return d === host || host.endsWith(`.${d}`)
  })
  if (own.length) return own.find((e) => /^(info|kontakt|post|mail|office|hallo|hello)@/.test(e)) ?? own[0]
  return found.length === 1 ? found[0] : null
}

/** Easy to read out loud: no 0/O, 1/I/L. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
export function codeFromBytes(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("")
}
export const normalizeCode = (input: string) => input.toUpperCase().replace(/[^A-Z0-9]/g, "")

/** German numbers get their country code; anything that is not a phone number becomes null. */
export function internationalPhone(input: string | null | undefined): string | null {
  const raw = (input ?? "").replace(/\(0\)/g, "").trim()
  if (!raw || /[a-z]/i.test(raw)) return null
  let digits = raw.replace(/[^\d+]/g, "")
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`
  else if (digits.startsWith("0")) digits = `+49${digits.slice(1)}`
  return /^\+[1-9]\d{6,14}$/.test(digits) ? digits : null
}

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const
export type Hours = Partial<Record<(typeof DAYS)[number], { open: string; close: string; closed?: boolean }>>
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export interface ProfileInput {
  name: string
  about: string | null
  address: string | null
  phone: string | null
  website: string | null
  opening_hours: Hours | null
}

export const OPTIONAL_PUBLIC_FIELDS = ["about", "address", "phone", "website", "opening_hours", "images"] as const
export type PublicField = (typeof OPTIONAL_PUBLIC_FIELDS)[number]

function text(v: unknown, max: number): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null
}

/** What the owner sent, checked. Returns a German message when something cannot be saved. */
export function parseProfile(raw: unknown): { ok: true; value: ProfileInput } | { ok: false; message: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const name = text(r.name, 120)
  if (!name || name.length < 2) return { ok: false, message: "Bitte gib einen Namen an." }
  const phoneRaw = text(r.phone, 40)
  const phone = internationalPhone(phoneRaw)
  if (phoneRaw && !phone) return { ok: false, message: "Die Telefonnummer ist ungültig." }
  let website: string | null = null
  const site = text(r.website, 300)
  if (site) {
    const host = hostOf(site)
    if (!host || !host.includes(".")) return { ok: false, message: "Die Webadresse ist ungültig." }
    const u = new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`)
    if (u.username || u.password) return { ok: false, message: "Die Webadresse ist ungültig." }
    website = u.toString()
  }
  let opening_hours: Hours | null = null
  if (r.opening_hours && typeof r.opening_hours === "object") {
    opening_hours = {}
    for (const day of DAYS) {
      const d = (r.opening_hours as Record<string, unknown>)[day] as { open?: unknown; close?: unknown; closed?: unknown } | undefined
      if (!d) continue
      if (d.closed === true) opening_hours[day] = { open: "", close: "", closed: true }
      else if (typeof d.open === "string" && typeof d.close === "string" && TIME.test(d.open) && TIME.test(d.close)) {
        opening_hours[day] = { open: d.open, close: d.close, closed: false }
      } else return { ok: false, message: "Bitte gib die Öffnungszeiten als HH:MM an." }
    }
    if (Object.keys(opening_hours).length === 0) opening_hours = null
  }
  return { ok: true, value: { name, about: text(r.about, 2000), address: text(r.address, 200), phone, website, opening_hours } }
}

export interface PublicContext {
  category: "restaurant" | "unternehmen"
  business_category: string | null
  place_ags: string
  latitude: number | null
  longitude: number | null
  picture: string | null
  banner: string | null
}

/** Exactly what goes on the public record: the name and the fields the owner ticked, nothing else. */
export function publicProfile(p: ProfileInput, fields: readonly string[], ctx: PublicContext): Record<string, unknown> {
  const on = (f: PublicField) => fields.includes(f)
  const out: Record<string, unknown> = { name: p.name, category: ctx.category, place_ags: ctx.place_ags }
  if (ctx.business_category) out.business_category = ctx.business_category
  if (on("about") && p.about) out.about = p.about
  if (on("phone") && p.phone) out.phone = p.phone
  if (on("website") && p.website) out.website = p.website
  if (on("opening_hours") && p.opening_hours) out.opening_hours = p.opening_hours
  if (on("address") && p.address) {
    out.address = p.address
    // The position shows the address, so it goes out only together with it.
    if (ctx.latitude != null && ctx.longitude != null) Object.assign(out, { latitude: ctx.latitude, longitude: ctx.longitude })
  }
  if (on("images")) {
    if (ctx.picture) out.picture = ctx.picture
    if (ctx.banner) out.banner = ctx.banner
  }
  return out
}
