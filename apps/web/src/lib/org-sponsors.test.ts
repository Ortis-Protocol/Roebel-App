import { test } from "node:test";
import assert from "node:assert/strict";
import { initials, normalizeWebsite, parseSponsor, validOrder } from "./org-sponsors";

const ORG = "11111111-1111-4111-8111-111111111111";
const BIZ = "22222222-2222-4222-8222-222222222222";

test("normalizeWebsite makes https and refuses junk", () => {
  assert.equal(normalizeWebsite("baeckerei-mueller.de"), "https://baeckerei-mueller.de/");
  assert.equal(normalizeWebsite("http://example.de/x"), "https://example.de/x");
  assert.equal(normalizeWebsite(""), null);
  assert.equal(normalizeWebsite("nicht eine url"), undefined);
  assert.equal(normalizeWebsite("https://user:pw@example.de"), undefined);
  assert.equal(normalizeWebsite("localhost"), undefined);
});

test("parseSponsor needs a linked account or a name", () => {
  assert.deepEqual(parseSponsor({ name: "  Bäckerei   Müller ", website_url: "mueller.de", perk: " 10 % für Mitglieder " }, ORG),
    { ok: true, value: { sponsor_account_id: null, name: "Bäckerei Müller", website_url: "https://mueller.de/", perk: "10 % für Mitglieder" } });
  const linked = parseSponsor({ sponsor_account_id: BIZ }, ORG);
  assert.ok(linked.ok && linked.value.sponsor_account_id === BIZ && linked.value.name === null);
  assert.equal(parseSponsor({}, ORG).ok, false);
  assert.equal(parseSponsor({ sponsor_account_id: ORG }, ORG).ok, false);
  assert.equal(parseSponsor({ name: "X", website_url: "kaputt url" }, ORG).ok, false);
  assert.equal(parseSponsor({ name: "X", perk: "x".repeat(141) }, ORG).ok, false);
});

test("validOrder accepts only a permutation of the current ids", () => {
  assert.deepEqual(validOrder(["b", "a"], ["a", "b"]), ["b", "a"]);
  assert.equal(validOrder(["a"], ["a", "b"]), null);
  assert.equal(validOrder(["a", "a"], ["a", "b"]), null);
  assert.equal(validOrder(["a", "c"], ["a", "b"]), null);
  assert.equal(validOrder("a,b", ["a", "b"]), null);
});

test("initials", () => {
  assert.equal(initials("Bäckerei Müller"), "BM");
  assert.equal(initials("ÖKO-Hof"), "Ö");
  assert.equal(initials("„Zum Anker“ Gaststätte"), "ZA");
  assert.equal(initials("   "), "?");
});
