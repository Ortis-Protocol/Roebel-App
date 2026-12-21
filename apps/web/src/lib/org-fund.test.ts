import { test } from "node:test";
import assert from "node:assert/strict";
import { berlinDate, parseEntry, sortEntries, summarize, type FundEntry } from "./org-fund";

const TODAY = "2026-12-21";
const base = { kind: "expense", amount_cents: 1250, category: "Material", title: " Boxhandschuhe ", occurred_on: "2026-12-01" };

test("parseEntry accepts a valid expense and trims", () => {
  const r = parseEntry({ ...base, note: "  " }, TODAY);
  assert.deepEqual(r, { ok: true, value: { kind: "expense", amount_cents: 1250, category: "Material", title: "Boxhandschuhe", occurred_on: "2026-12-01", note: null } });
});

test("parseEntry rejects bad input", () => {
  assert.equal(parseEntry({ ...base, kind: "gift" }, TODAY).ok, false);
  assert.equal(parseEntry({ ...base, amount_cents: 0 }, TODAY).ok, false);
  assert.equal(parseEntry({ ...base, amount_cents: 12.5 }, TODAY).ok, false);
  assert.equal(parseEntry({ ...base, category: "Fördermittel" }, TODAY).ok, false); // income category on an expense
  assert.equal(parseEntry({ ...base, title: "  " }, TODAY).ok, false);
  assert.equal(parseEntry({ ...base, occurred_on: "2026-12-22" }, TODAY).ok, false);
  assert.equal(parseEntry({ ...base, occurred_on: "01.12.2026" }, TODAY).ok, false);
});

const e = (p: Partial<FundEntry>): FundEntry => ({
  id: "x", source: "manual", kind: "income", amount_cents: 100, gross_cents: null, fee_cents: null,
  category: "Sonstiges", title: "t", date: "2026-01-01", note: null, editable: true, ...p,
});

test("summarize splits income by source and subtracts expenses", () => {
  const s = summarize([
    e({ source: "tickets", amount_cents: 1000 }),
    e({ source: "shop", amount_cents: 500 }),
    e({ amount_cents: 200 }),
    e({ kind: "expense", amount_cents: 300 }),
  ]);
  assert.equal(s.income_cents, 1700);
  assert.equal(s.expense_cents, 300);
  assert.equal(s.balance_cents, 1400);
  assert.deepEqual(s.by_source, [
    { source: "tickets", income_cents: 1000 }, { source: "shop", income_cents: 500 }, { source: "manual", income_cents: 200 },
  ]);
});

test("sortEntries is newest first", () => {
  const sorted = sortEntries([e({ id: "a", date: "2026-01-01" }), e({ id: "b", date: "2026-03-01" }), e({ id: "c", date: "2026-03-01", source: "shop" })]);
  assert.deepEqual(sorted.map((x) => x.id), ["c", "b", "a"]);
});

test("berlinDate uses Berlin time", () => {
  assert.equal(berlinDate("2026-12-31T23:30:00Z"), "2027-01-01");
});
