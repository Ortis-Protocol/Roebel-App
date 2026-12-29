import { test } from "node:test";
import assert from "node:assert/strict";
import { memberCredentialState, memberCredentials, membershipTypes } from "./org-member-credential";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const ASKED = "2026-12-20T00:00:00Z";
const inv = (status: string, createdAt = "2026-12-21T00:00:00Z", validUntil = "0") =>
  ({ status, createdAt, validUntil, recipientWallet: "0xa" }) as never;

test("nobody gets a credential without asking", () => {
  assert.equal(memberCredentialState(null, [], NOW), "none");
  assert.equal(memberCredentialState(ASKED, [], NOW), "requested");
});

test("a sent invitation answers the request, a prepared one does not", () => {
  assert.equal(memberCredentialState(ASKED, [inv("prepared")], NOW), "requested");
  assert.equal(memberCredentialState(ASKED, [inv("invited")], NOW), "offered");
  assert.equal(memberCredentialState(ASKED, [inv("invited"), inv("accepted")], NOW), "held");
});

test("declined or revoked: only a new request asks again", () => {
  assert.equal(memberCredentialState(ASKED, [inv("declined")], NOW), "none");
  assert.equal(memberCredentialState(ASKED, [inv("revoked")], NOW), "none");
  assert.equal(memberCredentialState("2026-12-28T00:00:00Z", [inv("revoked")], NOW), "requested");
});

test("an expired credential is not held", () => {
  const past = String(Date.parse("2026-12-24T00:00:00Z") / 1000);
  assert.equal(memberCredentialState(ASKED, [inv("accepted", undefined, past)], NOW), "none");
  assert.equal(memberCredentialState("2026-12-28T00:00:00Z", [inv("accepted", undefined, past)], NOW), "requested");
});

const type = (over: Record<string, unknown> = {}) =>
  ({ typeId: "0x1", name: "Mitglied", kind: "membership", policy: "issuer_batch", retired: false, chainStatus: "onchain", ...over }) as never;

test("only the organisation's own live membership types count", () => {
  const types = [type(), type({ kind: "badge" }), type({ policy: "self_claim" }), type({ retired: true }), type({ chainStatus: "draft" })];
  assert.deepEqual(membershipTypes(types), [{ typeId: "0x1", name: "Mitglied" }]);
});

test("states are matched per wallet, case-insensitively; no type means no states", async () => {
  const store = {
    listTypes: async () => [type()],
    listInvitations: async () => [inv("accepted")],
  } as never;
  const members = [{ wallet: "0xA", requestedAt: null }, { wallet: "0xb", requestedAt: ASKED }];
  const r = await memberCredentials(store, "org", members, NOW);
  assert.deepEqual([...r.states], [["0xa", "held"], ["0xb", "requested"]]);
  const none = await memberCredentials({ listTypes: async () => [], listInvitations: async () => [] } as never, "org", members, NOW);
  assert.equal(none.types.length, 0);
  assert.equal(none.states.size, 0);
});
