import { test } from "node:test";
import assert from "node:assert/strict";
import { DAILY_GATED_CAP, decide, gatedToolsOffered, parseEnabledSetting } from "./policy";

const open = { actionsEnabled: true, paused: false, usedToday: 0 };

test("decide: read/private always run, even with kill switch, pause or cap", () => {
  for (const risk of ["read", "private"] as const) {
    assert.deepEqual(decide(risk, open), { kind: "run" });
    assert.deepEqual(decide(risk, { actionsEnabled: false, paused: true, usedToday: 99 }), { kind: "run" });
  }
});

test("decide: everything that leaves the chat asks every single time", () => {
  for (const risk of ["public", "external", "money"] as const) {
    assert.deepEqual(decide(risk, open), { kind: "approval" });
    assert.deepEqual(decide(risk, { ...open, usedToday: DAILY_GATED_CAP - 1 }), { kind: "approval" });
  }
});

test("decide: kill switch, pause and daily cap block gated tools", () => {
  const off = decide("public", { ...open, actionsEnabled: false });
  assert.equal(off.kind, "blocked");
  assert.equal(off.kind === "blocked" && off.reason, "disabled");
  const paused = decide("external", { ...open, paused: true });
  assert.equal(paused.kind === "blocked" && paused.reason, "paused");
  const cap = decide("public", { ...open, usedToday: DAILY_GATED_CAP });
  assert.equal(cap.kind === "blocked" && cap.reason, "cap");
  assert.equal(decide("money", { ...open, usedToday: DAILY_GATED_CAP }).kind, "blocked");
  assert.equal(DAILY_GATED_CAP, 20);
  // Events can always be submitted; the kill switch still applies.
  assert.deepEqual(decide("public", { ...open, usedToday: DAILY_GATED_CAP }, "submit_event"), { kind: "approval" });
  assert.equal(decide("public", { ...open, actionsEnabled: false }, "submit_event").kind, "blocked");
});

test("parseEnabledSetting: missing = enabled, only explicit false disables", () => {
  assert.equal(parseEnabledSetting(null), true);
  assert.equal(parseEnabledSetting(undefined), true);
  assert.equal(parseEnabledSetting("true"), true);
  assert.equal(parseEnabledSetting(" FALSE "), false);
  assert.equal(parseEnabledSetting("0"), false);
  assert.equal(gatedToolsOffered({ actionsEnabled: true, paused: false }), true);
  assert.equal(gatedToolsOffered({ actionsEnabled: false, paused: false }), false);
  assert.equal(gatedToolsOffered({ actionsEnabled: true, paused: true }), false);
});
