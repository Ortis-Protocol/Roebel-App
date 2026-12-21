import { test } from "node:test";
import assert from "node:assert/strict";
import { currentDuesRow, duesFeePercent, duesFromRow, duesRowStatus, duesStanding, parseDues } from "./org-dues";

const NOW = new Date("2026-12-21T12:00:00Z");

test("parseDues needs an amount when dues are on and keeps it in range", () => {
  assert.deepEqual(parseDues({ dues_enabled: true, dues_amount_cents: 2400, dues_interval: "year" }),
    { ok: true, value: { dues_enabled: true, dues_amount_cents: 2400, dues_interval: "year" } });
  assert.equal(parseDues({ dues_enabled: true, dues_amount_cents: null }).ok, false);
  assert.equal(parseDues({ dues_enabled: false, dues_amount_cents: 50 }).ok, false);
  assert.equal(parseDues({ dues_enabled: true, dues_amount_cents: 100001 }).ok, false);
  assert.deepEqual(parseDues({ dues_enabled: false }), { ok: true, value: { dues_enabled: false, dues_amount_cents: null, dues_interval: "year" } });
});

test("duesFromRow switches dues off without a valid amount", () => {
  assert.equal(duesFromRow({ dues_enabled: true, dues_amount_cents: null }).dues_enabled, false);
  assert.deepEqual(duesFromRow({ dues_enabled: true, dues_amount_cents: 500, dues_interval: "month" }),
    { dues_enabled: true, dues_amount_cents: 500, dues_interval: "month" });
  assert.equal(duesFromRow(null).dues_interval, "year");
});

test("duesFeePercent turns bps + fixed into a percentage, rounded down", () => {
  assert.equal(duesFeePercent(2400, 58), 2.41); // 2 % + 10 ct of 24 €
  assert.equal(duesFeePercent(500, 20), 4);
  assert.equal(duesFeePercent(0, 10), 0);
});

test("duesRowStatus maps Stripe statuses", () => {
  assert.equal(duesRowStatus("trialing"), "active");
  assert.equal(duesRowStatus("unpaid"), "past_due");
  assert.equal(duesRowStatus("incomplete"), "pending");
  assert.equal(duesRowStatus("incomplete_expired"), "expired");
  assert.equal(duesRowStatus("paused"), "canceled");
});

test("duesStanding: paid within the period and the grace days, then past due", () => {
  assert.equal(duesStanding(null, NOW), "open");
  assert.equal(duesStanding({ status: "active", current_period_end: "2027-01-01T00:00:00Z" }, NOW), "paid");
  assert.equal(duesStanding({ status: "active", current_period_end: "2026-12-18T00:00:00Z" }, NOW), "paid");
  assert.equal(duesStanding({ status: "active", current_period_end: "2026-12-01T00:00:00Z" }, NOW), "past_due");
  assert.equal(duesStanding({ status: "canceled", current_period_end: "2027-03-01T00:00:00Z" }, NOW), "paid");
  assert.equal(duesStanding({ status: "canceled", current_period_end: "2026-11-01T00:00:00Z" }, NOW), "open");
  assert.equal(duesStanding({ status: "pending", current_period_end: null }, NOW), "open");
});

test("currentDuesRow prefers the running subscription over older or open ones", () => {
  const rows = [
    { id: "a", status: "canceled", created_at: "2026-01-01", current_period_end: "2026-06-01T00:00:00Z" },
    { id: "b", status: "active", created_at: "2026-06-01", current_period_end: "2027-06-01T00:00:00Z" },
    { id: "c", status: "pending", created_at: "2026-12-20", current_period_end: null },
  ];
  assert.equal(currentDuesRow(rows, NOW)?.id, "b");
  assert.equal(currentDuesRow([rows[0], rows[2]], NOW)?.id, "c");
  assert.equal(currentDuesRow([rows[0]], NOW), null);
});
