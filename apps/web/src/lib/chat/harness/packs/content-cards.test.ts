import { test } from "node:test";
import assert from "node:assert/strict";
import { cardRefOf, contentCardDeps, groupRefs, showCards } from "./content-cards";
import type { ChatPart } from "../../types";
import type { HarnessContext } from "../types";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const url = (path: string) => `https://www.roebel.app/app/${path}`;

function ctxWith(partTypes: string[] | null, tenantId = "roebel") {
  const parts: ChatPart[] = [];
  const ctx = { tenant: { id: tenantId }, turn: { partTypes }, emitPart: (p: ChatPart) => parts.push(p) } as unknown as HarnessContext;
  return { ctx, parts };
}

test("only offered to apps that render the cards, and only for Röbel", () => {
  assert.equal(showCards.available!(ctxWith(["cards"]).ctx), true);
  assert.equal(showCards.available!(ctxWith(["schedule", "live_card"]).ctx), false);
  assert.equal(showCards.available!(ctxWith(null).ctx), false);
  assert.equal(showCards.available!(ctxWith(["cards"], "ags:13071000").ctx), false);
});

test("urls become card refs; pages without a card do not", () => {
  assert.deepEqual(cardRefOf(url(`events/${A}`)), { kind: "events", ref: A });
  assert.deepEqual(cardRefOf(url("news/sommerfest?x=1")), { kind: "news", ref: "sommerfest" });
  assert.equal(cardRefOf(url("events/keine-id")), null);
  assert.equal(cardRefOf(url(`blog/${A}`)), null);
  assert.equal(cardRefOf("https://example.com"), null);
});

test("refs are grouped by kind, in order, once each", () => {
  const g = groupRefs([url(`events/${B}`), url("orgs/chor"), url(`events/${A}`), url(`events/${B}`)]);
  assert.deepEqual([...g], [["events", [B, A]], ["orgs", ["chor"]]]);
});

test("emits one slider per kind in the model's order and drops unknown records", async () => {
  const original = contentCardDeps.resolve;
  contentCardDeps.resolve = async (kind) =>
    kind === "events" ? new Map([[A, A], [B, B]]) : new Map([["sommerfest", "n1"]]);
  try {
    const { ctx, parts } = ctxWith(["cards"]);
    const out = (await showCards.execute({ urls: [url(`events/${B}`), url(`events/${A}`), url("news/sommerfest"), url("news/weg")] }, ctx)) as Record<string, unknown>;
    assert.deepEqual(parts, [{ type: "cards", kind: "events", ids: [B, A] }, { type: "cards", kind: "news", ids: ["n1"] }]);
    assert.equal(out.angezeigt, 3);
    assert.equal(out.ohne_karte, 1);
  } finally {
    contentCardDeps.resolve = original;
  }
});

test("nothing to show: no part, the model is told to answer in text", async () => {
  const { ctx, parts } = ctxWith(["cards"]);
  const out = (await showCards.execute({ urls: ["https://example.com"] }, ctx)) as { error?: string };
  assert.match(out.error ?? "", /keine Karten/);
  assert.deepEqual(parts, []);
});
