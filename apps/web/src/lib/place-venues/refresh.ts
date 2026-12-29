// Keeps the seeded restaurants and businesses of every place in line with OpenStreetMap.
// The rows are a cache: added, updated and removed by OSM id. A row that was claimed or
// published is never touched, and Röbel is curated by hand.
import "server-only"
import { createAdminClient } from "@/lib/supabase/admin"
import { overpassQuery, planRefresh, toVenue, type OsmElement, type OsmVenue, type StoredVenue, type VenueTable } from "./osm"

const ROEBEL_AGS = "13071124"
const OVERPASS_MAIN = "https://overpass-api.de/api/interpreter"
/** Public servers are often briefly busy (429/504), so the main one gets a second chance after a pause. */
const OVERPASS_ATTEMPTS = [
  { url: OVERPASS_MAIN, waitMs: 0 },
  { url: "https://overpass.private.coffee/api/interpreter", waitMs: 0 },
  { url: OVERPASS_MAIN, waitMs: 15_000 },
]
const FETCH_TIMEOUT_MS = 40_000
/** Room one place needs in the worst case: every attempt times out, or a full write. */
const PLACE_BUDGET_MS = 150_000
/** A server whose copy is older than this would remove venues that still exist. */
const MAX_DATA_AGE_MS = 7 * 86_400_000
const PAGE = 1000

type Admin = ReturnType<typeof createAdminClient>

export interface PlaceRefreshResult {
  ags: string
  name: string
  found?: number
  inserted?: number
  updated?: number
  removed?: number
  skipped?: string
  error?: string
}

async function fetchElements(ags: string): Promise<OsmElement[]> {
  const errors: string[] = []
  for (const { url, waitMs } of OVERPASS_ATTEMPTS) {
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs))
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "OrtisPlaceVenues/1.0" },
        body: `data=${encodeURIComponent(overpassQuery(ags))}`,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        cache: "no-store",
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = (await res.json()) as { elements?: OsmElement[]; remark?: string; osm3s?: { timestamp_osm_base?: string } }
      // A query that ran out of time or memory still answers 200, with part of the data and a remark.
      if (body.remark) throw new Error(body.remark)
      const age = Date.now() - Date.parse(body.osm3s?.timestamp_osm_base ?? "")
      if (!(age < MAX_DATA_AGE_MS)) throw new Error("data is out of date")
      if (!Array.isArray(body.elements)) throw new Error("no elements in the answer")
      return body.elements
    } catch (e) {
      errors.push(`${new URL(url).host}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  throw new Error(errors.join("; "))
}

async function loadStored(db: Admin, table: VenueTable, ags: string): Promise<StoredVenue[]> {
  const columns =
    "id, source_url, status, account_id, name, description, address, phone, website_url, latitude, longitude" +
    (table === "businesses" ? ", category, owner_wallet_address" : "")
  const rows: StoredVenue[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from(table).select(columns).eq("place_ags", ags).order("id").range(from, from + PAGE - 1)
    if (error) throw new Error(`${table}: ${error.message}`)
    const page = (data ?? []) as unknown as Omit<StoredVenue, "table">[]
    rows.push(...page.map((r) => ({ ...r, table })))
    if (page.length < PAGE) return rows
  }
}

async function insertVenues(db: Admin, table: VenueTable, ags: string, venues: OsmVenue[]): Promise<number> {
  const rows = venues.map((v) => ({
    ...v.fields,
    slug: v.slug,
    source_url: v.source_url,
    status: "seeded",
    place_ags: ags,
    ...(table === "restaurants" ? { background_color: "#F5F5F4" } : {}),
  }))
  let inserted = 0
  for (let i = 0; i < rows.length; i += 200) {
    const batch = rows.slice(i, i + 200)
    const { error } = await db.from(table).insert(batch)
    if (!error) {
      inserted += batch.length
      continue
    }
    if (error.code !== "23505") throw new Error(`${table} insert: ${error.message}`)
    // One object is already stored, e.g. for the neighbouring place it borders on: add the others.
    for (const row of batch) {
      const { error: rowError } = await db.from(table).insert(row)
      if (!rowError) inserted++
      else if (rowError.code !== "23505") throw new Error(`${table} insert: ${rowError.message}`)
    }
  }
  return inserted
}

/** Repeats the cache-row condition in the write, in case the row was claimed since it was read. */
function onlyUnclaimed<Q extends { eq(c: string, v: string): Q; is(c: string, v: null): Q }>(table: VenueTable, query: Q): Q {
  const q = query.eq("status", "seeded").is("account_id", null)
  return table === "businesses" ? q.is("owner_wallet_address", null) : q
}

async function refreshPlace(db: Admin, place: { ags: string; name: string }, dryRun: boolean): Promise<PlaceRefreshResult> {
  const elements = await fetchElements(place.ags)
  const venues = elements.map((e) => toVenue(e, place.name)).filter((v): v is OsmVenue => v !== null)
  const stored = [...(await loadStored(db, "restaurants", place.ags)), ...(await loadStored(db, "businesses", place.ags))]
  const { data: blocked, error: blockedError } = await db.from("listing_blocklist").select("listing_url").limit(PAGE)
  if (blockedError) throw new Error(`blocklist: ${blockedError.message}`)
  const plan = planRefresh(venues, stored, new Set((blocked ?? []).map((b) => (b as { listing_url: string }).listing_url)))
  const result: PlaceRefreshResult = {
    ...place,
    found: venues.length,
    inserted: plan.insert.length,
    updated: plan.update.length,
    removed: plan.remove.length,
  }
  if (plan.blocked) return { ...result, inserted: 0, updated: 0, removed: 0, skipped: plan.blocked }
  if (dryRun) return { ...result, skipped: "dry run" }

  result.inserted = 0
  result.removed = 0
  for (const table of ["restaurants", "businesses"] as const) {
    result.inserted += await insertVenues(db, table, place.ags, plan.insert.filter((v) => v.table === table))
    const ids = plan.remove.filter((r) => r.table === table).map((r) => r.id)
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await onlyUnclaimed(table, db.from(table).delete().in("id", ids.slice(i, i + 100))).select("id")
      if (error) throw new Error(`${table} delete: ${error.message}`)
      result.removed += data?.length ?? 0
    }
  }
  for (let i = 0; i < plan.update.length; i += 10) {
    await Promise.all(
      plan.update.slice(i, i + 10).map(async (u) => {
        const { error } = await onlyUnclaimed(u.table, db.from(u.table).update({ ...u.fields, updated_at: new Date().toISOString() }).eq("id", u.id))
        if (error) throw new Error(`${u.table} update: ${error.message}`)
      }),
    )
  }
  const { error } = await db.from("places").update({ venues_refreshed_at: new Date().toISOString() }).eq("ags", place.ags)
  if (error) throw new Error(`places: ${error.message}`)
  return result
}

/** One place after the other (the public servers allow few parallel queries), longest-waiting first. */
export async function refreshPlaceVenues(opts: { deadlineMs: number; ags?: string; dryRun?: boolean }): Promise<PlaceRefreshResult[]> {
  const db = createAdminClient()
  let query = db.from("places").select("ags, name").neq("ags", ROEBEL_AGS)
  if (opts.ags) query = query.eq("ags", opts.ags)
  const { data, error } = await query.order("venues_refreshed_at", { ascending: true, nullsFirst: true })
  if (error) throw new Error(`places: ${error.message}`)

  const results: PlaceRefreshResult[] = []
  for (const place of (data ?? []) as { ags: string; name: string }[]) {
    if (Date.now() + PLACE_BUDGET_MS > opts.deadlineMs) {
      results.push({ ...place, skipped: "no time left, first in line next run" })
      continue
    }
    const result = await refreshPlace(db, place, !!opts.dryRun).catch((e) => ({ ...place, error: e instanceof Error ? e.message : String(e) }) as PlaceRefreshResult)
    if (result.error || (result.skipped && !opts.dryRun)) console.error("[place-venues]", JSON.stringify(result))
    results.push(result)
  }
  return results
}
