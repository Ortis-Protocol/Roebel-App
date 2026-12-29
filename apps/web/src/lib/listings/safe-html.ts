// Reads a page of a website somebody else entered into OpenStreetMap: public addresses only, small and quick.
import { lookup } from "node:dns/promises"
import { isBlockedIp } from "../miniapp/safeFetch"

const MAX_BYTES = 600_000
const MAX_REDIRECTS = 3

async function isPublic(host: string): Promise<boolean> {
  try {
    const found = await lookup(host.replace(/^\[|\]$/g, ""), { all: true })
    return found.length > 0 && !found.some((r) => isBlockedIp(r.address))
  } catch {
    return false
  }
}

const bare = (host: string) => host.toLowerCase().replace(/^www\./, "")

/** The text of a page, or null. Follows redirects only within the same website (www or not). */
export async function fetchSiteText(url: string, timeoutMs = 8_000): Promise<string | null> {
  const signal = AbortSignal.timeout(timeoutMs)
  let current = new URL(url)
  const site = bare(current.hostname)
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!/^https?:$/.test(current.protocol) || current.port || bare(current.hostname) !== site || !(await isPublic(current.hostname))) return null
      const res = await fetch(current, {
        redirect: "manual",
        signal,
        cache: "no-store",
        headers: { "User-Agent": "OrtisListingClaim/1.0 (+https://www.roebel.app)", Accept: "text/html,text/plain" },
      })
      if (res.status >= 300 && res.status < 400) {
        current = new URL(res.headers.get("location") ?? "", current)
        continue
      }
      if (!res.ok || !res.body || !(res.headers.get("content-type") ?? "").startsWith("text/")) return null
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let out = ""
      for (let size = 0; size < MAX_BYTES; ) {
        const { done, value } = await reader.read()
        if (done) return out + decoder.decode()
        size += value.byteLength
        out += decoder.decode(value, { stream: true })
      }
      await reader.cancel()
      return out
    }
  } catch {
    // not reachable
  }
  return null
}
