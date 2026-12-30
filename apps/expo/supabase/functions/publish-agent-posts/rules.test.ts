import test from "node:test";
import assert from "node:assert/strict";
import { GIVE_UP_AFTER, nextStep } from "./rules.ts";

test("accepted or already there = done", () => {
  assert.deepEqual(nextStep(0, 9999, { ok: true, message: "" }), { do: "done" });
  assert.deepEqual(nextStep(0, 10, { ok: false, message: "duplicate: have it" }), { do: "done" });
});

test("a refusal or silence waits, and gives up before the relay's window closes", () => {
  assert.equal(nextStep(100, 100 + GIVE_UP_AFTER - 1, { ok: false, message: "blocked: x" }).do, "wait");
  assert.deepEqual(nextStep(100, 100 + GIVE_UP_AFTER, undefined), { do: "give_up", message: "no answer" });
  assert.ok(GIVE_UP_AFTER < 600);
});
