import { test } from "node:test";
import assert from "node:assert/strict";
import { isOwnedUrl, saleLabel } from "./shop";
import { codeHash, codeMatches, isBusinessSite, maskEmail, newCode, ownerKey } from "../../../shop/verify";

test("owner keys: registrable domain, full host on shared platforms; no freemail/social", () => {
  assert.equal(ownerKey("www.shop.holzwerk-roebel.de"), "holzwerk-roebel.de");
  assert.equal(ownerKey("holzwerk.myshopify.com"), "holzwerk.myshopify.com");
  assert.equal(isBusinessSite("www.instagram.com"), false);
  assert.equal(isBusinessSite("gmail.com"), false);
  assert.equal(isBusinessSite("myshopify.com"), false);
  assert.equal(isBusinessSite("holzwerk.myshopify.com"), true);
  assert.equal(isBusinessSite("laden.de"), true);
});

test("codes: HMAC match, wrong code, wrong id, malformed", () => {
  const key = "test-secret";
  const h = codeHash("id-1", "123456", key);
  assert.equal(codeMatches("id-1", "123456", h, key), true);
  assert.equal(codeMatches("id-1", "123457", h, key), false);
  assert.equal(codeMatches("id-2", "123456", h, key), false);
  assert.equal(codeMatches("id-1", "12345", h, key), false);
  assert.equal(codeMatches("id-1", "123456", null, key), false);
  assert.match(newCode(), /^\d{6}$/);
  assert.equal(maskEmail("info@laden.de"), "i•••@laden.de");
});

test("pictures only from the org's own domain (Shopify CDN only for its own shop)", () => {
  const owned = ["laden.de"];
  assert.equal(isOwnedUrl("https://img.laden.de/a.jpg", owned), true);
  assert.equal(isOwnedUrl("https://fremd.de/a.jpg", owned), false);
  assert.equal(isOwnedUrl("https://cdn.shopify.com/a.jpg", owned), false);
  assert.equal(isOwnedUrl("https://cdn.shopify.com/a.jpg", owned, ["www.laden.de"]), true);
  assert.equal(isOwnedUrl("https://anderer.myshopify.com/a.jpg", ["laden.myshopify.com"]), false);
  assert.equal(isOwnedUrl("https://cdn.shopify.com/a.jpg", owned, ["fremd.de"]), false);
});

test("sale label states fee honestly, never 'kostenlos'", () => {
  assert.equal(saleLabel({ sell: true, sellingAllowed: true, paymentsReady: true }), "Kartenzahlung, 2 % + 0,10 € je Verkauf plus Stripe-Kartengebühr, keine Monatsgebühr");
  assert.match(saleLabel({ sell: true, sellingAllowed: true, paymentsReady: false }), /sobald Zahlungen/);
  assert.match(saleLabel({ sell: true, sellingAllowed: false, paymentsReady: true }), /nicht freigeschaltet/);
  for (const s of [true, false]) assert.doesNotMatch(saleLabel({ sell: s, sellingAllowed: s, paymentsReady: s }), /kostenlos/i);
});
