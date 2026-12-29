import { NextRequest } from "next/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { failResponse, jsonFail, jsonOk, verifySignedRequest } from "@/lib/signed-request/verify"
import { VENUE_SCOPE, type VenueAction } from "@/lib/signed-request/message"
import { sharedLimiters } from "@/lib/rate-limit/server"
import { DAY_MS, HOUR_MS, takeAll } from "@/lib/rate-limit"
import { isRowKind, VenueError } from "@/lib/venues/core"
import {
  boostDeal, createBusiness, createListing, createRow, deleteEvent, deleteRow, linkBusiness, restaurantForAccount, updateBusiness,
  updateEvent, updateListing, updateRow, type Actor,
} from "@/lib/venues/service"

export const dynamic = "force-dynamic"

// "owner_session" is missing on purpose: only the website's own server action takes it.
const ACTIONS: readonly VenueAction[] = [
  "row_create", "row_update", "row_delete", "deal_boost", "business_create", "business_update", "business_link", "restaurant_create",
  "event_update", "event_delete", "listing_create", "listing_update",
]
const writes = sharedLimiters([{ name: "venue-write", limit: 600, windowMs: HOUR_MS }])
const registrations = sharedLimiters([{ name: "venue-register", limit: 10, windowMs: DAY_MS }])

// Signed writes of the app to restaurants, menus, businesses and deals (scope roebel-venue-v1).
//   row_create { kind, parent_id, fields } · row_update { kind, id, fields } · row_delete { kind, id }
//   deal_boost { id, on } · business_create { fields, account_id? } · business_update { id, fields }
//   business_link { id, account_id } · restaurant_create { account_id, fields }
//   event_update { id, fields } · event_delete { id } · listing_create { fields, account_id? }
//   listing_update { id, fields } (status "deleted" takes a listing down)
export async function POST(request: NextRequest) {
  const v = await verifySignedRequest<VenueAction>(await request.json().catch(() => null), {
    headers: request.headers, scope: VENUE_SCOPE, actions: ACTIONS,
  })
  if (!v.ok) return failResponse(v)
  const wallet = v.wallet.toLowerCase()
  const p = v.payload
  const limiter = v.action === "business_create" || v.action === "restaurant_create" ? registrations : writes
  if (!(await takeAll(limiter, wallet))) return jsonFail(429, "RATE_LIMITED", "Zu viele Anfragen. Bitte versuche es später erneut.")

  const db = createAdminClient()
  const actor: Actor = { admin: false, wallet }
  try {
    switch (v.action) {
      case "business_create": return jsonOk(await createBusiness(db, wallet, p.fields, p.account_id))
      case "business_update": return jsonOk(await updateBusiness(db, actor, p.id, p.fields))
      case "business_link": await linkBusiness(db, wallet, p.id, p.account_id); return jsonOk()
      case "restaurant_create": return jsonOk(await restaurantForAccount(db, actor, p.account_id, p.fields))
      case "event_update": return jsonOk(await updateEvent(db, actor, p.id, p.fields))
      case "event_delete": await deleteEvent(db, actor, p.id); return jsonOk()
      case "listing_create": return jsonOk(await createListing(db, wallet, p.fields, p.account_id))
      case "listing_update": return jsonOk(await updateListing(db, actor, p.id, p.fields))
      case "deal_boost": return jsonOk(await boostDeal(db, actor, p.id, p.on === true))
    }
    if (!isRowKind(p.kind)) return jsonFail(400, "BAD_REQUEST", "Unbekannte Art")
    if (v.action === "row_create") return jsonOk(await createRow(db, actor, p.kind, p.parent_id, p.fields))
    if (v.action === "row_update") return jsonOk(await updateRow(db, actor, p.kind, p.id, p.fields))
    await deleteRow(db, actor, p.kind, p.id)
    return jsonOk()
  } catch (e) {
    if (e instanceof VenueError) return jsonFail(e.status, e.code, e.message)
    console.error("[venues]", v.action, e)
    return jsonFail(500, "INTERNAL", "Das hat leider nicht geklappt. Bitte versuche es später erneut.")
  }
}
