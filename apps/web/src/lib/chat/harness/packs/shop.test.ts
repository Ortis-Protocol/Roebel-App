import { test } from "node:test";
import assert from "node:assert/strict";
import { isOwnedUrl, ownedDomains, saleLabel } from "./shop";

test("owned domains come from website and a non-freemail contact address", () => {
  assert.deepEqual(ownedDomains({ website_url: "https://www.holzwerk-roebel.de/shop", contact_email: "info@holzwerk-roebel.de" }), ["holzwerk-roebel.de"]);
  assert.deepEqual(ownedDomains({ website_url: "laden.de", contact_email: "max@gmail.com" }), ["laden.de"]);
  assert.deepEqual(ownedDomains({ website_url: null, contact_email: "kontakt@web.de" }), []);
});

test("pictures only from the org's own domain (Shopify CDN only for its own shop)", () => {
  const owned = ["laden.de"];
  assert.equal(isOwnedUrl("https://img.laden.de/a.jpg", owned), true);
  assert.equal(isOwnedUrl("https://fremd.de/a.jpg", owned), false);
  assert.equal(isOwnedUrl("https://cdn.shopify.com/a.jpg", owned), false);
  assert.equal(isOwnedUrl("https://cdn.shopify.com/a.jpg", owned, ["www.laden.de"]), true);
  assert.equal(isOwnedUrl("https://cdn.shopify.com/a.jpg", owned, ["fremd.de"]), false);
});

test("sale label states fee honestly, never 'kostenlos'", () => {
  assert.equal(saleLabel({ sell: true, sellingAllowed: true, paymentsReady: true }), "Kartenzahlung, 2 % + 0,10 € je Verkauf plus Stripe-Kartengebühr, keine Monatsgebühr");
  assert.match(saleLabel({ sell: true, sellingAllowed: true, paymentsReady: false }), /sobald Zahlungen/);
  assert.match(saleLabel({ sell: true, sellingAllowed: false, paymentsReady: true }), /nicht freigeschaltet/);
  for (const s of [true, false]) assert.doesNotMatch(saleLabel({ sell: s, sellingAllowed: s, paymentsReady: s }), /kostenlos/i);
});
