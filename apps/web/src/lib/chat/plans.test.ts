import { test } from "node:test";
import assert from "node:assert/strict";
import { CHAT_PLANS, chatPlan, entitledUntil, rowStatusFor, RENEWAL_GRACE_DAYS } from "./plans";
import { effectiveTier, quotaLimit } from "./quota";

test("three plans at 5, 15 and 25 euros, each with more room than the one below", () => {
  assert.deepEqual(CHAT_PLANS.map((p) => p.priceCents), [500, 1500, 2500]);
  const limits = [quotaLimit("free"), ...CHAT_PLANS.map((p) => quotaLimit(p.tier))];
  assert.deepEqual([...limits].sort((a, b) => a - b), limits);
  assert.equal(new Set(limits).size, 4);
  assert.equal(chatPlan("plus")?.priceCents, 500);
  assert.equal(chatPlan("gold"), null);
});

test("Stripe statuses map to row statuses", () => {
  assert.equal(rowStatusFor("active"), "active");
  assert.equal(rowStatusFor("trialing"), "active");
  assert.equal(rowStatusFor("past_due"), "past_due");
  assert.equal(rowStatusFor("incomplete"), "pending");
  for (const s of ["canceled", "unpaid", "incomplete_expired", "paused"]) assert.equal(rowStatusFor(s), "canceled");
});

test("an active plan lasts the paid month plus grace; an ended one grants nothing", () => {
  const end = new Date("2027-01-19T10:00:00Z");
  assert.equal(entitledUntil("active", end)?.getTime(), end.getTime() + RENEWAL_GRACE_DAYS * 86_400_000);
  assert.equal(entitledUntil("past_due", end)?.getTime(), end.getTime());
  assert.equal(entitledUntil("canceled", end), null);
  assert.equal(entitledUntil("active", null), null);
});

test("the pro tier counts and an expired entitlement falls back to free", () => {
  assert.equal(effectiveTier({ tier: "pro", expires_at: new Date(Date.now() + 1000).toISOString() }), "pro");
  assert.equal(effectiveTier({ tier: "pro", expires_at: new Date(Date.now() - 1000).toISOString() }), "free");
});
