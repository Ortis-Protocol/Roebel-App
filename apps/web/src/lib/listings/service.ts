// Claiming and running a restaurant or business entry (OSP-19). Tables: migration 20261229h_listing_claims.
import "server-only"
import { createHash, randomBytes } from "node:crypto"
import { Resend } from "resend"
import { createAdminClient } from "@/lib/supabase/admin"
import { maskEmail } from "@/lib/organisers/core"
import { gnosisReader, isAttester } from "@/lib/vorhaben/chain"
import {
  CLAIM_TTL_MS, MAX_CODE_ATTEMPTS, OPTIONAL_PUBLIC_FIELDS, WEBSITE_MIN_AGE_MS, WELL_KNOWN_PATH, claimEmail, codeFromBytes, hostOf,
  isOwnWebsite, normalizeCode, osmHistoryUrl, parseProfile, publicProfile, websiteSince, type ClaimMethod, type Hours, type OsmVersion,
} from "./core"
import { fetchSiteText } from "./safe-html"

export type VenueTable = "restaurants" | "businesses"
type Admin = ReturnType<typeof createAdminClient>

/** An answer the app can show as it is. */
export class ListingError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message)
  }
}

interface Venue {
  id: string
  name: string
  status: string
  source_url: string | null
  website_url: string | null
  account_id: string | null
  place_ags: string
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex")
const codeHash = (venueId: string, code: string) => sha(`${venueId}:${normalizeCode(code)}`)

const DB_MESSAGES: Record<string, [number, string]> = {
  ALREADY_CLAIMED: [409, "Dieser Eintrag wurde schon übernommen."],
  CLAIM_EXPIRED: [409, "Diese Anfrage ist abgelaufen. Bitte starte sie in der App neu."],
  CLAIM_NEEDS_OTHER_PERSON: [403, "Die Bestätigung muss von einer anderen Person kommen."],
  NOT_OWNER: [403, "Du bist nicht Inhaber:in dieser Organisation."],
  ORG_HAS_LISTING: [409, "Diese Organisation hat schon einen Eintrag."],
  NO_CLAIM: [409, "Diese Organisation hat keinen übernommenen Eintrag."],
}
function dbError(message: string): ListingError {
  const code = Object.keys(DB_MESSAGES).find((c) => message.includes(c))
  if (!code) console.error("[listings]", message)
  return code ? new ListingError(DB_MESSAGES[code][0], code, DB_MESSAGES[code][1]) : new ListingError(500, "DB_ERROR", "Das hat leider nicht geklappt. Bitte versuche es später erneut.")
}

async function loadVenue(db: Admin, table: VenueTable, id: string): Promise<Venue & { source_url: string }> {
  const { data } = await db.from(table).select("id, name, status, source_url, website_url, account_id, place_ags").eq("id", id).maybeSingle()
  const v = data as Venue | null
  if (!v?.source_url || !["seeded", "claimed"].includes(v.status)) throw new ListingError(404, "NOT_FOUND", "Dieser Eintrag kann nicht übernommen werden.")
  return v as Venue & { source_url: string }
}

/** The business's own website, if the source has named it long enough to count as proof. */
async function trustedWebsite(v: Venue & { source_url: string }): Promise<string | null> {
  const history = osmHistoryUrl(v.source_url)
  if (!history || !v.website_url || !isOwnWebsite(v.website_url)) return null
  try {
    const res = await fetch(history, { headers: { "User-Agent": "OrtisListingClaim/1.0" }, signal: AbortSignal.timeout(10_000), cache: "no-store" })
    if (!res.ok) return null
    const since = websiteSince(((await res.json()) as { elements?: OsmVersion[] }).elements ?? [], v.website_url)
    return since !== null && Date.now() - since >= WEBSITE_MIN_AGE_MS ? new URL(v.website_url).origin : null
  } catch {
    return null
  }
}

async function publishedEmail(origin: string): Promise<string | null> {
  const pages = await Promise.all(["/", "/impressum", "/kontakt", "/impressum.html", "/kontakt.html"].map((p) => fetchSiteText(origin + p)))
  return claimEmail(pages.filter(Boolean).join("\n"), origin)
}

export async function claimInfo(wallet: string, table: VenueTable, venueId: string) {
  const db = createAdminClient()
  const venue = await loadVenue(db, table, venueId)
  const attester = isAttester(gnosisReader(), wallet).catch(() => false)
  if (venue.status === "claimed") {
    const { data } = await db.from("account_owners").select("role").eq("account_id", venue.account_id!).eq("wallet_address", wallet).maybeSingle()
    return { state: data ? "mine" : "claimed", account_id: venue.account_id, email: null, website: null, can_confirm: false }
  }
  const site = await trustedWebsite(venue)
  const email = site ? await publishedEmail(site) : null
  return { state: "open", account_id: null, email: email ? maskEmail(email) : null, website: hostOf(site), can_confirm: await attester }
}

async function sendClaimMail(to: string, name: string, token: string) {
  const key = process.env.RESEND_API_KEY
  if (!key) throw new ListingError(503, "MAIL_OFF", "Der E-Mail-Versand ist gerade nicht verfügbar.")
  const { error } = await new Resend(key).emails.send({
    from: "Ortis <konto@roebel.app>",
    replyTo: "support@roebel.app",
    to,
    subject: `Eintrag „${name}“ in der Ortis-App übernehmen`,
    text: [
      "Hallo,",
      "",
      `jemand möchte den Eintrag „${name}“ in der Ortis-App übernehmen. Der Eintrag wurde automatisch aus OpenStreetMap erstellt.`,
      "",
      "Waren Sie das oder jemand aus Ihrem Team? Dann bestätigen Sie es hier:",
      `https://www.roebel.app/claim/listing/${token}`,
      "",
      "Danach pflegt diese Person den Eintrag. Der Link gilt 72 Stunden.",
      "",
      "Waren Sie das nicht? Dann ignorieren Sie diese E-Mail einfach, es ändert sich nichts.",
      "Möchten Sie gar keinen Eintrag? Antworten Sie kurz auf diese E-Mail, dann entfernen wir ihn.",
      "",
      "Ihre Adresse haben wir von Ihrer Website, weil sie dort als Kontakt steht.",
      "",
      "Ihr Ortis-Team",
    ].join("\n"),
  })
  if (error) throw new ListingError(502, "MAIL_FAILED", "Die E-Mail konnte nicht gesendet werden.")
}

export async function claimStart(wallet: string, table: VenueTable, venueId: string, method: ClaimMethod, targetAccountId: string | null) {
  const db = createAdminClient()
  const venue = await loadVenue(db, table, venueId)
  if (venue.status !== "seeded") throw dbError("ALREADY_CLAIMED")

  let contact: string | null = null
  if (method !== "in_person") {
    const site = await trustedWebsite(venue)
    if (!site) throw new ListingError(409, "NO_WEBSITE", "Für diesen Eintrag geht nur die Bestätigung vor Ort.")
    contact = method === "email" ? await publishedEmail(site) : site
    if (!contact) throw new ListingError(409, "NO_CONTACT", "Auf der Website haben wir keine eindeutige E-Mail-Adresse gefunden.")
  }
  if (method === "email") {
    const { count } = await db.from("listing_claim_requests").select("id", { count: "exact", head: true })
      .eq("listing_url", venue.source_url).eq("method", "email").gte("created_at", new Date(Date.now() - 86_400_000).toISOString())
    if ((count ?? 0) >= 3) throw new ListingError(429, "RATE_LIMITED", "Für diesen Eintrag wurden heute schon mehrere E-Mails verschickt. Bitte versuche es morgen erneut.")
  }

  const token = method === "email" ? randomBytes(24).toString("base64url") : codeFromBytes(randomBytes(method === "website" ? 16 : 8))
  const expires_at = new Date(Date.now() + CLAIM_TTL_MS).toISOString()
  // Only this person's older request is replaced: a stranger cannot cancel somebody else's.
  await db.from("listing_claim_requests").update({ status: "expired" })
    .eq("listing_url", venue.source_url).eq("claimant_wallet", wallet).eq("method", method).eq("status", "pending")
  const { data, error } = await db.from("listing_claim_requests").insert({
    listing_url: venue.source_url, venue_table: table, venue_id: venue.id, claimant_wallet: wallet, target_account_id: targetAccountId,
    method, contact, secret_hash: method === "email" ? sha(token) : codeHash(venue.id, token), expires_at,
  }).select("id").single()
  if (error) throw dbError(error.message)

  if (method === "email") {
    try {
      await sendClaimMail(contact!, venue.name, token)
    } catch (e) {
      await db.from("listing_claim_requests").update({ status: "expired" }).eq("id", (data as { id: string }).id)
      throw e
    }
    return { method, email: maskEmail(contact!), expires_at }
  }
  return { method, code: token, expires_at, ...(method === "website" ? { url: `${contact}${WELL_KNOWN_PATH}` } : {}) }
}

async function confirmRequest(db: Admin, id: string, by: string | null): Promise<string> {
  const { data, error } = await db.rpc("confirm_listing_claim", { p_request_id: id, p_confirmed_by: by })
  if (error) throw dbError(error.message)
  return data as unknown as string
}

/** Method "website": the code must be in the file now. */
export async function checkWebsite(wallet: string, table: VenueTable, venueId: string) {
  const db = createAdminClient()
  const { data } = await db.from("listing_claim_requests").select("id, contact, secret_hash")
    .eq("venue_table", table).eq("venue_id", venueId).eq("claimant_wallet", wallet).eq("method", "website").eq("status", "pending")
    .gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle()
  const req = data as { id: string; contact: string; secret_hash: string } | null
  if (!req) throw dbError("CLAIM_EXPIRED")
  const body = await fetchSiteText(req.contact + WELL_KNOWN_PATH)
  const found = (body ?? "").slice(0, 2_000).split(/\s+/).some((w) => w && codeHash(venueId, w) === req.secret_hash)
  if (!found) throw new ListingError(409, "CODE_NOT_FOUND", "Der Code ist dort noch nicht zu finden. Bitte prüfe die Datei und versuche es erneut.")
  return { account_id: await confirmRequest(db, req.id, null) }
}

/** Method "in_person": an attester on site types in the code the claimant shows them. */
export async function confirmInPerson(attester: string, table: VenueTable, venueId: string, code: string) {
  if (!(await isAttester(gnosisReader(), attester))) throw new ListingError(403, "NOT_ATTESTER", "Nur Attester können das bestätigen.")
  const db = createAdminClient()
  const { data } = await db.from("listing_claim_requests").select("id, secret_hash, attempts")
    .eq("venue_table", table).eq("venue_id", venueId).eq("method", "in_person").eq("status", "pending").gt("expires_at", new Date().toISOString())
  const open = (data ?? []) as { id: string; secret_hash: string; attempts: number }[]
  const match = open.find((r) => r.secret_hash === codeHash(venueId, code))
  if (match) {
    await confirmRequest(db, match.id, attester)
    return { confirmed: true }
  }
  await Promise.all(open.map((r) =>
    db.from("listing_claim_requests").update({ attempts: r.attempts + 1, ...(r.attempts + 1 >= MAX_CODE_ATTEMPTS ? { status: "expired" } : {}) }).eq("id", r.id)))
  throw new ListingError(409, "WRONG_CODE", "Dieser Code passt nicht zu diesem Eintrag.")
}

/** Somebody else says the claimed entry is theirs: nothing moves, the holder hears of it and the team decides. */
export async function dispute(wallet: string, table: VenueTable, venueId: string) {
  const db = createAdminClient()
  const venue = await loadVenue(db, table, venueId)
  if (venue.status !== "claimed") throw new ListingError(409, "NOT_CLAIMED", "Dieser Eintrag ist noch frei. Du kannst ihn direkt übernehmen.")
  const { data: open } = await db.from("listing_claim_requests").select("id").eq("listing_url", venue.source_url).eq("claimant_wallet", wallet)
    .eq("method", "dispute").eq("status", "pending").limit(1).maybeSingle()
  if (open) return { reported: true }
  const { data, error } = await db.from("listing_claim_requests").insert({
    listing_url: venue.source_url, venue_table: table, venue_id: venue.id, claimant_wallet: wallet, method: "dispute",
    secret_hash: sha(randomBytes(24).toString("hex")), expires_at: new Date(Date.now() + 90 * 86_400_000).toISOString(),
  }).select("id").single()
  if (error) throw dbError(error.message)
  const { data: owners } = await db.from("account_owners").select("wallet_address").eq("account_id", venue.account_id!).eq("role", "owner")
  await Promise.all([
    notify(((owners ?? []) as { wallet_address: string }[]).map((o) => o.wallet_address), venue),
    process.env.RESEND_API_KEY
      ? new Resend(process.env.RESEND_API_KEY).emails.send({
          from: "Ortis <konto@roebel.app>", to: "support@roebel.app", subject: `Eintrag „${venue.name}“: zweite Übernahme gemeldet`,
          text: `Jemand meldet, dass der übernommene Eintrag „${venue.name}“ zu ihnen gehört.\n\nQuelle: ${venue.source_url}\nVorgang: ${(data as { id: string }).id}\n\nBitte bei beiden nachfragen. Es wurde nichts geändert.`,
        }).catch((e) => console.error("[listings] dispute mail", e))
      : null,
  ])
  return { reported: true }
}

async function notify(wallets: string[], venue: Venue) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key || !wallets.length) return
  await fetch(`${url}/functions/v1/send-notification`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      type: "listing_dispute", walletAddresses: wallets, title: venue.name,
      body: "Eine andere Person sagt, dass dieser Eintrag zu ihr gehört. Es ändert sich nichts, bis wir das geklärt haben.",
      data: { type: "listing_dispute", accountId: venue.account_id },
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch((e) => console.error("[listings] dispute push", e))
}

async function requireRole(db: Admin, wallet: string, accountId: string, roles: string[]) {
  const { data } = await db.from("account_owners").select("role").eq("account_id", accountId).eq("wallet_address", wallet).maybeSingle()
  if (!data || !roles.includes((data as { role: string }).role)) throw new ListingError(403, "FORBIDDEN", "Dafür hast du in dieser Organisation keine Berechtigung.")
}

interface ClaimRow {
  id: string
  listing_url: string
  venue_table: VenueTable
  venue_id: string
  public_profile: Record<string, unknown> | null
  public_confirmed_at: string | null
  confirmation: string
}

async function loadClaim(db: Admin, accountId: string) {
  const { data: claim } = await db.from("listing_claims").select("id, listing_url, venue_table, venue_id, public_profile, public_confirmed_at, confirmation")
    .eq("account_id", accountId).eq("status", "active").maybeSingle()
  if (!claim) throw dbError("NO_CLAIM")
  const c = claim as unknown as ClaimRow
  const [{ data: venue }, { data: account }] = await Promise.all([
    db.from(c.venue_table).select("*").eq("id", c.venue_id).maybeSingle(),
    db.from("accounts").select("id, name, bio, avatar_url, cover_url, opening_hours, website_url").eq("id", accountId).maybeSingle(),
  ])
  if (!venue || !account) throw dbError("NO_CLAIM")
  return { claim: c, venue: venue as Record<string, unknown>, account: account as Record<string, unknown> }
}

export async function profileGet(wallet: string, accountId: string) {
  const db = createAdminClient()
  await requireRole(db, wallet, accountId, ["owner", "admin"])
  const { claim, venue, account } = await loadClaim(db, accountId)
  return {
    listing_url: claim.listing_url,
    venue_table: claim.venue_table,
    profile: {
      name: account.name, about: account.bio, address: venue.address, phone: venue.phone, website: account.website_url,
      opening_hours: account.opening_hours as Hours | null,
    },
    has_images: !!(account.avatar_url || account.cover_url),
    public_profile: claim.public_profile,
    public_confirmed_at: claim.public_confirmed_at,
    confirmation: claim.confirmation,
  }
}

/** Saves the entry. publish: null = leave the public record alone, [] or fields = publish these, false = take it back. */
export async function profileSave(wallet: string, accountId: string, raw: unknown, publish: string[] | false | null) {
  const db = createAdminClient()
  await requireRole(db, wallet, accountId, publish === null ? ["owner", "admin"] : ["owner"])
  const parsed = parseProfile(raw)
  if (!parsed.ok) throw new ListingError(400, "BAD_PROFILE", parsed.message)
  const p = parsed.value
  const { claim, venue, account } = await loadClaim(db, accountId)
  const now = new Date().toISOString()

  const { error: accountError } = await db.from("accounts")
    .update({ name: p.name, bio: p.about, website_url: p.website, opening_hours: p.opening_hours, updated_at: now }).eq("id", accountId)
  if (accountError) throw dbError(accountError.message)
  const images = { logo_url: account.avatar_url, cover_image_url: account.cover_url }
  const { error: venueError } = await db.from(claim.venue_table)
    .update({
      name: p.name, description: p.about, address: p.address, phone: p.phone, website_url: p.website, updated_at: now, ...images,
      ...(claim.venue_table === "businesses" ? { opening_hours: p.opening_hours } : {}),
    }).eq("id", claim.venue_id).eq("account_id", accountId)
  if (venueError) throw dbError(venueError.message)

  if (publish !== null) {
    const fields = publish === false ? [] : publish.filter((f) => (OPTIONAL_PUBLIC_FIELDS as readonly string[]).includes(f))
    const snapshot = publish === false ? null : publicProfile(p, fields, {
      category: claim.venue_table === "restaurants" ? "restaurant" : "unternehmen",
      business_category: (venue.category as string | undefined) ?? null,
      place_ags: venue.place_ags as string,
      latitude: venue.latitude as number | null,
      longitude: venue.longitude as number | null,
      picture: account.avatar_url as string | null,
      banner: account.cover_url as string | null,
    })
    const { error } = await db.from("listing_claims")
      .update({ public_profile: snapshot, public_confirmed_at: snapshot ? now : null, updated_at: now }).eq("id", claim.id)
    if (error) throw dbError(error.message)
  }
  return profileGet(wallet, accountId)
}

export async function release(wallet: string, accountId: string, remove: boolean) {
  const db = createAdminClient()
  await requireRole(db, wallet, accountId, ["owner"])
  const { error } = await db.rpc("release_listing", { p_account_id: accountId, p_delete: remove })
  if (error) throw dbError(error.message)
  return { released: true }
}

export async function readEmailToken(token: string): Promise<{ id: string; name: string; status: "open" | "confirmed" } | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null
  const db = createAdminClient()
  const { data } = await db.from("listing_claim_requests").select("id, venue_table, venue_id, status, expires_at")
    .eq("secret_hash", sha(token)).eq("method", "email").maybeSingle()
  const r = data as { id: string; venue_table: VenueTable; venue_id: string; status: string; expires_at: string } | null
  if (!r || r.status === "expired" || (r.status === "pending" && Date.parse(r.expires_at) < Date.now())) return null
  const { data: venue } = await db.from(r.venue_table).select("name").eq("id", r.venue_id).maybeSingle()
  if (!venue) return null
  return { id: r.id, name: (venue as { name: string }).name, status: r.status === "confirmed" ? "confirmed" : "open" }
}

export async function confirmEmailToken(token: string): Promise<void> {
  const r = await readEmailToken(token)
  if (!r) throw dbError("CLAIM_EXPIRED")
  if (r.status === "open") await confirmRequest(createAdminClient(), r.id, null)
}
