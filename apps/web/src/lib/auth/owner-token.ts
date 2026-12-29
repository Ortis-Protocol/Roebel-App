// Token of the owner session: proves for 12 hours which wallet signed in on the website.
// Its key is derived for this purpose only, so it can never pass as an admin session
// (lib/auth/session.ts signs with the same secret) and the other way round.
import { createHmac, timingSafeEqual } from "node:crypto"

export const OWNER_SESSION_SEC = 12 * 3600

function signature(payload: string, secret: string): Buffer {
  const key = createHmac("sha256", secret).update("owner-session-v1").digest()
  return createHmac("sha256", key).update(payload).digest()
}

export function issueOwnerToken(wallet: string, secret: string, nowMs: number): string {
  const payload = `${wallet.toLowerCase()}.${Math.floor(nowMs / 1000) + OWNER_SESSION_SEC}`
  return `${payload}.${signature(payload, secret).toString("base64url")}`
}

/** The wallet behind a valid token, otherwise null. */
export function readOwnerToken(token: string | null | undefined, secret: string, nowMs: number): string | null {
  const [wallet, exp, sig, ...rest] = (token ?? "").split(".")
  if (!wallet || !exp || !sig || rest.length > 0 || !/^0x[0-9a-f]{40}$/.test(wallet) || !/^\d+$/.test(exp)) return null
  const given = Buffer.from(sig, "base64url")
  const expected = signature(`${wallet}.${exp}`, secret)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  return Number(exp) * 1000 > nowMs ? wallet : null
}
