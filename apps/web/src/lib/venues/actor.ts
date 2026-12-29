import "server-only"
import { cookies } from "next/headers"
import { isAuthenticated, sessionSecret } from "@/lib/auth/session"
import { readOwnerToken } from "@/lib/auth/owner-token"
import { VenueError } from "./core"
import type { Actor } from "./service"

export const OWNER_COOKIE = "owner-session"

export async function ownerWallet(): Promise<string | null> {
  return readOwnerToken((await cookies()).get(OWNER_COOKIE)?.value, sessionSecret(), Date.now())
}

/** Who calls this server action: a signed-in administrator or a signed-in owner. Anyone else is refused. */
export async function currentActor(): Promise<Actor> {
  if (await isAuthenticated()) return { admin: true }
  const wallet = await ownerWallet()
  if (wallet) return { admin: false, wallet }
  throw new VenueError(401, "SIGNED_OUT", "Deine Anmeldung ist abgelaufen. Bitte lade die Seite neu.")
}

export async function requireAdminActor(): Promise<void> {
  if (!(await isAuthenticated())) throw new VenueError(401, "SIGNED_OUT", "Bitte melde dich im Dashboard erneut an.")
}

/** The message for the person: the reason when we refused, otherwise the general one. */
export const reason = (error: unknown, fallback: string): string => (error instanceof VenueError ? error.message : fallback)
