// Browser side of the owner session: signs once (silent with the in-app wallet), then the cookie
// carries every write of the dashboard for 12 hours.
import { hasOwnerSession, startOwnerSession } from "@/app/actions/owner-session"
import { buildSignedMessage, VENUE_SCOPE } from "@/lib/signed-request/message"

interface SigningAccount {
  address: string
  signMessage: (args: { message: string }) => Promise<string>
}

const running = new Map<string, Promise<boolean>>()

export function ensureOwnerSession(account: SigningAccount): Promise<boolean> {
  const wallet = account.address.toLowerCase()
  const pending = running.get(wallet)
  if (pending) return pending
  const run = (async () => {
    try {
      if (await hasOwnerSession(wallet)) return true
      const action = "owner_session"
      const timestampSec = Math.floor(Date.now() / 1000)
      const payload = {}
      const signature = await account.signMessage({ message: buildSignedMessage(VENUE_SCOPE, action, wallet, timestampSec, payload) })
      return await startOwnerSession({ scope: VENUE_SCOPE, action, wallet, timestampSec, payload, signature })
    } catch (error) {
      console.error("owner session failed", error)
      return false
    }
  })().finally(() => running.delete(wallet))
  running.set(wallet, run)
  return run
}
