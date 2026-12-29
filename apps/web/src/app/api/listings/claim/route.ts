import { NextRequest } from "next/server"
import { failResponse, jsonFail, jsonOk, verifySignedRequest } from "@/lib/signed-request/verify"
import { LISTING_SCOPE, type ListingAction } from "@/lib/signed-request/message"
import { sharedLimiters } from "@/lib/rate-limit/server"
import { DAY_MS, HOUR_MS, takeAll } from "@/lib/rate-limit"
import {
  ListingError, checkWebsite, claimInfo, claimStart, confirmInPerson, dispute, profileGet, profileSave, release, type VenueTable,
} from "@/lib/listings/service"
import type { ClaimMethod } from "@/lib/listings/core"

export const dynamic = "force-dynamic"
export const maxDuration = 45

const UUID = /^[0-9a-f-]{36}$/i
const ACTIONS: ListingAction[] = ["claim_info", "claim_start", "claim_check", "claim_confirm", "claim_dispute", "profile_get", "profile_save", "claim_release"]
const reads = sharedLimiters([{ name: "listing-read", limit: 60, windowMs: HOUR_MS }])
const starts = sharedLimiters([{ name: "listing-claim-hour", limit: 5, windowMs: HOUR_MS }, { name: "listing-claim-day", limit: 10, windowMs: DAY_MS }])
const checks = sharedLimiters([{ name: "listing-check", limit: 20, windowMs: HOUR_MS }])

// Signed requests for restaurant and business entries (OSP-19): prove an entry is yours, edit it, give it back.
export async function POST(request: NextRequest) {
  const v = await verifySignedRequest<ListingAction>(await request.json().catch(() => null), {
    headers: request.headers, scope: LISTING_SCOPE, actions: ACTIONS,
  })
  if (!v.ok) return failResponse(v)
  const wallet = v.wallet.toLowerCase()
  const p = v.payload
  const limiter = v.action === "claim_start" || v.action === "claim_dispute" ? starts : v.action === "claim_check" || v.action === "claim_confirm" ? checks : reads
  if (!(await takeAll(limiter, wallet))) return jsonFail(429, "RATE_LIMITED", "Zu viele Anfragen. Bitte versuche es später erneut.")

  try {
    if (v.action === "profile_get" || v.action === "profile_save" || v.action === "claim_release") {
      const accountId = String(p.account_id ?? "")
      if (!UUID.test(accountId)) return jsonFail(400, "BAD_REQUEST", "Ungültige Organisation")
      if (v.action === "profile_get") return jsonOk(await profileGet(wallet, accountId))
      if (v.action === "claim_release") return jsonOk(await release(wallet, accountId, p.remove === true))
      const publish = p.publish === false ? false : Array.isArray(p.publish) ? p.publish.map(String) : null
      return jsonOk(await profileSave(wallet, accountId, p.profile, publish))
    }

    const table = p.venue_table as VenueTable
    const venueId = String(p.venue_id ?? "")
    if ((table !== "restaurants" && table !== "businesses") || !UUID.test(venueId)) return jsonFail(400, "BAD_REQUEST", "Ungültiger Eintrag")
    if (v.action === "claim_info") return jsonOk(await claimInfo(wallet, table, venueId))
    if (v.action === "claim_check") return jsonOk(await checkWebsite(wallet, table, venueId))
    if (v.action === "claim_confirm") return jsonOk(await confirmInPerson(wallet, table, venueId, String(p.code ?? "")))
    if (v.action === "claim_dispute") return jsonOk(await dispute(wallet, table, venueId))
    const method = p.method as ClaimMethod
    if (!["email", "website", "in_person"].includes(method)) return jsonFail(400, "BAD_REQUEST", "Unbekannter Weg")
    const target = p.account_id ? String(p.account_id) : null
    if (target && !UUID.test(target)) return jsonFail(400, "BAD_REQUEST", "Ungültige Organisation")
    return jsonOk(await claimStart(wallet, table, venueId, method, target))
  } catch (e) {
    if (e instanceof ListingError) return jsonFail(e.status, e.code, e.message)
    console.error("[listings]", v.action, e)
    return jsonFail(500, "INTERNAL", "Das hat leider nicht geklappt. Bitte versuche es später erneut.")
  }
}
