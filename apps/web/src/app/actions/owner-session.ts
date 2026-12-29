"use server"

import { cookies } from "next/headers"
import { sessionSecret } from "@/lib/auth/session"
import { issueOwnerToken, OWNER_SESSION_SEC } from "@/lib/auth/owner-token"
import { verifySignedRequest } from "@/lib/signed-request/verify"
import { VENUE_SCOPE, type VenueAction } from "@/lib/signed-request/message"
import { OWNER_COOKIE, ownerWallet } from "@/lib/venues/actor"

/** Is this wallet already signed in on this browser? */
export async function hasOwnerSession(wallet: string): Promise<boolean> {
  return (await ownerWallet()) === String(wallet).toLowerCase()
}

/** Exchanges one wallet signature for the cookie that the dashboard's write actions check. */
export async function startOwnerSession(signed: unknown): Promise<boolean> {
  const v = await verifySignedRequest<VenueAction>(signed, { scope: VENUE_SCOPE, actions: ["owner_session"], requireSignature: true })
  if (!v.ok) return false
  ;(await cookies()).set(OWNER_COOKIE, issueOwnerToken(v.wallet, sessionSecret(), Date.now()), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", maxAge: OWNER_SESSION_SEC, path: "/",
  })
  return true
}
