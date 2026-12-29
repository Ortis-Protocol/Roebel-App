import { test } from "node:test"
import assert from "node:assert/strict"
import {
  claimEmail, codeFromBytes, internationalPhone, isOwnWebsite, normalizeCode, osmHistoryUrl, parseProfile, publicProfile, websiteSince, type OsmVersion,
} from "./core"

const v = (version: number, timestamp: string, website?: string, visible = true): OsmVersion => ({ version, timestamp, visible, tags: website ? { website } : {} })

test("websiteSince: the clock restarts when the address changes", () => {
  const same = [v(1, "2020-01-01T00:00:00Z", "http://www.a.de"), v(2, "2024-01-01T00:00:00Z", "https://a.de/kontakt")]
  assert.equal(websiteSince(same, "https://a.de"), Date.parse("2020-01-01T00:00:00Z"))
  // Somebody swapped in their own site and later swapped it back: only the last stretch counts.
  const swapped = [v(1, "2020-01-01T00:00:00Z", "https://a.de"), v(2, "2026-12-01T00:00:00Z", "https://evil.de"), v(3, "2026-12-20T00:00:00Z", "https://a.de")]
  assert.equal(websiteSince(swapped, "https://a.de"), Date.parse("2026-12-20T00:00:00Z"))
  assert.equal(websiteSince([...swapped].reverse(), "https://evil.de"), null)
  assert.equal(websiteSince([v(1, "2020-01-01T00:00:00Z", "https://a.de", false)], "https://a.de"), null)
  assert.equal(websiteSince([], "https://a.de"), null)
})

test("osmHistoryUrl accepts OpenStreetMap objects only", () => {
  assert.equal(osmHistoryUrl("https://www.openstreetmap.org/way/12"), "https://api.openstreetmap.org/api/0.6/way/12/history.json")
  assert.equal(osmHistoryUrl("https://www.openstreetmap.org/way/12/../../x"), null)
  assert.equal(osmHistoryUrl("https://evil.de/node/1"), null)
})

test("isOwnWebsite rejects portals and mail providers", () => {
  assert.equal(isOwnWebsite("https://baeckerei-muster.de"), true)
  for (const u of ["https://muster.de/index.php", "https://muster.de/de/", "muster.de"]) assert.equal(isOwnWebsite(u), true, u)
  for (const u of ["https://www.rossmann.de/de/filialen/mirabellenstr--2.html", "https://de.babor.com/institute/kosmetik"]) assert.equal(isOwnWebsite(u), false, u)
  for (const u of ["https://www.facebook.com/baeckerei", "https://gmx.de", "https://muster.business.site", "localhost", null]) assert.equal(isOwnWebsite(u), false, String(u))
})

test("claimEmail: own domain first, a single foreign address is fine, several are not", () => {
  assert.equal(claimEmail("agentur@web.de chef@muster.de info@muster.de", "https://www.muster.de"), "info@muster.de")
  assert.equal(claimEmail("Mail: muster (at) gmx.de", "https://muster.de"), "muster@gmx.de")
  assert.equal(claimEmail("muster@gmx.de design@agentur.de", "https://muster.de"), null)
  assert.equal(claimEmail("info@nichtmuster.de a@b.de", "https://muster.de"), null)
  assert.equal(claimEmail("logo@2x.png datenschutz@amt.de", "https://muster.de"), null)
})

test("codes are readable and compare loosely", () => {
  const c = codeFromBytes(new Uint8Array([0, 31, 200, 255, 9, 77, 140, 3]))
  assert.match(c, /^[A-HJKMNP-Z2-9]{8}$/)
  assert.equal(normalizeCode(` ${c.slice(0, 4).toLowerCase()}-${c.slice(4)} `), c)
})

test("internationalPhone", () => {
  assert.equal(internationalPhone("03394 / 12 34 56"), "+493394123456")
  assert.equal(internationalPhone("+49 (0) 3394 123456"), "+493394123456")
  assert.equal(internationalPhone("0049 3394 123456"), "+493394123456")
  assert.equal(internationalPhone("auf Anfrage"), null)
  assert.equal(internationalPhone("12"), null)
})

const hours = { monday: { open: "09:00", close: "17:00" }, sunday: { open: "", close: "", closed: true } }
const ctx = { category: "unternehmen", business_category: "handwerk", place_ags: "12068468", latitude: 53.1, longitude: 12.4, picture: "https://x/p", banner: null } as const

test("parseProfile checks what the owner typed", () => {
  const ok = parseProfile({ name: " Muster ", phone: "03394 123456", website: "muster.de", opening_hours: hours, extra: 1 })
  assert.ok(ok.ok)
  assert.deepEqual({ ...ok.value, opening_hours: null }, { name: "Muster", about: null, address: null, phone: "+493394123456", website: "https://muster.de/", opening_hours: null })
  assert.equal(parseProfile({ name: "" }).ok, false)
  assert.equal(parseProfile({ name: "Muster", phone: "abc" }).ok, false)
  assert.equal(parseProfile({ name: "Muster", website: "javascript:alert(1)" }).ok, false)
  assert.equal(parseProfile({ name: "Muster", opening_hours: { monday: { open: "9", close: "17:00" } } }).ok, false)
})

test("publicProfile contains only what was ticked", () => {
  const p = { name: "Muster", about: "Text", address: "Weg 1", phone: "+493394123456", website: "https://muster.de/", opening_hours: null }
  assert.deepEqual(publicProfile(p, [], ctx), { name: "Muster", category: "unternehmen", business_category: "handwerk", place_ags: "12068468" })
  const some = publicProfile(p, ["address", "images", "email"], ctx)
  assert.equal(some.latitude, 53.1)
  assert.equal(some.picture, "https://x/p")
  assert.equal("phone" in some || "about" in some || "website" in some, false)
})
