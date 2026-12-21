import { test } from "node:test";
import assert from "node:assert/strict";
import { decisionOutcome, joinOutcome, parseAnswers, parseSettings, settingsFromRow, MAX_QUESTIONS } from "./org-members";

test("settingsFromRow defaults to off with approval", () => {
  assert.deepEqual(settingsFromRow(null), { enabled: false, require_approval: true, questions: [], welcome_message: null });
  assert.deepEqual(
    settingsFromRow({ enabled: true, require_approval: false, questions: ["A", 3, "B"], welcome_message: "  " }),
    { enabled: true, require_approval: false, questions: ["A", "B"], welcome_message: null },
  );
});

test("parseSettings trims, drops empty questions and enforces limits", () => {
  const r = parseSettings({ enabled: true, questions: [" Warum? ", "", "  "], welcome_message: " Hallo " });
  assert.deepEqual(r, { ok: true, value: { enabled: true, require_approval: true, questions: ["Warum?"], welcome_message: "Hallo" } });
  assert.equal(parseSettings({ questions: Array(MAX_QUESTIONS + 1).fill("x") }).ok, false);
  assert.equal(parseSettings({ questions: ["x".repeat(141)] }).ok, false);
  assert.equal(parseSettings({ welcome_message: "x".repeat(1001) }).ok, false);
});

test("parseAnswers needs one answer per question", () => {
  assert.deepEqual(parseAnswers([], undefined), { ok: true, value: [] });
  assert.deepEqual(parseAnswers(["Warum?"], [" Boxen "]), { ok: true, value: [{ q: "Warum?", a: "Boxen" }] });
  assert.equal(parseAnswers(["Warum?", "Wie alt?"], ["Boxen"]).ok, false);
  assert.equal(parseAnswers(["Warum?"], ["x".repeat(501)]).ok, false);
});

test("joinOutcome", () => {
  assert.deepEqual(joinOutcome(null, true), { ok: true, status: "pending" });
  assert.deepEqual(joinOutcome(null, false), { ok: true, status: "active" });
  assert.deepEqual(joinOutcome("left", false), { ok: true, status: "active" });
  assert.equal(joinOutcome("active", true).ok, false);
  assert.equal(joinOutcome("pending", true).ok, false);
  assert.equal(joinOutcome("declined", false).ok, false);
  assert.equal(joinOutcome("removed", false).ok, false);
});

test("decisionOutcome only moves valid states", () => {
  assert.equal(decisionOutcome("pending", "approve"), "active");
  assert.equal(decisionOutcome("pending", "decline"), "declined");
  assert.equal(decisionOutcome("active", "remove"), "removed");
  assert.equal(decisionOutcome("active", "approve"), null);
  assert.equal(decisionOutcome("left", "remove"), null);
  assert.equal(decisionOutcome(null, "decline"), null);
});
