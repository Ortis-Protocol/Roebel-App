import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptFailure, effectiveStatus, parseHandoverStart } from "./org-handover";

const me = "0x" + "a".repeat(40);
const other = "0x" + "B".repeat(40);

test("parseHandoverStart lowercases the successor and defaults to admin", () => {
  const r = parseHandoverStart({ to_wallet: other }, me);
  assert.deepEqual(r, { ok: true, value: { to_wallet: other.toLowerCase(), from_after: "admin", message: null } });
});

test("parseHandoverStart refuses yourself, bad wallets, bad roles and long messages", () => {
  assert.equal(parseHandoverStart({ to_wallet: me.toUpperCase().replace("0X", "0x") }, me).ok, false);
  assert.equal(parseHandoverStart({ to_wallet: "0x123" }, me).ok, false);
  assert.equal(parseHandoverStart({ to_wallet: other, from_after: "owner" }, me).ok, false);
  assert.equal(parseHandoverStart({ to_wallet: other, message: "x".repeat(501) }, me).ok, false);
  const ok = parseHandoverStart({ to_wallet: other, from_after: "leave", message: "  Danke!  " }, me);
  assert.ok(ok.ok && ok.value.message === "Danke!" && ok.value.from_after === "leave");
});

test("effectiveStatus turns an old pending request into expired", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  assert.equal(effectiveStatus({ status: "pending", expires_at: "2026-12-21T00:00:00Z" }, now), "expired");
  assert.equal(effectiveStatus({ status: "pending", expires_at: "2027-01-05T00:00:00Z" }, now), "pending");
  assert.equal(effectiveStatus({ status: "declined", expires_at: "2026-12-21T00:00:00Z" }, now), "declined");
});

test("acceptFailure has a message for every reason", () => {
  for (const r of ["expired", "not_owner", "wrong_wallet", "not_pending", "not_found"]) assert.ok(acceptFailure(r).length > 10);
});
