import { test } from "node:test";
import assert from "node:assert/strict";
import { canRemove, parseSpaceItem, upcoming } from "./org-space";

const NOW = new Date("2026-12-22T10:00:00Z");

test("members and team can post on the Pinnwand; empty posts are refused", () => {
  assert.deepEqual(parseSpaceItem({ kind: "post", body: "  Training fällt aus " }, "member", NOW),
    { ok: true, value: { kind: "post", title: null, body: "Training fällt aus", starts_at: null, location: null } });
  assert.equal(parseSpaceItem({ kind: "post", body: "   " }, "team", NOW).ok, false);
  assert.equal(parseSpaceItem({ kind: "post", body: "x".repeat(4001) }, "team", NOW).ok, false);
  assert.equal(parseSpaceItem({ kind: "poll", body: "?" }, "team", NOW).ok, false);
});

test("only the team creates Termine, with title and a future date", () => {
  const ok = parseSpaceItem({ kind: "event", title: " Mitgliederversammlung ", starts_at: "2027-01-15T18:00:00Z", location: " Vereinsheim " }, "team", NOW);
  assert.ok(ok.ok && ok.value.kind === "event" && ok.value.title === "Mitgliederversammlung" && ok.value.location === "Vereinsheim");
  assert.equal(parseSpaceItem({ kind: "event", title: "MV", starts_at: "2027-01-15T18:00:00Z" }, "member", NOW).ok, false);
  assert.equal(parseSpaceItem({ kind: "event", title: "", starts_at: "2027-01-15T18:00:00Z" }, "team", NOW).ok, false);
  assert.equal(parseSpaceItem({ kind: "event", title: "MV", starts_at: "kaputt" }, "team", NOW).ok, false);
  assert.equal(parseSpaceItem({ kind: "event", title: "MV", starts_at: "2026-12-20T18:00:00Z" }, "team", NOW).ok, false);
});

test("canRemove: author or team", () => {
  assert.equal(canRemove({ author_wallet: "0xabc" }, "0xABC", "member"), true);
  assert.equal(canRemove({ author_wallet: "0xabc" }, "0xdef", "member"), false);
  assert.equal(canRemove({ author_wallet: "0xabc" }, "0xdef", "team"), true);
});

test("upcoming keeps future dates and ones started within 6 hours, soonest first", () => {
  const items = [
    { id: "b", starts_at: "2027-01-02T10:00:00Z" },
    { id: "old", starts_at: "2026-12-21T10:00:00Z" },
    { id: "a", starts_at: "2026-12-22T07:00:00Z" },
    { id: "none", starts_at: null },
  ];
  assert.deepEqual(upcoming(items, NOW).map((i) => i.id), ["a", "b"]);
});
