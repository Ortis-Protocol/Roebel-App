// Every write to restaurants, menus, businesses and deals. The tables are closed for the public
// app key (20261229i_venue_write_lockdown.sql), so this runs with the service role and has to
// check itself that the caller may change the row.
import type { SupabaseClient } from "@supabase/supabase-js"
import { canManage, roleInAccount } from "../tickets/authz"
import { cleanFields, isUuid, KINDS, slugFor, VenueError, type RowKind } from "./core"

/** Who is asking: a signed-in administrator, or the wallet that proved itself. */
export type Actor = { admin: true } | { admin: false; wallet: string }

export type Row = Record<string, unknown> & { id: string }

const denied = () => new VenueError(403, "FORBIDDEN", "Dafür fehlt dir die Berechtigung.")
const notFound = () => new VenueError(404, "NOT_FOUND", "Der Eintrag wurde nicht gefunden.")
const listing = () => new VenueError(409, "LISTING", "Dieser Eintrag stammt aus öffentlichen Quellen und wird über „Eintrag übernehmen“ gepflegt.")

const isListing = (row: { status?: unknown; source_url?: unknown }) =>
  row.status === "seeded" || row.status === "claimed" || !!row.source_url

async function one(db: SupabaseClient, table: string, columns: string, id: unknown): Promise<Record<string, unknown>> {
  if (!isUuid(id)) throw new VenueError(400, "BAD_REQUEST", "Ungültige Kennung")
  const { data, error } = await db.from(table).select(columns).eq("id", id).maybeSingle()
  if (error) throw error
  if (!data) throw notFound()
  return data as unknown as Record<string, unknown>
}

export async function assertAccount(db: SupabaseClient, actor: Actor, accountId: unknown): Promise<void> {
  if (actor.admin) return
  if (!isUuid(accountId) || !canManage(await roleInAccount(db, accountId, actor.wallet))) throw denied()
}

export async function assertRestaurant(db: SupabaseClient, actor: Actor, id: unknown): Promise<void> {
  const row = await one(db, "restaurants", "id, account_id", id)
  await assertAccount(db, actor, row.account_id)
}

/** A business belongs to its organisation; the founder's wallet counts only while no organisation is linked. */
export async function assertBusiness(db: SupabaseClient, actor: Actor, id: unknown): Promise<void> {
  const row = await one(db, "businesses", "id, account_id, owner_wallet_address, status, source_url", id)
  if (isListing(row)) throw listing()
  if (actor.admin) return
  if (row.account_id) return assertAccount(db, actor, row.account_id)
  if (String(row.owner_wallet_address ?? "").toLowerCase() !== actor.wallet.toLowerCase()) throw denied()
}

async function assertParent(db: SupabaseClient, actor: Actor, kind: RowKind, parentId: unknown): Promise<void> {
  const { parent } = KINDS[kind]
  if (parent === "restaurant") return assertRestaurant(db, actor, parentId)
  if (parent === "business") return assertBusiness(db, actor, parentId)
  await assertRow(db, actor, parent, parentId)
}

/** The caller may change this row; returns the id of its parent. */
export async function assertRow(db: SupabaseClient, actor: Actor, kind: RowKind, id: unknown): Promise<string> {
  const { table, parentColumn } = KINDS[kind]
  const row = await one(db, table, `id, ${parentColumn}`, id)
  await assertParent(db, actor, kind, row[parentColumn])
  return String(row[parentColumn])
}

/** A dish can only sit in a category of the same restaurant (or the same special menu). */
async function assertCategory(db: SupabaseClient, kind: RowKind, parentId: string, categoryId: unknown): Promise<void> {
  if (!categoryId || (kind !== "item" && kind !== "special_item")) return
  const { table, parentColumn } = KINDS[kind === "item" ? "category" : "special_category"]
  const category = await one(db, table, `id, ${parentColumn}`, categoryId)
  if (category[parentColumn] !== parentId) throw denied()
}

export async function createRow(db: SupabaseClient, actor: Actor, kind: RowKind, parentId: unknown, raw: unknown): Promise<Row> {
  const { table, parentColumn, sorted } = KINDS[kind]
  await assertParent(db, actor, kind, parentId)
  const fields = cleanFields(kind, raw, "create")
  await assertCategory(db, kind, String(parentId), fields.category_id)
  if (sorted && fields.sort_order === undefined) {
    let query = db.from(table).select("sort_order").eq(parentColumn, String(parentId))
    if (kind === "item" || kind === "special_item") {
      query = fields.category_id ? query.eq("category_id", String(fields.category_id)) : query.is("category_id", null)
    }
    const { data } = await query.order("sort_order", { ascending: false }).limit(1)
    fields.sort_order = data && data.length > 0 ? Number(data[0].sort_order ?? 0) + 1 : 0
  }
  const { data, error } = await db.from(table).insert({ ...fields, [parentColumn]: parentId }).select().single()
  if (error) throw error
  return data as Row
}

export async function updateRow(db: SupabaseClient, actor: Actor, kind: RowKind, id: unknown, raw: unknown): Promise<Row> {
  const { table } = KINDS[kind]
  const parentId = await assertRow(db, actor, kind, id)
  const fields = cleanFields(kind, raw, "update")
  await assertCategory(db, kind, parentId, fields.category_id)
  if ((kind === "item" || kind === "special_item") && fields.image_url !== undefined) {
    // The small list picture belongs to the old photo; without it clients show the full one.
    const before = await one(db, table, "image_url", id)
    if (before.image_url !== fields.image_url) fields.image_thumb_url = null
  }
  if (kind === "deal") fields.updated_at = new Date().toISOString()
  const { data, error } = await db.from(table).update(fields).eq("id", String(id)).select().single()
  if (error) throw error
  return data as Row
}

export async function deleteRow(db: SupabaseClient, actor: Actor, kind: RowKind, id: unknown): Promise<void> {
  await assertRow(db, actor, kind, id)
  const { error } = await db.from(KINDS[kind].table).delete().eq("id", String(id))
  if (error) throw error
}

/** New order of the rows below one parent; ids of other parents are ignored by the filter. */
export async function reorderRows(
  db: SupabaseClient, actor: Actor, kind: RowKind, parentId: string, ids: string[], categoryId?: string | null,
): Promise<void> {
  const { table, parentColumn } = KINDS[kind]
  await assertParent(db, actor, kind, parentId)
  await assertCategory(db, kind, parentId, categoryId)
  if (!Array.isArray(ids) || ids.length > 500 || !ids.every(isUuid)) throw new VenueError(400, "BAD_REQUEST", "Ungültige Reihenfolge")
  const results = await Promise.all(ids.map((id, index) =>
    db.from(table).update(categoryId === undefined ? { sort_order: index } : { sort_order: index, category_id: categoryId })
      .eq("id", id).eq(parentColumn, parentId)))
  const failed = results.find((r) => r.error)
  if (failed?.error) throw failed.error
}

const BOOST_MS = 7 * 86_400_000

export async function boostDeal(db: SupabaseClient, actor: Actor, id: unknown, on: boolean, nowMs = Date.now()): Promise<Row> {
  await assertRow(db, actor, "deal", id)
  const { data, error } = await db.from("business_deals")
    .update({ is_boosted: on, boost_expires_at: on ? new Date(nowMs + BOOST_MS).toISOString() : null })
    .eq("id", String(id)).select().single()
  if (error) throw error
  return data as Row
}

/** A new business always waits for approval and belongs to the wallet that asked. */
export async function createBusiness(
  db: SupabaseClient, wallet: string, raw: unknown, accountId?: unknown, nowMs = Date.now(),
): Promise<Row> {
  if (accountId) await assertAccount(db, { admin: false, wallet }, accountId)
  const fields = cleanFields("business", raw, "create")
  const { data, error } = await db.from("businesses").insert({
    ...fields, ...(accountId ? { account_id: accountId } : {}),
    owner_wallet_address: wallet.toLowerCase(), slug: slugFor(String(fields.name), nowMs), status: "pending",
  }).select().single()
  if (error) throw error
  return data as Row
}

export async function updateBusiness(db: SupabaseClient, actor: Actor, id: unknown, raw: unknown): Promise<Row> {
  await assertBusiness(db, actor, id)
  const fields = cleanFields("business", raw, "update")
  const { data, error } = await db.from("businesses").update({ ...fields, updated_at: new Date().toISOString() })
    .eq("id", String(id)).select().single()
  if (error) throw error
  return data as Row
}

/** Connects a business the wallet registered earlier to the organisation it manages. */
export async function linkBusiness(db: SupabaseClient, wallet: string, id: unknown, accountId: unknown): Promise<void> {
  const actor: Actor = { admin: false, wallet }
  await assertBusiness(db, actor, id)
  await assertAccount(db, actor, accountId)
  const { error } = await db.from("businesses").update({ account_id: accountId }).eq("id", String(id)).is("account_id", null)
  if (error) throw error
}

/** The organisation's restaurant; created (waiting for approval) when there is none yet. */
export async function restaurantForAccount(
  db: SupabaseClient, actor: Actor, accountId: unknown, raw: unknown = {}, nowMs = Date.now(),
): Promise<Row> {
  await assertAccount(db, actor, accountId)
  const { data: existing, error: readError } = await db.from("restaurants").select("*").eq("account_id", String(accountId))
    .order("created_at", { ascending: true }).limit(1)
  if (readError) throw readError
  if (existing && existing.length > 0) return existing[0] as Row
  const account = await one(db, "accounts", "id, name, account_type", accountId)
  if (account.account_type !== "organisation") throw denied()
  const given = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  // Same checks as a business; a restaurant has no category, mail, gallery or opening hours of its own.
  const { name, description, logo_url, cover_image_url, address, phone, website_url, latitude, longitude } =
    cleanFields("business", { ...given, name: given.name || account.name }, "create")
  const { data, error } = await db.from("restaurants").insert({
    name, description, logo_url, cover_image_url, address, phone, website_url, latitude, longitude,
    account_id: accountId, slug: slugFor(String(name), nowMs), status: "pending", background_color: "#00498B",
  }).select().single()
  if (error) throw error
  return data as Row
}

/** Administrators do not edit entries from public sources here: the refresh job would overwrite it. */
export async function assertNotListing(db: SupabaseClient, table: "restaurants" | "businesses", id: unknown): Promise<void> {
  if (isListing(await one(db, table, "id, status, source_url", id))) throw listing()
}

/** An event belongs to its organisation. Events sent in without one are only changed by administrators. */
export async function assertEvent(db: SupabaseClient, actor: Actor, id: unknown): Promise<void> {
  const row = await one(db, "events", "id, account_id", id)
  await assertAccount(db, actor, row.account_id)
}

/** Every change by the organiser goes back to review, as before. */
export async function updateEvent(db: SupabaseClient, actor: Actor, id: unknown, raw: unknown): Promise<Row> {
  await assertEvent(db, actor, id)
  const fields = cleanFields("event", raw, "update")
  const { data, error } = await db.from("events").update({ ...fields, status: "pending", updated_at: new Date().toISOString() })
    .eq("id", String(id)).select().single()
  if (error) throw error
  return data as Row
}

export async function deleteEvent(db: SupabaseClient, actor: Actor, id: unknown): Promise<void> {
  await assertEvent(db, actor, id)
  const { error } = await db.from("events").delete().eq("id", String(id))
  if (error) throw error
}

/** A listing belongs to its organisation's owners and admins and to the member who posted it. */
export async function assertListing(db: SupabaseClient, actor: Actor, id: unknown): Promise<void> {
  const row = await one(db, "marketplace_listings", "id, account_id, seller_wallet_address", id)
  if (actor.admin) return
  const seller = String(row.seller_wallet_address ?? "").toLowerCase() === actor.wallet.toLowerCase()
  if (!row.account_id) {
    if (!seller) throw denied()
    return
  }
  const role = await roleInAccount(db, String(row.account_id), actor.wallet)
  if (!canManage(role) && !(seller && role)) throw denied()
}

export async function createListing(db: SupabaseClient, wallet: string, raw: unknown, accountId?: unknown): Promise<Row> {
  if (accountId && (!isUuid(accountId) || !(await roleInAccount(db, accountId, wallet)))) throw denied()
  const { status: _status, ...fields } = cleanFields("listing", raw, "create")
  const { data, error } = await db.from("marketplace_listings").insert({
    ...fields, ...(accountId ? { account_id: accountId } : {}), seller_wallet_address: wallet.toLowerCase(), status: "active",
  }).select().single()
  if (error) throw error
  return data as Row
}

export async function updateListing(db: SupabaseClient, actor: Actor, id: unknown, raw: unknown): Promise<Row> {
  await assertListing(db, actor, id)
  const { listing_type: _type, place_ags: _place, ...fields } = cleanFields("listing", raw, "update")
  const { data, error } = await db.from("marketplace_listings").update({ ...fields, updated_at: new Date().toISOString() })
    .eq("id", String(id)).select().single()
  if (error) throw error
  return data as Row
}
