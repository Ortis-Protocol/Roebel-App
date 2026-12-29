import { test } from "node:test";
import assert from "node:assert/strict";
import { planRefresh, toVenue, overpassQuery, type OsmVenue, type StoredVenue } from "./osm";

const shop = (id: number, name = `Laden ${id}`): OsmVenue =>
  toVenue({ type: "node", id, lat: 53.1, lon: 12.4, tags: { name, shop: "bakery" } }, "Wittstock/Dosse")!;
const stored = (v: OsmVenue, over: Partial<StoredVenue> = {}): StoredVenue => ({
  ...v.fields, table: v.table, id: `row-${v.source_url}`, source_url: v.source_url, status: "seeded", account_id: null, owner_wallet_address: null, ...over,
});
const many = (n: number) => Array.from({ length: n }, (_, i) => shop(i + 1));

test("toVenue sorts gastronomy and shops into their tables with our own description", () => {
  const cafe = toVenue({ type: "way", id: 36, center: { lat: 1, lon: 2 }, tags: { name: "Café Süß", amenity: "cafe", cuisine: "cake;unknown", website: "example.org" } }, "Wittstock/Dosse")!;
  assert.equal(cafe.table, "restaurants");
  assert.equal(cafe.slug, "wittstock-cafe-suess-w10");
  assert.equal(cafe.fields.description, "Café in Wittstock/Dosse: Kuchen.");
  assert.equal(cafe.fields.website_url, "https://example.org/");
  assert.equal(shop(1).fields.category, "einzelhandel");
  assert.equal(toVenue({ type: "node", id: 1, lat: 1, lon: 1, tags: { name: "Rezeption", amenity: "reception_desk", shop: "yes" } }, "X"), null);
});

test("an unchanged place needs no writes", () => {
  const v = many(5);
  assert.deepEqual(planRefresh(v, v.map((x) => stored(x))), { insert: [], update: [], remove: [], blocked: null });
});

test("adds, updates and removes by OSM id", () => {
  const v = many(10);
  const plan = planRefresh([...v.slice(1, 9), shop(10, "Neuer Name"), shop(11)], v.map((x) => stored(x)));
  assert.equal(plan.blocked, null);
  assert.deepEqual(plan.insert.map((x) => x.source_url), [shop(11).source_url]);
  assert.deepEqual(plan.update.map((x) => x.fields.name), ["Neuer Name"]);
  assert.deepEqual(plan.remove.map((x) => x.id), [stored(v[0]).id]);
});

test("claimed or published rows are never updated, removed or duplicated", () => {
  const v = many(3);
  for (const over of [{ status: "published" }, { account_id: "a" }, { owner_wallet_address: "0x1" }]) {
    const plan = planRefresh([shop(1, "Anders"), v[1]], [stored(v[0], over), stored(v[1]), stored(v[2], over)]);
    assert.deepEqual(plan, { insert: [], update: [], remove: [], blocked: null });
  }
});

test("a claimed restaurant is not added again as a business", () => {
  const v = shop(1);
  assert.equal(planRefresh([v], [stored(v, { table: "restaurants", account_id: "a" })]).insert.length, 0);
});

test("the cap allows a fifth and blocks more", () => {
  const v = many(10);
  const rows = v.map((x) => stored(x));
  assert.equal(planRefresh(v.slice(2), rows).blocked, null);
  assert.match(planRefresh(v.slice(3), rows).blocked!, /3 of 10/);
  assert.ok(planRefresh([], rows).blocked);
  assert.ok(planRefresh([], []).blocked);
});

test("overpassQuery refuses anything but an AGS", () => {
  assert.throws(() => overpassQuery('1"];'));
});

test("an entry the business had removed is not created again", () => {
  const v = many(3);
  const plan = planRefresh(v, [], new Set([v[1].source_url]));
  assert.deepEqual(plan.insert.map((x) => x.source_url), [v[0].source_url, v[2].source_url]);
});
