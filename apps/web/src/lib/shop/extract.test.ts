import { test } from "node:test";
import assert from "node:assert/strict";
import {
  businessFromJsonLd, detectPlatform, fromShopifyProducts, fromWooProducts, jsonLdBlocks,
  mailtoAddresses, productFromOpenGraph, productsFromJsonLd,
} from "./extract";

const LD_PAGE = `<html><head>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
  {"@type":"WebSite","name":"Seite"},
  {"@type":"LocalBusiness","name":"Holzwerk Röbel","telephone":"+49 39931 1234","email":"mailto:info@holzwerk.de",
   "address":{"streetAddress":"Straße der Deutschen Einheit 1","postalCode":"17207","addressLocality":"Röbel/Müritz"},
   "openingHoursSpecification":[{"dayOfWeek":["https://schema.org/Monday","https://schema.org/Tuesday"],"opens":"09:00","closes":"17:00"}]},
  {"@type":"Product","name":"Stadtmodell Röbel","description":"<p>3D-Druck &amp; Eichenrahmen</p>","image":["/img/a.jpg","https://cdn.x.de/b.jpg"],
   "offers":[{"@type":"Offer","name":"20 cm","price":"89.00","priceCurrency":"EUR"},{"@type":"Offer","name":"30 cm","price":"149","priceCurrency":"EUR"}]}
]}</script>
<script type="application/ld+json">{ broken json </script>
</head><body><a href="mailto:Info@Holzwerk.de">Mail</a></body></html>`;

test("JSON-LD: products with variants and absolute images, broken blocks skipped", () => {
  const blocks = jsonLdBlocks(LD_PAGE);
  assert.equal(blocks.length, 1);
  const [p] = productsFromJsonLd(blocks, "https://holzwerk.de/shop/");
  assert.equal(p.title, "Stadtmodell Röbel");
  assert.equal(p.description, "3D-Druck & Eichenrahmen");
  assert.equal(p.priceEuro, 89);
  assert.deepEqual(p.variants, [{ name: "20 cm", priceEuro: 89 }, { name: "30 cm", priceEuro: 149 }]);
  assert.deepEqual(p.images, ["https://holzwerk.de/img/a.jpg", "https://cdn.x.de/b.jpg"]);
});

test("JSON-LD: business data", () => {
  const b = businessFromJsonLd(jsonLdBlocks(LD_PAGE), "https://holzwerk.de/");
  assert.equal(b?.name, "Holzwerk Röbel");
  assert.equal(b?.email, "info@holzwerk.de");
  assert.equal(b?.address, "Straße der Deutschen Einheit 1, 17207 Röbel/Müritz");
  assert.deepEqual(b?.openingHours, ["Monday, Tuesday 09:00–17:00"]);
});

test("Shopify products.json", () => {
  const out = fromShopifyProducts({
    products: [
      { title: "Tasse", body_html: "<b>Handgemacht</b>", handle: "tasse", images: [{ src: "//cdn.shopify.com/t.jpg" }],
        variants: [{ title: "Default Title", price: "18.50" }] },
      { title: "Shirt", handle: "shirt", variants: [{ title: "M", price: "25.00" }, { title: "L", price: "27.00" }] },
    ],
  }, "https://laden.de");
  assert.equal(out[0].priceEuro, 18.5);
  assert.deepEqual(out[0].variants, []);
  assert.deepEqual(out[0].images, ["https://cdn.shopify.com/t.jpg"]);
  assert.equal(out[0].url, "https://laden.de/products/tasse");
  assert.equal(out[1].priceEuro, 25);
  assert.equal(out[1].variants.length, 2);
});

test("WooCommerce Store API uses minor units", () => {
  const [p] = fromWooProducts([{ name: "Honig", prices: { price: "750", currency_code: "EUR", currency_minor_unit: 2 }, short_description: "Aus Röbel" }], "https://imker.de");
  assert.equal(p.priceEuro, 7.5);
  assert.equal(p.description, "Aus Röbel");
});

test("OpenGraph product fallback and German price format", () => {
  const html = `<meta property="og:type" content="product"><meta property="og:title" content="Bank aus Eiche">
    <meta property="product:price:amount" content="1.249,00"><meta property="og:image" content="/bank.jpg">`;
  const p = productFromOpenGraph(html, "https://tischler.de/bank");
  assert.equal(p?.priceEuro, 1249);
  assert.deepEqual(p?.images, ["https://tischler.de/bank.jpg"]);
  assert.equal(productFromOpenGraph(`<meta property="og:title" content="Über uns">`, "https://x.de"), null);
});

test("platform detection and mailto", () => {
  assert.equal(detectPlatform("https://calendly.com/anna/training", ""), "calendly");
  assert.equal(detectPlatform("https://laden.de", `<script src="https://cdn.shopify.com/s/x.js">`), "shopify");
  assert.equal(detectPlatform("https://imker.de", `/wp-content/plugins/woocommerce/x.css`), "woocommerce");
  assert.equal(detectPlatform("https://x.de", "<html>"), "website");
  assert.deepEqual(mailtoAddresses(LD_PAGE), ["info@holzwerk.de"]);
});

test("Impressum e-mails: mailto, entities and spam-protected spellings", async () => {
  const { impressumEmails, chooseImpressumEmail } = await import("./extract");
  const html = `<h1>Impressum</h1><p>Holzwerk Röbel, Inhaber Max Muster</p>
    <p>E-Mail: info (at) holzwerk-roebel (punkt) de</p>
    <p>Webdesign: <a href="mailto:hallo@agentur.de">Agentur</a></p>
    <p>Kontakt: kontakt&#64;holzwerk-roebel.de.</p><p>Alt: max [at] gmail [dot] com</p>`;
  const emails = impressumEmails(html);
  assert.ok(emails.includes("info@holzwerk-roebel.de"), emails.join());
  assert.ok(emails.includes("kontakt@holzwerk-roebel.de"));
  assert.ok(emails.includes("hallo@agentur.de"));
  assert.ok(emails.includes("max@gmail.com"));
  assert.match(chooseImpressumEmail(emails, "www.holzwerk-roebel.de")!, /@holzwerk-roebel\.de$/);
  assert.equal(chooseImpressumEmail(["inhaber@gmail.com"], "laden.de"), "inhaber@gmail.com");
  assert.equal(chooseImpressumEmail([], "laden.de"), null);
});
