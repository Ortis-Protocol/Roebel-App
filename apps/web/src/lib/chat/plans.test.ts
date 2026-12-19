import { test } from "node:test";
import assert from "node:assert/strict";
import { CHAT_PLANS, dailyFactor, planFor, planQuota } from "./plans";

test("three plans at 5, 15 and 25 euros", () => {
  assert.deepEqual(CHAT_PLANS.map((p) => [p.tier, p.priceCents]), [["start", 500], ["plus", 1500], ["ultra", 2500]]);
  assert.equal(planFor("free"), null);
});

test("a plan never costs more than it brings in after Stripe fees", () => {
  for (const p of CHAT_PLANS) {
    const netCents = p.priceCents * (1 - 0.022) - 25;
    assert.ok(p.monthlyBudgetMicros / 10_000 < netCents, p.tier);
  }
});

test("the advertised daily factor is the real one", () => {
  for (const p of CHAT_PLANS) assert.ok(p.features[0].startsWith(`${dailyFactor(p.tier)}-mal`), p.tier);
});

test("a used-up month falls back to the free daily limit", () => {
  assert.equal(planQuota(200_000, "start", 1_000_000).exceeded, false);
  const over = planQuota(100_000, "start", 4_500_000);
  assert.deepEqual([over.monthExceeded, over.limit, over.exceeded], [true, 150_000, false]);
  assert.equal(planQuota(150_000, "free", 99_000_000).monthExceeded, false);
});
