import { test } from "node:test"
import assert from "node:assert/strict"
import type { SupabaseClient } from "@supabase/supabase-js"
import { cleanFields, VenueError } from "./core"
import {
  assertNotListing, boostDeal, createBusiness, createListing, createRow, deleteEvent, deleteRow, updateEvent, updateListing, linkBusiness, reorderRows, restaurantForAccount, updateBusiness, updateRow,
} from "./service"

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const OWNER = "0x" + "a".repeat(40), MEMBER = "0x" + "b".repeat(40), STRANGER = "0x" + "c".repeat(40)
const ORG = id(1), OTHER_ORG = id(2), REST = id(10), OTHER_REST = id(11), CAT = id(20), OTHER_CAT = id(21), ITEM = id(30)
const BIZ = id(40), OLD_BIZ = id(41), SEEDED = id(42), DEAL = id(50), SPECIAL = id(60), SCAT = id(61), SITEM = id(62)

const EVENT = id(70), LOOSE_EVENT = id(71), OWN = id(80), SHOP = id(81), LEFT = id(82)

type R = Record<string, unknown>
function fakeDb() {
  const t: Record<string, R[]> = {
    accounts: [{ id: ORG, name: "Café", account_type: "organisation" }, { id: OTHER_ORG, name: "Neu", account_type: "organisation" }],
    account_owners: [
      { account_id: ORG, wallet_address: OWNER, role: "owner" }, { account_id: ORG, wallet_address: MEMBER, role: "member" },
      { account_id: OTHER_ORG, wallet_address: OWNER, role: "admin" }, { account_id: OTHER_ORG, wallet_address: STRANGER, role: "owner" },
    ],
    restaurants: [{ id: REST, account_id: ORG, status: "published" }, { id: OTHER_REST, account_id: null, status: "seeded", source_url: "x" }],
    menu_categories: [{ id: CAT, restaurant_id: REST, name: "Suppen", sort_order: 3 }, { id: OTHER_CAT, restaurant_id: OTHER_REST, name: "Fremd" }],
    menu_items: [{ id: ITEM, restaurant_id: REST, category_id: CAT, name: "Soljanka", price: 5, sort_order: 0, image_url: "https://a/1.jpg", image_thumb_url: "https://a/t.jpg" }],
    menu_item_sides: [], menu_item_variants: [],
    special_menus: [{ id: SPECIAL, restaurant_id: REST, name: "Mittagstisch" }],
    special_menu_categories: [{ id: SCAT, special_menu_id: SPECIAL, name: "Montag" }],
    special_menu_items: [{ id: SITEM, special_menu_id: SPECIAL, category_id: SCAT, name: "Fisch" }],
    businesses: [
      { id: BIZ, account_id: ORG, owner_wallet_address: STRANGER, status: "published" },
      { id: OLD_BIZ, account_id: null, owner_wallet_address: OWNER, status: "published" },
      { id: SEEDED, account_id: null, owner_wallet_address: null, status: "seeded", source_url: "https://osm" },
    ],
    events: [
      { id: EVENT, account_id: ORG, title: "Fest", status: "approved", is_popular: true },
      { id: LOOSE_EVENT, account_id: null, title: "Ohne", status: "approved" },
    ],
    marketplace_listings: [
      { id: OWN, account_id: null, seller_wallet_address: MEMBER, title: "Rad", price: 5, status: "active", sale_enabled: false },
      { id: SHOP, account_id: ORG, seller_wallet_address: MEMBER, title: "Honig", price: 7, status: "active" },
      { id: LEFT, account_id: ORG, seller_wallet_address: STRANGER, title: "Alt", price: 7, status: "active" },
    ],
    business_deals: [{ id: DEAL, business_id: BIZ, title: "2 für 1", status: "active" }],
  }
  const from = (name: string) => {
    const filters: ((r: R) => boolean)[] = []
    let op: "read" | "insert" | "update" | "delete" = "read", values: R = {}, order: [string, boolean] | null = null, max = Infinity
    const run = (single: boolean) => {
      let rows = t[name].filter((r) => filters.every((f) => f(r)))
      if (op === "insert") { const row = { id: id(900 + t[name].length), ...values }; t[name].push(row); rows = [row] }
      if (op === "update") rows.forEach((r) => Object.assign(r, values))
      if (op === "delete") t[name] = t[name].filter((r) => !rows.includes(r))
      if (order) { const [c, asc] = order; rows = [...rows].sort((a, b) => (Number(a[c] ?? 0) - Number(b[c] ?? 0)) * (asc ? 1 : -1)) }
      return { data: single ? (rows[0] ?? null) : rows.slice(0, max), error: null }
    }
    const q = {
      select: () => q, insert: (v: R) => { op = "insert"; values = v; return q }, update: (v: R) => { op = "update"; values = v; return q },
      delete: () => { op = "delete"; return q },
      eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q },
      is: (c: string, v: unknown) => { filters.push((r) => (r[c] ?? null) === v); return q },
      ilike: (c: string, v: string) => { filters.push((r) => String(r[c]).toLowerCase() === v.toLowerCase()); return q },
      order: (c: string, o: { ascending: boolean }) => { order = [c, o.ascending]; return q },
      limit: (n: number) => { max = n; return q },
      single: async () => run(true), maybeSingle: async () => run(true),
      then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run(false)).then(ok, no),
    }
    return q
  }
  return { t, db: { from } as unknown as SupabaseClient }
}
const as = (wallet: string) => ({ admin: false as const, wallet })
const refused = (code: string) => (e: unknown) => e instanceof VenueError && e.code === code

test("only owners and admins of the organisation change its menu", async () => {
  const { db, t } = fakeDb()
  for (const who of [MEMBER, STRANGER]) {
    await assert.rejects(createRow(db, as(who), "category", REST, { name: "X" }), refused("FORBIDDEN"))
    await assert.rejects(updateRow(db, as(who), "item", ITEM, { price: 1 }), refused("FORBIDDEN"))
    await assert.rejects(deleteRow(db, as(who), "special_item", SITEM), refused("FORBIDDEN"))
    await assert.rejects(createRow(db, as(who), "side", ITEM, { name: "X" }), refused("FORBIDDEN"))
    await assert.rejects(boostDeal(db, as(who), DEAL, true), refused("FORBIDDEN"))
  }
  assert.equal(t.menu_items[0].price, 5)
  await updateRow(db, as(OWNER), "item", ITEM, { price: 6 })
  assert.equal(t.menu_items[0].price, 6)
  await updateRow(db, { admin: true }, "special_item", SITEM, { name: "Lachs" })
  assert.equal(t.special_menu_items[0].name, "Lachs")
  await deleteRow(db, as(OWNER), "special_item", SITEM)
  assert.equal(t.special_menu_items.length, 0)
})

test("a restaurant without an organisation belongs to nobody but the administrators", async () => {
  const { db } = fakeDb()
  await assert.rejects(createRow(db, as(OWNER), "category", OTHER_REST, { name: "X" }), refused("FORBIDDEN"))
})

test("a dish never moves to another restaurant or its categories", async () => {
  const { db, t } = fakeDb()
  await assert.rejects(updateRow(db, as(OWNER), "item", ITEM, { category_id: OTHER_CAT }), refused("FORBIDDEN"))
  await assert.rejects(createRow(db, as(OWNER), "item", REST, { name: "X", price: 1, category_id: OTHER_CAT }), refused("FORBIDDEN"))
  await updateRow(db, as(OWNER), "item", ITEM, { name: "Neu", restaurant_id: OTHER_REST, id: id(99) })
  assert.equal(t.menu_items[0].restaurant_id, REST)
  assert.equal(t.menu_items[0].id, ITEM)
  await reorderRows(db, as(OWNER), "category", REST, [OTHER_CAT, CAT])
  assert.equal(t.menu_categories[1].sort_order, undefined)
  assert.equal(t.menu_categories[0].sort_order, 1)
})

test("a new row goes to the end, a new photo drops the old thumbnail", async () => {
  const { db, t } = fakeDb()
  assert.equal((await createRow(db, as(OWNER), "category", REST, { name: "Fisch" })).sort_order, 4)
  await updateRow(db, as(OWNER), "item", ITEM, { image_url: "https://a/1.jpg" })
  assert.equal(t.menu_items[0].image_thumb_url, "https://a/t.jpg")
  await updateRow(db, as(OWNER), "item", ITEM, { image_url: "https://a/2.jpg" })
  assert.equal(t.menu_items[0].image_thumb_url, null)
})

test("businesses: the organisation decides, the founder's wallet only while none is linked", async () => {
  const { db, t } = fakeDb()
  await assert.rejects(updateBusiness(db, as(STRANGER), BIZ, { name: "X" }), refused("FORBIDDEN"))
  await updateBusiness(db, as(OWNER), BIZ, { name: "Neu" })
  await updateBusiness(db, as(OWNER), OLD_BIZ, { name: "Alt" })
  await assert.rejects(updateBusiness(db, as(STRANGER), OLD_BIZ, { name: "X" }), refused("FORBIDDEN"))
  await assert.rejects(updateBusiness(db, as(OWNER), SEEDED, { name: "X" }), refused("LISTING"))
  await assert.rejects(updateBusiness(db, { admin: true }, SEEDED, { name: "X" }), refused("LISTING"))
  await assert.rejects(assertNotListing(db, "restaurants", OTHER_REST), refused("LISTING"))
  await assert.rejects(linkBusiness(db, STRANGER, OLD_BIZ, OTHER_ORG), refused("FORBIDDEN"))
  await assert.rejects(linkBusiness(db, MEMBER, OLD_BIZ, ORG), refused("FORBIDDEN"))
  await linkBusiness(db, OWNER, OLD_BIZ, ORG)
  assert.equal(t.businesses[1].account_id, ORG)
})

test("a request cannot publish itself, name another owner or raise its counters", async () => {
  const { db } = fakeDb()
  const b = await createBusiness(db, STRANGER, { name: "Bäcker", status: "published", owner_wallet_address: OWNER, is_featured: true, place_ags: "1" })
  assert.equal(b.status, "pending")
  assert.equal(b.owner_wallet_address, STRANGER)
  assert.equal(b.is_featured, undefined)
  assert.equal(b.place_ags, undefined)
  assert.match(String(b.slug), /^baecker-/)
  await assert.rejects(createBusiness(db, STRANGER, { name: "X" }, ORG), refused("FORBIDDEN"))
  const deal = await updateRow(db, as(OWNER), "deal", DEAL, { status: "paused", views_count: 999, is_boosted: true })
  assert.deepEqual([deal.is_active, deal.views_count, deal.is_boosted], [false, undefined, undefined])
})

test("restaurantForAccount returns the existing one and creates a pending one otherwise", async () => {
  const { db, t } = fakeDb()
  assert.equal((await restaurantForAccount(db, as(OWNER), ORG)).id, REST)
  await assert.rejects(restaurantForAccount(db, as(MEMBER), ORG), refused("FORBIDDEN"))
  const r = await restaurantForAccount(db, as(STRANGER), OTHER_ORG, { phone: "123", status: "published" })
  assert.deepEqual([r.name, r.phone, r.status, r.account_id], ["Neu", "123", "pending", OTHER_ORG])
  assert.equal((await restaurantForAccount(db, as(STRANGER), OTHER_ORG)).id, r.id)
  assert.equal(t.restaurants.length, 3)
})

test("cleanFields refuses wrong values and accepts what people type", () => {
  assert.throws(() => cleanFields("item", { name: "X", price: -1 }, "create"), refused("BAD_FIELD"))
  assert.throws(() => cleanFields("item", { name: "X" }, "create"), refused("MISSING_FIELD"))
  assert.throws(() => cleanFields("item", { image_url: "http://a/b.jpg" }, "update"), refused("BAD_FIELD"))
  assert.throws(() => cleanFields("business", { website_url: "javascript:alert(1)" }, "update"), refused("BAD_FIELD"))
  assert.throws(() => cleanFields("item", { restaurant_id: "x" }, "update"), refused("NOTHING_TO_SAVE"))
  assert.equal(cleanFields("business", { website_url: "www.cafe-roebel.de " }, "update").website_url, "www.cafe-roebel.de")
  assert.equal(cleanFields("deal", { media_urls: [] }, "update").image_url, null)
  assert.equal(cleanFields("deal", { media_urls: ["https://a/1.jpg"] }, "update").image_url, "https://a/1.jpg")
  assert.equal(cleanFields("special_menu", { price: null, end_date: "" }, "update").end_date, null)
})

test("only owners and admins of the organisation change or delete its event, and it goes back to review", async () => {
  const { db, t } = fakeDb()
  for (const who of [MEMBER, STRANGER]) {
    await assert.rejects(updateEvent(db, as(who), EVENT, { title: "X" }), refused("FORBIDDEN"))
    await assert.rejects(deleteEvent(db, as(who), EVENT), refused("FORBIDDEN"))
  }
  await assert.rejects(deleteEvent(db, as(OWNER), LOOSE_EVENT), refused("FORBIDDEN"))
  await updateEvent(db, as(OWNER), EVENT, { title: "Sommerfest", time: "19:30", status: "approved", is_popular: false, account_id: OTHER_ORG })
  assert.deepEqual([t.events[0].title, t.events[0].status, t.events[0].is_popular, t.events[0].account_id], ["Sommerfest", "pending", true, ORG])
  await assert.rejects(updateEvent(db, as(OWNER), EVENT, { time: "25:00" }), refused("BAD_FIELD"))
  await deleteEvent(db, as(OWNER), EVENT)
  await deleteEvent(db, { admin: true }, LOOSE_EVENT)
  assert.equal(t.events.length, 0)
})

test("a listing is changed by its seller or the organisation's owners and admins", async () => {
  const { db, t } = fakeDb()
  await assert.rejects(updateListing(db, as(STRANGER), OWN, { price: 0 }), refused("FORBIDDEN"))
  await assert.rejects(updateListing(db, as(STRANGER), SHOP, { price: 0 }), refused("FORBIDDEN"))
  // A seller who is no longer in the organisation has lost its listings.
  await assert.rejects(updateListing(db, as(STRANGER), LEFT, { price: 0 }), refused("FORBIDDEN"))
  await updateListing(db, as(MEMBER), OWN, { status: "deleted", sale_enabled: true, seller_wallet_address: STRANGER })
  assert.deepEqual([t.marketplace_listings[0].status, t.marketplace_listings[0].sale_enabled, t.marketplace_listings[0].seller_wallet_address], ["deleted", false, MEMBER])
  await updateListing(db, as(MEMBER), SHOP, { price: 8 })
  await updateListing(db, as(OWNER), LEFT, { price: 9 })
  assert.equal(t.marketplace_listings[2].price, 9)
})

test("a new listing belongs to the signer, and to an organisation only when they are in it", async () => {
  const { db } = fakeDb()
  const fields = { title: "Stuhl", price: 10, price_type: "fixed", category: "moebel", status: "deleted", seller_wallet_address: STRANGER, place_ags: "13070064" }
  const row = await createListing(db, MEMBER, fields)
  assert.deepEqual([row.seller_wallet_address, row.status, row.place_ags], [MEMBER, "active", "13070064"])
  assert.equal((await createListing(db, MEMBER, fields, ORG)).account_id, ORG)
  await assert.rejects(createListing(db, STRANGER, fields, ORG), refused("FORBIDDEN"))
})
